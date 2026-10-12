import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createSharedApi } from '../server/shared-api';
import { layoutKey, parseSharedLayout, type SharedLayout, type SharedSnapshot } from '../src/sharedLayout';
import { SHARED_HISTORY_PREFIX, type SharedBackup } from '../src/sharedBackups';

const initial: SharedLayout = { version: 2, assets: [{ id: 'shared-asset', name: '공용 장비', width: 60, depth: 60, height: 80,
  x: 100, z: 100, elevation: 0, rotation: 0, color: '#548fcd', gridSize: 20 }], gridSize: 20, lights: { big: true, small: true }, bigLightColor: 'white' };
const read = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('labspace.layout.v2') ?? '[]'));
const importLayout = (page: Page, layout: SharedLayout) => page.locator('input[type=file]').setInputFiles({ name: 'layout.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(layout)) });
const save = (page: Page) => page.getByRole('button', { name: '공용 배치 저장', exact: true }).click();
const history = (page: Page): Promise<SharedBackup[]> => page.evaluate(prefix => Object.keys(localStorage).filter(key => key.startsWith(prefix)).map(key => JSON.parse(localStorage.getItem(key)!)), SHARED_HISTORY_PREFIX);
const seed = (context: BrowserContext, layout: SharedLayout, base?: SharedSnapshot) => context.addInitScript(({ layout, base }) => {
  if (localStorage.getItem('labspace.layout.v2') !== null) return;
  localStorage.setItem('labspace.layout.v2', JSON.stringify(layout.assets));
  localStorage.setItem('labspace.settings.v2', JSON.stringify({ ...layout, assets: undefined, moveSpeed: 3, showModels: false, showBounds: false }));
  if (base) localStorage.setItem('labspace.shared.base.v1', JSON.stringify(base));
}, { layout, base });
const variant = (name: string, color = '#123456'): SharedLayout => ({ ...initial, assets: [{ ...initial.assets[0], name, color }] });
const downloadedJson = async (page: Page, button: string) => {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: button, exact: true }).click()]);
  return JSON.parse(await readFile((await download.path())!, 'utf8'));
};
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
    async publish(layout: SharedLayout) {
      const response = await api(new Request('http://localhost/api/layout', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ revision: snapshot.revision, layout }) }));
      expect(response.status).toBe(200);return response.json() as Promise<SharedSnapshot>;
    },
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
    expect((await history(second)).find(saved => saved.reason === 'load')?.local.assets[0].color).toBe('#00ff00');
    await expect(second.getByRole('button', { name: '내 배치 백업 내려받기', exact: true })).toBeVisible();
  } finally { await a.close();await b.close(); }
});

test('공용 배치가 이미 있어도 기존 로컬 배치를 자동 업로드하거나 버리지 않는다', async ({ page, context }) => {
  const cloud = service(initial);await cloud.attach(context);
  await page.addInitScript(() => localStorage.setItem('labspace.layout.v2', JSON.stringify([{ id: 'local-only', name: '기존 장비', width: 60, depth: 60, height: 80, x: 200, z: 200, elevation: 0, rotation: 0, color: '#778899', gridSize: 20 }])));
  await page.goto('/');await expect(page.getByRole('button', { name: '공용 배치 관리' })).toHaveAttribute('title', '공용 배치 버전 다름');
  expect((await read(page))[0].id).toBe('local-only');expect(cloud.writes).toBe(0);
  await expect(page.getByRole('button', { name: '공용 배치 저장', exact: true })).toBeEnabled();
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

for (const hasBase of [false, true]) test(`기준 버전이 ${hasBase ? '오래되어도' : '없어도'} 현재 배치를 선택해 저장하고 모든 기존 브라우저 초안과 백업을 보존한다`, async ({ browser }) => {
  test.setTimeout(45000);
  const cloud = service(initial), base = cloud.snapshot;
  const oldRemote = variant('다른 컴퓨터에서 저장한 배치', '#778899');await cloud.publish(oldRemote);
  const a = await browser.newContext(), b = await browser.newContext();
  const draft = variant('며칠 작업한 내 배치'), otherDraft = variant('다른 브라우저 미저장 배치', '#aabbcc');
  const legacyBackup = JSON.stringify(variant('예전 백업', '#ffcc00'));
  try {
    await cloud.attach(a);await cloud.attach(b);
    await seed(a, draft, hasBase ? base : undefined);await seed(b, otherDraft, base);
    await a.addInitScript(value => {
      if (!localStorage.getItem('labspace.shared.backup.v1')) localStorage.setItem('labspace.shared.backup.v1', value);
      if (!localStorage.getItem('labspace.layout.v1')) localStorage.setItem('labspace.layout.v1', '[]');
      if (!localStorage.getItem('labspace.layout.before-footprint-restore')) localStorage.setItem('labspace.layout.before-footprint-restore', '[]');
    }, legacyBackup);
    const first = await a.newPage(), second = await b.newPage();await first.goto('/');await second.goto('/');
    await expect(first.getByRole('button', { name: '공용 배치 관리' })).toHaveAttribute('title', '공용 배치 버전 다름');
    await first.getByRole('button', { name: '2D 도면', exact: true }).click();await second.getByRole('button', { name: '2D 도면', exact: true }).click();
    await save(first);await expect(first.getByRole('heading', { name: '현재 배치를 공용으로 저장할까요?' })).toBeVisible();
    expect(cloud.writes).toBe(1);expect((await history(first)).length).toBe(0);
    await first.getByRole('button', { name: '취소', exact: true }).click();expect(cloud.writes).toBe(1);
    await first.getByRole('button', { name: '현재 배치 공용 저장', exact: true }).click();
    await first.getByRole('button', { name: '현재 배치로 교체 저장', exact: true }).click();
    await expect.poll(() => cloud.snapshot.revision).toBe(3);
    expect(layoutKey(cloud.snapshot.layout!)).toBe(layoutKey(draft));expect((await read(first))[0].name).toBe(draft.assets[0].name);
    const records = await history(first);expect(records).toHaveLength(1);
    expect(layoutKey(records[0].local)).toBe(layoutKey(draft));expect(layoutKey(records[0].remote.layout!)).toBe(layoutKey(oldRemote));expect(records[0].remote.revision).toBe(2);
    expect(await first.evaluate(() => localStorage.getItem('labspace.shared.backup.v1'))).toBe(legacyBackup);
    expect(await first.evaluate(() => [localStorage.getItem('labspace.layout.v1'), localStorage.getItem('labspace.layout.before-footprint-restore')])).toEqual(['[]', '[]']);
    await first.getByText('백업 기록 (2건)', { exact: true }).click();
    expect(layoutKey(await downloadedJson(first, '공용 v2 · 1개 JSON'))).toBe(layoutKey(oldRemote));
    expect(layoutKey(await downloadedJson(first, '기존 백업 JSON'))).toBe(layoutKey(JSON.parse(legacyBackup)));
    await second.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(second.getByRole('button', { name: '공용 배치 관리' })).toHaveAttribute('title', '공용 배치 버전 다름');
    expect((await read(second))[0].name).toBe(otherDraft.assets[0].name);
    await first.reload();await second.reload();
    await expect(first.getByRole('button', { name: '공용 배치 관리' })).toHaveAttribute('title', '공용 배치 최신');
    expect((await read(first))[0].name).toBe(draft.assets[0].name);expect((await read(second))[0].name).toBe(otherDraft.assets[0].name);
    expect(await first.getByLabel('카메라 이동 속도').inputValue()).toBe('3');await expect(first.getByLabel('전체 실물 모양', { exact: true })).not.toBeChecked();
    expect(await history(first)).toEqual(records);expect(cloud.writes).toBe(2);
  } finally { await a.close();await b.close(); }
});

test('확인 직후 다른 사람이 저장하면 덮어쓰지 않고 다시 선택해야 저장된다', async ({ page, context }) => {
  const cloud = service(initial), base = cloud.snapshot, draft = variant('내 최종 배치');
  await cloud.publish(variant('두 번째 공용'));await cloud.attach(context, true);await seed(context, draft, base);
  await page.goto('/');await save(page);await expect(page.getByRole('button', { name: '현재 배치로 교체 저장', exact: true })).toBeEnabled();
  const winning = await cloud.publish(variant('확인 도중 새로 저장한 배치'));
  await page.getByRole('button', { name: '현재 배치로 교체 저장', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('다른 사람이 먼저 저장');
  expect(cloud.snapshot).toEqual(winning);expect((await read(page))[0].name).toBe(draft.assets[0].name);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('labspace.shared.base.v1')!).revision)).toBe(1);
  const firstBackup = (await history(page))[0];expect(firstBackup.remote.revision).toBe(2);
  // Even stale polling must not roll back the newer revision from the 409.
  await page.getByRole('button', { name: '현재 배치 공용 저장', exact: true }).click();
  await expect(page.locator('.shared-comparison')).toContainText('버전 3');
  expect(cloud.snapshot).toEqual(winning);
  await page.getByRole('button', { name: '현재 배치로 교체 저장', exact: true }).click();await expect.poll(() => cloud.snapshot.revision).toBe(4);
  const records = await history(page);expect(records).toHaveLength(2);expect(records.find(saved => saved.id === firstBackup.id)).toEqual(firstBackup);
  expect(records.find(saved => saved.id !== firstBackup.id)?.remote).toEqual(winning);expect(layoutKey(cloud.snapshot.layout!)).toBe(layoutKey(draft));
});

test('확인 창에서 새 공용 버전을 발견하면 현재 배치와 기준 버전을 유지하고 재확인을 요구한다', async ({ page, context }) => {
  const cloud = service(initial), base = cloud.snapshot, draft = variant('내 배치');
  await cloud.publish(variant('공용 v2'));await cloud.attach(context);await seed(context, draft, base);
  await page.goto('/');await save(page);await expect(page.getByRole('button', { name: '현재 배치로 교체 저장', exact: true })).toBeEnabled();
  await cloud.publish(variant('공용 v3'));await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByRole('button', { name: '저장할 배치 다시 확인', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '현재 배치로 교체 저장', exact: true })).toHaveCount(0);
  expect((await read(page))[0].name).toBe(draft.assets[0].name);expect(cloud.writes).toBe(2);
  await page.getByRole('button', { name: '저장할 배치 다시 확인', exact: true }).click();
  await expect(page.locator('.shared-comparison')).toContainText('버전 3');
  await page.getByRole('button', { name: '현재 배치로 교체 저장', exact: true }).click();await expect.poll(() => cloud.snapshot.revision).toBe(4);
});

test('백업 실패 시 공용 저장과 불러오기를 모두 중단하고 현재 배치 JSON을 내려받을 수 있다', async ({ page, context }) => {
  const cloud = service(initial), draft = variant('잃으면 안 되는 배치');await cloud.attach(context);await seed(context, draft);
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key.startsWith('labspace.shared.history.v1.')) throw new DOMException('Storage full', 'QuotaExceededError');
      return original.call(this, key, value);
    };
  });
  await page.goto('/');await save(page);await page.getByRole('button', { name: '현재 배치로 교체 저장', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('백업을 저장하지 못해 작업을 중단');expect(cloud.writes).toBe(0);
  expect((await read(page))[0].name).toBe(draft.assets[0].name);expect(await history(page)).toEqual([]);
  expect(layoutKey(await downloadedJson(page, '현재 배치 JSON 내려받기'))).toBe(layoutKey(draft));
  await page.getByRole('button', { name: '취소', exact: true }).click();await page.getByRole('button', { name: '최신 공용 배치 불러오기', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('백업을 저장하지 못해 작업을 중단');
  expect((await read(page))[0].name).toBe(draft.assets[0].name);expect(cloud.snapshot.revision).toBe(1);
  expect(await page.evaluate(() => localStorage.getItem('labspace.shared.base.v1'))).toBeNull();
});

test('공용 저장 응답을 기다리는 동안 수정한 내용은 응답이나 다음 자동 조회로 사라지지 않는다', async ({ page, context }) => {
  const cloud = service(initial);await cloud.attach(context);await page.goto('/');await expect.poll(async () => (await read(page)).length).toBe(1);
  await page.getByRole('button', { name: '2D 도면', exact: true }).click();
  let release!: () => void, started!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; }), pending = new Promise<void>(resolve => { started = resolve; });
  await page.route('**/api/layout', async route => {
    if (route.request().method() === 'PUT') { started();await gate; }
    await route.fallback();
  });
  try {
    await importLayout(page, variant('저장 요청한 배치'));await save(page);await pending;
    await importLayout(page, variant('응답 대기 중 추가 수정'));
  } finally { release(); }
  await expect.poll(() => cloud.snapshot.revision).toBe(2);await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByRole('button', { name: '공용 배치 관리' })).toHaveAttribute('title', '공용 저장 전 변경 있음');
  expect(cloud.snapshot.layout!.assets[0].name).toBe('저장 요청한 배치');expect((await read(page))[0].name).toBe('응답 대기 중 추가 수정');
  await page.reload();await expect(page.getByRole('button', { name: '공용 배치 저장', exact: true })).toBeEnabled();
  expect((await read(page))[0].name).toBe('응답 대기 중 추가 수정');
});

test('편집하지 않은 브라우저의 자동 반영도 이전 배치를 백업하고 저장한 빈 배치는 초안으로 보존한다', async ({ browser }) => {
  const cloud = service(initial), a = await browser.newContext(), b = await browser.newContext();
  try {
    await cloud.attach(a);await cloud.attach(b);await seed(b, { ...initial, assets: [] });
    const first = await a.newPage(), second = await b.newPage();await first.goto('/');await second.goto('/');
    await expect.poll(async () => (await read(first)).length).toBe(1);
    await expect(second.getByRole('button', { name: '공용 배치 관리' })).toHaveAttribute('title', '공용 배치 버전 다름');
    expect(await read(second)).toEqual([]);expect(cloud.writes).toBe(0);
    await cloud.publish(variant('자동 반영될 배치'));await first.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect.poll(async () => (await read(first))[0]?.name).toBe('자동 반영될 배치');
    const records = await history(first);expect(records).toHaveLength(1);expect(records[0].reason).toBe('sync');expect(layoutKey(records[0].local)).toBe(layoutKey(initial));
    await second.reload();await expect(second.getByRole('button', { name: '공용 배치 관리' })).toHaveAttribute('title', '공용 배치 버전 다름');
    expect(await read(second)).toEqual([]);await save(second);await second.getByRole('button', { name: '현재 배치로 교체 저장', exact: true }).click();
    await expect.poll(() => cloud.snapshot.revision).toBe(3);expect(cloud.snapshot.layout!.assets).toEqual([]);
  } finally { await a.close();await b.close(); }
});

test('교체 저장의 통신 실패에도 양쪽 백업과 현재 배치를 유지하고 재연결해 저장할 수 있다', async ({ page, context }) => {
  const cloud = service(initial), draft = variant('내 배치');await cloud.attach(context);await seed(context, draft);
  await page.goto('/');await save(page);await expect(page.getByRole('button', { name: '현재 배치로 교체 저장', exact: true })).toBeEnabled();
  cloud.offline = true;await page.getByRole('button', { name: '현재 배치로 교체 저장', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('공용 저장을 확인하지 못했습니다');
  expect(cloud.snapshot.revision).toBe(1);expect((await read(page))[0].name).toBe(draft.assets[0].name);
  const before = await history(page);expect(before).toHaveLength(1);expect(layoutKey(before[0].remote.layout!)).toBe(layoutKey(initial));
  cloud.offline = false;await page.getByRole('button', { name: '연결 확인', exact: true }).click();
  await page.getByRole('button', { name: '현재 배치로 교체 저장', exact: true }).click();await expect.poll(() => cloud.snapshot.revision).toBe(2);
  expect((await history(page)).find(saved => saved.id === before[0].id)).toEqual(before[0]);
});

test('키보드로 백업 기록을 열고 내려받기에 접근하며 닫힌 기록 안으로 포커스가 빠지지 않는다', async ({ page, context }) => {
  const cloud = service(initial);await cloud.attach(context);await seed(context, variant('현재 배치'));
  await page.goto('/');await save(page);await page.getByRole('button', { name: '현재 배치로 교체 저장', exact: true }).click();
  await expect(page.getByRole('button', { name: '공용 배치 관리' })).toHaveAttribute('title', '공용 배치 최신');
  const summary = page.locator('.shared-backups summary'), close = page.getByRole('button', { name: '공용 배치 닫기', exact: true });
  await expect(summary).toBeVisible();await close.focus();await page.keyboard.press('Shift+Tab');await expect(summary).toBeFocused();
  await page.keyboard.press('Enter');await page.keyboard.press('Tab');await expect(page.getByRole('button', { name: '내 배치 1개 JSON', exact: true })).toBeFocused();
  await close.focus();await page.keyboard.press('Shift+Tab');await expect(page.getByRole('button', { name: '공용 v1 · 1개 JSON', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');await expect(close).toBeFocused();
});
