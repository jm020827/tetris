import {expect,test,type Page} from '@playwright/test';
const sample={id:'equipment-color',name:'FT-IR',width:100,depth:64.6,height:80,modelKey:'ftir',showModel:true,color:'#548fcd',x:330,z:450,elevation:0,rotation:0,gridSize:20};
const assets=(page:Page)=>page.evaluate(()=>JSON.parse(localStorage.getItem('labspace.layout.v2')??'[]'));
async function setup(page:Page){await page.addInitScript(a=>{if(!localStorage.getItem('labspace.layout.v2'))localStorage.setItem('labspace.layout.v2',JSON.stringify([a]));},sample);await page.goto('/');await expect(page.locator('canvas')).toHaveAttribute('data-camera-position',/.+/);}
async function envelope(page:Page){return page.evaluate(async()=>{
  const {_roots}=await import('/node_modules/.vite/deps/@react-three_fiber.js');const {scene}=_roots.get(document.querySelector('canvas')).store.getState();const box=scene.getObjectByName('block-envelope-equipment-color');if(!box)return null;
  const m=box.material[0];return{opacity:m.opacity,color:m.color.getHexString(),fill:m.map?Array.from(m.map.image.getContext('2d').getImageData(0,0,1,1).data):null};
});}

test('반투명 박스 토글이 3D 렌더링·이동·새로고침·배치 파일에 반영된다',async({page})=>{
  await setup(page);expect((await envelope(page))!.opacity).toBeLessThan(1);
  await page.getByLabel('반투명 박스 표시',{exact:true}).uncheck();await expect.poll(()=>envelope(page)).toBeNull();
  await page.getByRole('button',{name:/설치 목록/}).click();await page.getByRole('button',{name:'FT-IR 수정',exact:true}).click();expect(await envelope(page)).toBeNull();
  await page.getByRole('button',{name:'이동',exact:true}).click();expect(await envelope(page)).toBeNull();await page.getByRole('button',{name:'이 위치에 설치',exact:true}).click();
  await page.reload();await expect(page.getByLabel('반투명 박스 표시',{exact:true})).not.toBeChecked();await expect(page.locator('canvas')).toHaveAttribute('data-camera-position',/.+/);expect(await envelope(page)).toBeNull();
  const promise=page.waitForEvent('download');await page.getByRole('button',{name:'배치 저장',exact:true}).click();const download=await promise;const {readFile}=await import('node:fs/promises');const data=await readFile((await download.path())!,'utf8');expect(JSON.parse(data).showBounds).toBe(false);
  await page.getByLabel('반투명 박스 표시',{exact:true}).check();await expect.poll(()=>envelope(page)).not.toBeNull();await page.locator('input[type=file]').setInputFiles({name:'bounds.json',mimeType:'application/json',buffer:Buffer.from(data)});await expect(page.getByLabel('반투명 박스 표시',{exact:true})).not.toBeChecked();await expect.poll(()=>envelope(page)).toBeNull();
  await page.getByLabel('전체 실물 모양',{exact:true}).uncheck();await expect.poll(async()=>(await envelope(page))?.opacity).toBe(1);
  await page.getByRole('button',{name:'2D 도면',exact:true}).click();await expect(page.locator('[data-footprint="equipment-color"]')).toBeVisible();
});

test('설치 장비 색상은 즉시 저장되고 다른 수정 중인 값·위치·크기를 바꾸지 않는다',async({page})=>{
  await setup(page);await expect(page.locator('.inspector-panel')).toBeHidden();
  await page.getByRole('button',{name:/설치 목록/}).click();await page.getByRole('button',{name:'FT-IR 수정',exact:true}).click();
  const inspector=page.locator('.inspector-panel');await expect(inspector.locator('.inspector-color')).toBeInViewport();
  await inspector.getByLabel('가로',{exact:true}).fill('90');await inspector.getByLabel('직접 지정 색상',{exact:true}).fill('#ff4477');
  await expect.poll(async()=>(await assets(page))[0].color).toBe('#ff4477');await expect(inspector.getByLabel('가로',{exact:true})).toHaveValue('90');expect((await assets(page))[0]).toMatchObject({...sample,color:'#ff4477'});await expect.poll(async()=>(await envelope(page))!.color).toBe('ff4477');
  await inspector.getByRole('button',{name:'취소',exact:true}).click();await expect(inspector.getByLabel('가로',{exact:true})).toHaveValue('100');expect((await assets(page))[0].color).toBe('#ff4477');
  await page.getByLabel('전체 실물 모양',{exact:true}).uncheck();await expect.poll(async()=>(await envelope(page))!.fill).toEqual([255,68,119,255]);
  await page.getByRole('button',{name:'실행 취소',exact:true}).click();await expect.poll(async()=>(await assets(page))[0].color).toBe(sample.color);await page.getByRole('button',{name:'다시 실행',exact:true}).click();await expect.poll(async()=>(await assets(page))[0].color).toBe('#ff4477');
  await page.reload();await page.getByRole('button',{name:'2D 도면',exact:true}).click();await expect(page.locator('[data-footprint="equipment-color"]')).toHaveAttribute('fill','#ff4477');
  await expect(page.getByLabel('지도 설정')).toContainText('칸 크기');await expect(page.locator('.inspector-panel').getByLabel('카메라 이동 속도')).toHaveCount(0);await expect(page.locator('.inspector-panel').getByLabel('배치 격자 크기')).toHaveCount(0);
});

test('에어샤워 이름은 떠 있는 이름표 대신 바닥에 표시한다',async({page})=>{
  await page.goto('/');await expect(page.locator('canvas')).toHaveAttribute('data-camera-position',/.+/);
  const inspect=()=>page.evaluate(async()=>{const {_roots}=await import('/node_modules/.vite/deps/@react-three_fiber.js');const T=await import('/node_modules/.vite/deps/three.js');const {scene}=_roots.get(document.querySelector('canvas')).store.getState();scene.updateMatrixWorld(true);const booth=scene.getObjectByName('air-shower');let sprites=0;booth.traverse(o=>{if(o.isSprite)sprites++;});const floor=scene.getObjectByName('floor-label-에어샤워');return{sprites,position:floor?.getWorldPosition(new T.Vector3()).toArray(),normal:floor?new T.Vector3(0,0,1).transformDirection(floor.matrixWorld).toArray():null};});
  const result=await inspect();expect(result.sprites).toBe(0);expect(result.position![1]).toBeCloseTo(.025);expect(result.normal![1]).toBeCloseTo(1);expect(result.position![0]).toBeGreaterThan(7.66);
  await page.getByRole('button',{name:'이름 표시',exact:true}).click();expect((await inspect()).position).toBeUndefined();
});
