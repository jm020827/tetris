import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { createSharedApi } from '../server/shared-api';
import { parseSharedLayout, type SharedLayout, type SharedSnapshot } from '../src/sharedLayout';

const initial: SharedLayout = { version: 2, assets: [{ id: 'shared-asset', name: '공용 장비', width: 60, depth: 60, height: 80,
  x: 100, z: 100, elevation: 0, rotation: 0, color: '#548fcd', gridSize: 20 }], gridSize: 20, lights: { big: true, small: true }, bigLightColor: 'white' };
const read = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('labspace.layout.v2') ?? '[]'));
const importLayout = (page: Page, layout: SharedLayout) => page.locator('input[type=file]').setInputFiles({ name: 'layout.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(layout)) });
const save = (page: Page) => page.getByRole('button', { name: '공용 배치 저장', exact: true }).click();
function service(start: SharedLayout | null = null) {
  let snapshot: SharedSnapshot = { revision: start ? 1 : 0, layout: start ? parseSharedLayout(start) : null, updatedAt: start ? new Date().toISOString() : null };
  let writes = 0, offline = false;
  const api = createSharedApi(() => {
    if (offline) throw new Error('Offline');
    return { read: async () => structuredClone(snapshot), save: async (layout, revision) => {
      writes++;if (revision !== snapshot.revision) return null;
      snapshot = { revision: revision + 1, layout, updatedAt: new Date().toISOString() };return structuredClone(snapshot);
    } };
  });
  return {
    get snapshot() { return structuredClone(snapshot); }, get writes() { return writes; }, set offline(value: boolean) { offline = value; },
    async attach(context: BrowserContext, staleReads = false) {
      const stale = structuredClone(snapshot);
      await context.route('**/api/layout', async route => {
        const req = route.request();
        const response = staleReads && req.method() === 'GET' ? Response.json(stale)
          : await api(new Request(req.url(), { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined }));
        await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
      });
    },
  };
}

test('기존 브라우저 배치는 명시적으로 처음 공유하고 다른 브라우저는 저장된 배치를 자동으로 읽는다', async ({ browser }) => {
  test.setTimeout(45000);const cloud = service();const a = await browser.newContext(), b = await browser.newContext();
  try {
    await cloud.attach(a);await cloud.attach(b);
    await a.addInitScript(value => localStorage.setItem('labspace.layout.v2', JSON.stringify(value.assets)), initial);
    await b.addInitScript(() => localStorage.setItem('labspace.settings.v2', JSON.stringify({ moveSpeed: 3, showModels: false })));
    const first = await a.newPage();await first.goto('/');await expect(first.getByRole('button', { name: '공용 배치 저장', exact: true })).toBeEnabled();
    expect(cloud.writes).toBe(0);await save(first);await expect.poll(() => cloud.snapshot.revision).toBe(1);
    const second = await b.newPage();await second.goto('/');await expect.poll(async () => (await read(second))[0]?.id).toBe('shared-asset');
    await first.getByRole('button', { name: '2D 도면', exact: true }).click();await second.getByRole('button', { name: '2D 도면', exact: true }).click();
    const changed = { ...initial, assets: [{ ...initial.assets[0], color: '#aabbcc' }] };
    await importLayout(first, changed);await save(first);
    await expect.poll(async () => (await read(second))[0]?.color, { timeout: 12000 }).toBe('#aabbcc');
    expect(await second.getByLabel('카메라 이동 속도').inputValue()).toBe('3');await expect(second.getByLabel('전체 실물 모양', { exact: true })).not.toBeChecked();
  } finally { await a.close();await b.close(); }
});

test('동시 수정 충돌 시 내 배치를 유지하고 최신 배치를 불러오기 전에 복구용 백업을 남긴다', async ({ browser }) => {
  const cloud = service(initial), a = await browser.newContext(), b = await browser.newContext();
  try {
    await cloud.attach(a);await cloud.attach(b, true);
    const first = await a.newPage(), second = await b.newPage();await first.goto('/');await second.goto('/');
    for (const page of [first, second]) { await expect.poll(async () => (await read(page)).length).toBe(1);await page.getByRole('button', { name: '2D 도면', exact: true }).click(); }
    await importLayout(first, { ...initial, assets: [{ ...initial.assets[0], color: '#ff0000' }] });
    await importLayout(second, { ...initial, assets: [{ ...initial.assets[0], color: '#00ff00' }] });
    await save(first);await expect.poll(() => cloud.snapshot.revision).toBe(2);await save(second);
    await expect(second.getByRole('dialog', { name: '공용 배치', exact: true })).toBeVisible();await expect(second.getByRole('alert')).toContainText('다른 사람이 먼저');
    expect((await read(second))[0].color).toBe('#00ff00');expect(cloud.snapshot.layout!.assets[0].color).toBe('#ff0000');
    // Subsequent GETs now see the winning version as well.
    await b.unrouteAll();await cloud.attach(b);
    await second.getByRole('button', { name: '최신 공용 배치 불러오기', exact: true }).click();
    await expect.poll(async () => (await read(second))[0].color).toBe('#ff0000');
    expect(await second.evaluate(() => JSON.parse(localStorage.getItem('labspace.shared.backup.v1')!).assets[0].color)).toBe('#00ff00');
    await expect(second.getByRole('button', { name: '내 배치 백업 내려받기', exact: true })).toBeVisible();
  } finally { await a.close();await b.close(); }
});

test('공용 배치가 이미 있어도 기존 로컬 배치를 자동 업로드하거나 버리지 않는다', async ({ page, context }) => {
  const cloud = service(initial);await cloud.attach(context);
  await page.addInitScript(() => localStorage.setItem('labspace.layout.v2', JSON.stringify([{ id: 'local-only', name: '기존 장비', width: 60, depth: 60, height: 80, x: 200, z: 200, elevation: 0, rotation: 0, color: '#778899', gridSize: 20 }])));
  await page.goto('/');await expect(page.getByRole('button', { name: '공용 배치 관리' })).toHaveAttribute('title', '새 공용 배치 있음');
  expect((await read(page))[0].id).toBe('local-only');expect(cloud.writes).toBe(0);
  await expect(page.getByRole('button', { name: '공용 배치 저장', exact: true })).toBeDisabled();
});

test('DB가 끊겼거나 없는 경우 로컬 배치를 보존하고 재연결 후 저장한다', async ({ page, context }) => {
  const cloud = service();cloud.offline = true;await cloud.attach(context);await page.goto('/');
  await importLayout(page, initial);await page.getByRole('button', { name: '공용 배치 관리' }).click();
  await expect(page.getByRole('alert')).toContainText('연결하지 못했습니다');expect((await read(page))[0].id).toBe('shared-asset');expect(cloud.writes).toBe(0);
  cloud.offline = false;await page.getByRole('button', { name: '연결 확인', exact: true }).click();
  await page.getByRole('button', { name: '현재 배치 공용 저장', exact: true }).click();await expect.poll(() => cloud.snapshot.revision).toBe(1);
});

test('공용 배치를 불러와도 3D 시점과 미리보기 작업은 임의로 초기화하지 않는다', async ({ page, context }) => {
  const cloud = service(initial);await cloud.attach(context);await page.goto('/');await expect.poll(async () => (await read(page)).length).toBe(1);
  await expect(page.locator('canvas')).toHaveAttribute('data-camera-position', /.+/);
  const pose = await page.locator('canvas').getAttribute('data-camera-position');
  await page.getByRole('button', { name: '공용 배치 관리' }).click();await page.getByRole('button', { name: '최신 공용 배치 불러오기', exact: true }).click();
  expect(await page.locator('canvas').getAttribute('data-camera-position')).toBe(pose);await page.getByRole('button', { name: '공용 배치 닫기', exact: true }).click();
  await page.getByRole('button', { name: '디지털 현미경 설치', exact: true }).click();await page.getByRole('button', { name: '공용 배치 관리' }).click();
  await expect(page.getByRole('button', { name: '현재 배치 공용 저장', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '최신 공용 배치 불러오기', exact: true })).toBeDisabled();
});
