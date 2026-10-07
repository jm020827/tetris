import {expect,test} from '@playwright/test';
import {PRESETS} from '../src/catalog';
import {ROOM_HEIGHT,clearOfWalls} from '../src/floorPlan';
import {makeAsset,reviseCatalogDimensions,validateImport,type Asset} from '../src/model';

test('PDF의 원래 가로·세로와 사진 추정 높이를 유지한다',()=>{
  const expected:Record<string,number[]>={afm:[230,100,175],profilometer:[126,50,135],ftir:[100,64.6,80],hall:[45,64.6,70],semiconductor:[50,50,45],logic:[50,50,40],'wet-organic':[240,112,210],'wet-acid':[240,112,210],'aligner-1':[110,110,155],'aligner-2':[110,110,160],spin:[50,50,48],dicing:[60,80,167],rtp:[102,120,120],asher:[150,150,220],furnace:[240,75,140],maskless:[80,90,60],ald:[180,80,210],microscope:[30,30,55]};
  for(const [kind,dimensions] of Object.entries(expected)){const p=PRESETS.find(p=>p.modelKey===kind)!;expect([p.width,p.depth,p.height],p.name).toEqual(dimensions);}
  expect(ROOM_HEIGHT).toBe(270);
  for(const p of PRESETS){
    const original={...makeAsset(p),x:240,z:360,rotation:90,color:'#ff3399',name:'사용자 이름'};
    const wrong={...original,width:p.retractedFootprint?.[0]??p.width,depth:p.retractedFootprint?.[1]??p.depth,height:p.retractedHeight??p.height};
    const restored=reviseCatalogDimensions([wrong]);expect(restored.pending).toEqual([]);expect(restored.assets[0]).toEqual(original);
    expect(validateImport(restored.assets)).toHaveLength(1);
    const custom={...original,width:55,depth:55,height:85};expect(reviseCatalogDimensions([custom]).assets).toEqual([custom]);
  }
});

test('1cm 격자로 설치·이동한 배치를 저장하고 JSON으로 복원한다',async({page})=>{
  const read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('labspace.layout.v2')??'[]') as Asset[]);
  await page.goto('/');await page.getByRole('button',{name:'2D 도면',exact:true}).click();await page.getByLabel('배치 격자 크기').selectOption('1');
  await page.getByLabel('장비 검색').fill('디지털');await page.getByRole('button',{name:'디지털 현미경 설치',exact:true}).click();await page.getByRole('button',{name:'이 위치에 설치',exact:true}).click();
  const a=(await read())[0];expect(a).toMatchObject({width:44.6,depth:15.3,height:45,gridSize:1});expect((a.x-22.5)%1).toBe(0);expect((a.z-8)%1).toBe(0);
  // Zoom around the equipment so a 1cm cell spans several screen pixels.
  await page.getByRole('button',{name:'디지털 현미경 선택',exact:true}).hover();
  for(let i=0;i<4;i++){const previous=await page.locator('#floor-plan').getAttribute('viewBox');await page.mouse.wheel(0,-250);await expect(page.locator('#floor-plan')).not.toHaveAttribute('viewBox',previous!);}
  await page.getByRole('button',{name:'디지털 현미경 선택',exact:true}).click({button:'right'});await page.getByRole('menuitem',{name:'이동',exact:true}).click();
  const point=await page.locator('#floor-plan').evaluate((el,{x,z})=>{const svg=el as SVGSVGElement,p=svg.createSVGPoint();p.x=x;p.y=z;const s=p.matrixTransform(svg.getScreenCTM()!);return{x:s.x,y:s.y};},{x:a.x+1,z:a.z});
  await page.mouse.click(point.x,point.y);await expect.poll(async()=>(await read())[0].x).toBe(a.x+1);
  const moved=(await read())[0];await page.reload();await expect(page.getByLabel('배치 격자 크기')).toHaveValue('1');expect((await read())[0]).toEqual(moved);
  const downloadPromise=page.waitForEvent('download');await page.getByRole('button',{name:'배치 저장',exact:true}).click();const download=await downloadPromise;const {readFile}=await import('node:fs/promises');const exported=JSON.parse(await readFile((await download.path())!,'utf8'));expect(exported.gridSize).toBe(1);expect(exported.assets[0]).toEqual(moved);
  await page.getByLabel('배치 격자 크기').selectOption('20');await page.locator('input[type=file]').setInputFiles({name:'restore.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(exported))});await expect(page.getByLabel('배치 격자 크기')).toHaveValue('1');expect((await read())[0]).toEqual(moved);
});

test('에어샤워 문은 작은방을 향하고 문 앞 벽에 가리지 않으며 통과 가능하다',async({page})=>{
  await page.goto('/');await expect(page.locator('canvas')).toHaveAttribute('data-camera-position',/.+/);
  const door=await page.evaluate(async()=>{
    const {_roots}=await import('/node_modules/.vite/deps/@react-three_fiber.js');const T=await import('/node_modules/.vite/deps/three.js');const {scene,camera}=_roots.get(document.querySelector('canvas')).store.getState();scene.updateMatrixWorld(true);
    const d=scene.getObjectByName('air-shower-door'),direction=new T.Vector3(0,0,1).transformDirection(d.matrixWorld),ray=new T.Raycaster();ray.camera=camera;ray.layers.enableAll();ray.set(new T.Vector3(8.2,1.4,6.9),new T.Vector3(-1,0,0));const h=ray.intersectObjects(scene.children,true).find(h=>h.object.isMesh);let o=h.object;while(o&&o!==d)o=o.parent;return{direction:direction.toArray(),doorFirst:o===d,x:h.point.x};
  });expect(door.direction[0]).toBeCloseTo(1);expect(door.direction[2]).toBeCloseTo(0);expect(door.doorFirst).toBe(true);expect(door.x).toBeCloseTo(7.681,2);
  for(let x=720;x<=810;x+=5)expect(clearOfWalls(x,690),`x=${x}`).toBe(true);expect(clearOfWalls(721,615)).toBe(false);
  await page.getByRole('button',{name:'2D 도면',exact:true}).click();await expect(page.locator('[data-air-shower-door="small"]')).toBeVisible();
});
