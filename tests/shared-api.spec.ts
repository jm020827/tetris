import { expect, test } from '@playwright/test';
import { PGlite } from '@electric-sql/pglite';
import { createLayoutStore, type LayoutStore } from '../server/layout-store';
import { createSharedApi } from '../server/shared-api';
import type { SharedLayout } from '../src/sharedLayout';

const layout: SharedLayout = { version: 2, assets: [{ id: 'equipment-a', name: '장비', width: 60, depth: 60, height: 80,
  x: 100, z: 100, elevation: 0, rotation: 0, color: '#548fcd', gridSize: 20 }], gridSize: 20, lights: { big: true, small: true }, bigLightColor: 'white' };
let db: PGlite, store: LayoutStore, api: ReturnType<typeof createSharedApi>;
const request = (method = 'GET', body?: unknown, headers: Record<string, string> = {}) => new Request('https://labspace.test/api/layout', {
  method, headers: { 'Content-Type': 'application/json', Origin: 'https://labspace.test', ...headers }, body: body === undefined ? undefined : JSON.stringify(body),
});
test.beforeAll(async () => {
  db = new PGlite();
  store = createLayoutStore(async (sql, values) => (await db.query<Record<string, unknown>>(sql, values)).rows);
  api = createSharedApi(() => store);await store.read();
});
test.beforeEach(async () => { await db.exec('TRUNCATE labspace_shared_layout'); });
test.afterAll(async () => { await db.close(); });

test('DB를 처음 읽을 때 빈 공용 배치를 덮어쓰지 않고 명시적인 저장만 기록한다', async () => {
  const empty = await api(request());expect(empty.headers.get('Cache-Control')).toBe('no-store');
  expect(await empty.json()).toEqual({ revision: 0, layout: null, updatedAt: null });
  const saved = await api(request('PUT', { revision: 0, layout }));expect(saved.status).toBe(200);
  const result = await saved.json();expect(result.revision).toBe(1);expect(result.layout.assets[0].name).toBe('장비');expect(result.updatedAt).toBeTruthy();
  expect(await (await api(request())).json()).toEqual(result);
  // Schema setup and data survive a fresh store/server instance.
  const fresh = createLayoutStore(async (sql, values) => (await db.query<Record<string, unknown>>(sql, values)).rows);
  expect(await fresh.read()).toEqual(result);
});

test('첫 저장과 같은 버전의 동시 수정은 PostgreSQL에서 한 요청만 성공한다', async () => {
  const first = await Promise.all([api(request('PUT', { revision: 0, layout })), api(request('PUT', { revision: 0, layout }))]);
  expect(first.map(r => r.status).sort()).toEqual([200, 409]);
  const edits = ['#ff0000', '#00ff00'].map(color => ({ ...layout, assets: [{ ...layout.assets[0], color }] }));
  const responses = await Promise.all(edits.map(next => api(request('PUT', { revision: 1, layout: next }))));
  expect(responses.map(r => r.status).sort()).toEqual([200, 409]);
  const latest = await store.read();expect(latest.revision).toBe(2);
  const rejected = await responses.find(r => r.status === 409)!.json();expect(rejected.current).toEqual(latest);
  const stale = await api(request('PUT', { revision: 0, layout }));expect(stale.status).toBe(409);expect(await store.read()).toEqual(latest);
});

test('잘못된 치수·겹침·버전과 외부 사이트 쓰기 요청은 저장하지 않는다', async () => {
  await store.save(layout, 0);const before = await store.read();
  const invalid = [
    { revision: -1, layout }, { revision: 1.5, layout },
    { revision: 1, layout: { ...layout, gridSize: 5 } },
    { revision: 1, layout: { ...layout, assets: [{ ...layout.assets[0], height: 300 }] } },
    { revision: 1, layout: { ...layout, assets: [layout.assets[0], { ...layout.assets[0], id: 'overlap' }] } },
  ];
  for (const body of invalid) expect((await api(request('PUT', body))).status).toBe(400);
  expect((await api(request('PUT', { revision: 1, layout }, { Origin: 'https://another-site.test' }))).status).toBe(403);
  expect((await api(request('PUT', { revision: 1, layout }, { 'Content-Type': 'text/plain' }))).status).toBe(415);
  expect((await api(request('PUT', { revision: 1, layout }, { 'Content-Length': String(3 * 1024 * 1024) }))).status).toBe(413);
  expect((await api(request('DELETE'))).status).toBe(405);expect(await store.read()).toEqual(before);
});

test('DB 연결 정보는 서버 오류 응답에 노출하지 않고 미연결 상태를 구분한다', async () => {
  const missing = await createSharedApi(() => null)(request());expect(missing.status).toBe(503);
  expect((await missing.json()).code).toBe('DATABASE_NOT_CONFIGURED');
  const unavailable = await createSharedApi(() => { throw new Error('postgres://secret-user:secret-password@private-host/db'); })(request());
  expect(unavailable.status).toBe(503);const body = await unavailable.text();expect(body).toContain('DATABASE_UNAVAILABLE');expect(body).not.toContain('secret');
});

test('빈 배치 저장과 SQL 문자가 들어간 장비 이름도 데이터로 처리한다', async () => {
  const name = "장비'); DROP TABLE labspace_shared_layout; --";
  const result = await api(request('PUT', { revision: 0, layout: { ...layout, assets: [{ ...layout.assets[0], name }] } }));
  expect(result.status).toBe(200);expect((await store.read()).layout!.assets[0].name).toBe(name);
  const empty = await api(request('PUT', { revision: 1, layout: { ...layout, assets: [] } }));expect(empty.status).toBe(200);
  expect((await store.read()).layout!.assets).toEqual([]);
});
