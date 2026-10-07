import { expect, test, type Page } from '@playwright/test';
import { makeAsset, placementError, validateImport } from '../src/model';

const readAssets = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('labspace.layout.v2') ?? '[]'));

async function createBlock(page: Page, name: string, width = 60, depth = 60, height = 80) {
  await page.getByRole('button', { name: '직접 만들기', exact: true }).click();
  const form = page.locator('form.custom-form');
  await form.getByLabel('블록 이름', { exact: true }).fill(name);
  await form.getByLabel('가로', { exact: true }).fill(String(width));
  await form.getByLabel('세로', { exact: true }).fill(String(depth));
  await form.getByLabel('높이', { exact: true }).fill(String(height));
  await form.getByRole('button', { name: '블록 만들고 배치' }).click();
}

test('빈 맵에서 시작하고 도면 장비는 선택해서 설치한다', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('button', { name: '설치 목록 0' })).toBeVisible();
  await expect(page.locator('.asset-panel .placed-section')).toHaveCount(0);
  await expect.poll(() => readAssets(page)).toEqual([]);
  await page.getByRole('button', { name: 'FT-IR 설치', exact: true }).click();
  await expect(page.getByText('배치 미리보기', { exact: true })).toBeVisible();
  await expect.poll(() => readAssets(page)).toEqual([]);
  await page.getByRole('button', { name: '이 위치에 설치', exact: true }).click();
  await expect.poll(async () => (await readAssets(page)).length).toBe(1);
  expect((await readAssets(page))[0]).toMatchObject({ name: 'FT-IR', width: 100, depth: 64.6 });
  await page.getByRole('button', { name: '2D 도면', exact: true }).click();
  await expect(page.getByRole('button', { name: 'FT-IR 선택', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '3D 공간', exact: true }).click();
  await expect(page.locator('canvas')).toBeVisible();
  await page.waitForTimeout(600);
  expect(errors).toEqual([]);
});

test('직접 만든 블록은 도면 클릭으로 설치하고 저장·복원·실행 취소한다', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '2D 도면', exact: true }).click();
  await createBlock(page, '레이저 측정기', 80, 50, 100);
  const p = await page.locator('#floor-plan').evaluate(svg => {
    const point = (svg as SVGSVGElement).createSVGPoint(); point.x = 160; point.y = 180;
    const mapped = point.matrixTransform((svg as SVGSVGElement).getScreenCTM()!);
    return { x: mapped.x, y: mapped.y };
  });
  await page.mouse.click(p.x, p.y);
  await expect.poll(async () => (await readAssets(page))[0]?.x).toBe(160);
  await page.getByRole('button', { name: '실행 취소', exact: true }).click();
  await expect.poll(() => readAssets(page)).toEqual([]);
  await page.getByRole('button', { name: '다시 실행', exact: true }).click();
  await page.reload();
  await expect.poll(async () => (await readAssets(page)).length).toBe(1);
  const fileDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: '배치 저장', exact: true }).click();
  expect((await fileDownload).suggestedFilename()).toBe('labspace-layout.json');
  const pngDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: '도면 PNG', exact: true }).click();
  expect((await pngDownload).suggestedFilename()).toBe('labspace-floor-plan.png');
});

test('겹침과 천장 초과를 막고 작업대 위 배치를 허용한다', async ({ page }) => {
  await page.goto('/');
  await createBlock(page, '작업대', 120, 80, 80);
  await page.getByRole('button', { name: '이 위치에 설치', exact: true }).click();
  await createBlock(page, '측정기', 40, 40, 50);
  await expect(page.getByRole('button', { name: '이 위치에 설치', exact: true })).toBeDisabled();
  await expect(page.locator('.placement-strip')).toContainText('겹칩니다');
  await page.getByLabel('위치 바닥 높이', { exact: true }).fill('80');
  await page.getByRole('button', { name: '이 위치에 설치', exact: true }).click();
  await expect.poll(async () => (await readAssets(page)).length).toBe(2);
  await page.locator('.inspector-content').getByLabel('높이', { exact: true }).fill('230');
  await page.getByRole('button', { name: '수정 저장', exact: true }).click();
  await expect(page.locator('.inspector-panel .form-error')).toContainText('천장');
  expect((await readAssets(page))[1].height).toBe(50);
});

test('회전·이동·삭제는 2D와 3D의 같은 배치를 변경한다', async ({ page }) => {
  await page.goto('/');
  await createBlock(page, '장비 A', 80, 40, 80);
  await page.keyboard.press('r');
  await page.getByRole('button', { name: '이 위치에 설치', exact: true }).click();
  expect((await readAssets(page))[0].rotation).toBe(90);
  await page.getByRole('button', { name: '이동', exact: true }).click();
  await page.getByLabel('위치 X', { exact: true }).fill('150');
  await page.getByLabel('위치 Z', { exact: true }).fill('150');
  await page.getByRole('button', { name: '이 위치에 설치', exact: true }).click();
  expect((await readAssets(page))[0]).toMatchObject({ x: 160, z: 160, rotation: 90 });
  await page.getByRole('button', { name: '2D 도면', exact: true }).click();
  await expect(page.getByRole('button', { name: '장비 A 선택', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '블록 삭제', exact: true }).click();
  await expect.poll(() => readAssets(page)).toEqual([]);
  await page.getByRole('button', { name: '실행 취소', exact: true }).click();
  await expect.poll(async () => (await readAssets(page)).length).toBe(1);
});

test('3D 내부 탐색과 모바일 라이브러리가 동작한다', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('canvas')).toBeVisible();
  await page.getByRole('button', { name: '내부 탐색', exact: true }).click();
  await expect(page.getByRole('button', { name: '전체 보기', exact: true })).toBeVisible();
  await page.waitForTimeout(150);
  const before=await page.locator('canvas').screenshot();
  await page.keyboard.down('w'); await page.waitForTimeout(250); await page.keyboard.up('w');
  const after=await page.locator('canvas').screenshot();
  expect(before.equals(after)).toBe(false);
  await page.getByRole('button', { name: '전체 보기', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: '블록 라이브러리', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '블록 라이브러리', exact: true }).click();
  await page.getByRole('button', { name: 'FT-IR 설치', exact: true }).click();
  await expect(page.locator('.asset-panel')).not.toBeVisible();
  await page.getByRole('button', { name: '이 위치에 설치', exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('잘못된 배치 파일은 현재 배치를 바꾸지 않는다', async ({ page }) => {
  await page.goto('/');
  await createBlock(page, '장비', 60, 60, 80);
  await page.getByRole('button', { name: '이 위치에 설치', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ version: 2, assets: [{ id: 'invalid' }] })) });
  await expect(page.getByRole('status')).toContainText('올바르지');
  expect((await readAssets(page)).length).toBe(1);
  const exported = await readAssets(page);
  exported[0].name = '불러온 장비';
  await page.locator('input[type=file]').setInputFiles({ name: 'layout.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ version: 2, assets: exported })) });
  await expect.poll(async () => (await readAssets(page))[0]?.name).toBe('불러온 장비');
});

test('방 사이 틈과 에어샤워 공간에 걸친 블록을 거부한다', () => {
  const spanning = makeAsset({ name: '큰 블록', width: 620, depth: 150, height: 50, color: '#548fcd' });
  spanning.x = 620; spanning.z = 170;
  expect(placementError(spanning, [])).toContain('바닥 안');
  const corner = { ...spanning, width: 100, depth: 100, x: 710, z: 650 };
  expect(placementError(corner, [])).toContain('바닥 안');
  const valid = { ...spanning, width: 50, depth: 50, x: 875, z: 470 };
  expect(placementError(valid, [])).toBeNull();
  expect(() => validateImport([valid, valid])).toThrow();
});

test('HTTPS가 없는 서버 주소에서도 장비 생성·사용자 블록 생성·복제가 가능하다', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('http://labspace.test:5173/**', async route => {
    const url = new URL(route.request().url());
    url.hostname = '127.0.0.1';
    const response = await route.fetch({ url: url.href });
    await route.fulfill({ response });
  });
  await page.goto('http://labspace.test:5173');
  expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
  expect(await page.evaluate(() => typeof crypto.randomUUID)).toBe('undefined');
  await page.getByRole('button', { name: '2D 도면', exact: true }).click();
  await page.getByRole('button', { name: 'FT-IR 설치', exact: true }).click();
  await page.getByRole('button', { name: '이 위치에 설치', exact: true }).click();
  await expect.poll(async () => (await readAssets(page)).length).toBe(1);
  await page.getByRole('button', { name: '복제', exact: true }).click();
  await page.getByLabel('위치 X', { exact: true }).fill('100');
  await page.getByRole('button', { name: '이 위치에 설치', exact: true }).click();
  await createBlock(page, 'HTTP 장비', 40, 40, 60);
  await page.getByLabel('위치 X', { exact: true }).fill('350');
  await page.getByRole('button', { name: '이 위치에 설치', exact: true }).click();
  await expect.poll(async () => (await readAssets(page)).length).toBe(3);
  const assets = await readAssets(page);
  expect(new Set(assets.map((a: { id: string }) => a.id)).size).toBe(3);
  expect(errors).toEqual([]);
});

test('전체 3D 화면에서 방향키와 우클릭+WASD로 이동하고 우클릭을 놓으면 멈춘다', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/');
  const canvas = page.locator('canvas');
  await expect(canvas).toBeVisible();
  await page.waitForTimeout(200);
  const initial = await canvas.screenshot();
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(300);
  await page.keyboard.up('ArrowRight');
  await page.waitForTimeout(750);
  const arrows = await canvas.screenshot();
  expect(initial.equals(arrows)).toBe(false);
  await page.keyboard.down('w');
  await page.waitForTimeout(250);
  await page.keyboard.up('w');
  expect(arrows.equals(await canvas.screenshot())).toBe(true);

  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * .6, box.y + box.height * .6);
  await page.mouse.down({ button: 'right' });
  await page.keyboard.down('w');
  await page.mouse.move(box.x + box.width * .6 + 45, box.y + box.height * .6 - 25);
  await page.waitForTimeout(300);
  expect(arrows.equals(await canvas.screenshot())).toBe(false);
  await page.mouse.up({ button: 'right' });
  await page.waitForTimeout(750);
  const stopped = await canvas.screenshot();
  await page.waitForTimeout(250);
  expect(stopped.equals(await canvas.screenshot())).toBe(true);
  await page.keyboard.up('w');
  expect(errors).toEqual([]);
});

test('설치 블록을 더블클릭해 모든 속성을 수정하고 저장·취소할 수 있다', async ({ page }) => {
  await page.goto('/');
  await createBlock(page, '기존 장비', 60, 50, 80);
  await page.getByRole('button', { name: '이 위치에 설치', exact: true }).click();
  const originalId = (await readAssets(page))[0].id;
  await page.getByRole('button', { name: '2D 도면', exact: true }).click();
  await page.getByRole('button', { name: '기존 장비 선택', exact: true }).dblclick();
  const inspector = page.locator('.inspector-panel');
  await expect(inspector.getByLabel('선택한 블록 이름')).toBeFocused();
  await inspector.getByLabel('선택한 블록 이름').fill('수정한 장비');
  await inspector.getByLabel('가로', { exact: true }).fill('90');
  await inspector.getByLabel('세로', { exact: true }).fill('40');
  await inspector.getByLabel('높이', { exact: true }).fill('70');
  await inspector.getByLabel('위치 X', { exact: true }).fill('150');
  await inspector.getByLabel('위치 Z', { exact: true }).fill('130');
  await inspector.getByLabel('위치 바닥 높이', { exact: true }).fill('10');
  await inspector.getByRole('button', { name: '90° 회전', exact: true }).click();
  await inspector.getByRole('button', { name: '색상 2', exact: true }).click();
  const save = inspector.getByRole('button', { name: '수정 저장', exact: true });
  const saveBox = (await save.boundingBox())!;
  expect(saveBox.y + saveBox.height).toBeLessThan(page.viewportSize()!.height);
  await save.click();
  await expect.poll(async () => (await readAssets(page))[0]?.name).toBe('수정한 장비');
  expect((await readAssets(page))[0]).toMatchObject({ id: originalId, width: 90, depth: 40, height: 70, x: 160, z: 130, elevation: 10, rotation: 90, color: '#50a898' });
  await expect(page.getByRole('button', { name: '수정한 장비 선택', exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /설치 목록/ }).click();
  await page.getByRole('button', { name: '수정한 장비 수정', exact: true }).click();
  await inspector.getByLabel('가로', { exact: true }).fill('600');
  await save.click();
  await expect(inspector.getByRole('alert')).toContainText('바닥 안');
  expect((await readAssets(page))[0].width).toBe(90);
  await inspector.getByRole('button', { name: '취소', exact: true }).click();
  await expect(inspector.getByLabel('가로', { exact: true })).toHaveValue('90');
  await expect(save).toBeDisabled();
  await expect(inspector.getByRole('alert')).toHaveCount(0);

  const canvas = page.locator('canvas');
  const before = await canvas.screenshot();
  await inspector.getByLabel('선택한 블록 이름').focus();
  await page.keyboard.down('ArrowRight'); await page.waitForTimeout(250); await page.keyboard.up('ArrowRight');
  expect(before.equals(await canvas.screenshot())).toBe(true);
});
