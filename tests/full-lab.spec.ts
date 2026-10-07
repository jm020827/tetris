import {expect,test,type Page} from '@playwright/test';
import {PDF_EQUIPMENT,MODEL_KEYS,PRESETS} from '../src/catalog';
import {DOORS,ROOMS,clearOfWalls,roomContaining} from '../src/floorPlan';
import {bounds,makeAsset,migrateLegacy,occupiedSize,placementError,snapPlacement,validateImport,type Asset} from '../src/model';
const read=(page:Page)=>page.evaluate(()=>JSON.parse(localStorage.getItem('labspace.layout.v2')??'[]'));
const pose=(page:Page)=>page.locator('canvas').evaluate(c=>({position:c.dataset.cameraPosition,rotation:c.dataset.cameraRotation}));
function populate(){const assets:Asset[]=[];for(const preset of PDF_EQUIPMENT){let found=false;const a=makeAsset(preset,preset.preferredRoom);for(const room of [ROOMS.find(r=>r.id===preset.preferredRoom)!,ROOMS.find(r=>r.id!==preset.preferredRoom)!]){for(let z=room.origin[1]+20;z<934&&!found;z+=20)for(let x=room.origin[0]+20;x<(room.id==='big'?696:1062);x+=20){const next=snapPlacement(a,x,z);if(!placementError(next,assets)){assets.push(next);found=true;break;}}if(found)break;}expect(found,preset.name).toBe(true);}return assets;}

test('전체 도면의 두 방과 닫힌 연결문, 실제 출입문을 구분한다',()=>{
  expect(ROOMS).toHaveLength(2);expect(roomContaining({left:40,right:440,top:40,bottom:900})?.id).toBe('big');
  expect(roomContaining({left:780,right:1000,top:310,bottom:740})?.id).toBe('small');
  expect(roomContaining({left:520,right:540,top:200,bottom:310})).toBeUndefined();
  expect(clearOfWalls(696,450)).toBe(true);expect(clearOfWalls(696,320)).toBe(false);expect(clearOfWalls(696,580)).toBe(false);expect(DOORS.find(d=>d.id==='connecting')?.closed).toBe(true);
  expect(clearOfWalls(758,290)).toBe(true);expect(clearOfWalls(800,830)).toBe(false);expect(clearOfWalls(720,690)).toBe(true);
});
test('PDF 18종의 크기와 모델 및 사진을 갖고 모두 설치 가능하다',()=>{
  expect(PDF_EQUIPMENT).toHaveLength(18);expect(new Set(PDF_EQUIPMENT.map(a=>a.modelKey)).size).toBe(18);
  for(const preset of PDF_EQUIPMENT){expect(MODEL_KEYS).toContain(preset.modelKey);expect(preset.photo).toBeDefined();expect(preset.heightNote).toBeTruthy();}
  expect(PDF_EQUIPMENT.find(p=>p.modelKey==='ftir')).toMatchObject({width:100,depth:64.6});
  expect(validateImport(populate())).toHaveLength(18);
});
test('장비의 크기를 보존하고 점유 면적을 칸에 올림해 겹침을 막는다',()=>{
  const a=makeAsset(PRESETS.find(p=>p.modelKey==='digital-microscope')!);
  expect(a).toMatchObject({width:44.6,depth:15.3,gridSize:20});expect(occupiedSize(a)).toEqual({width:60,depth:20});
  for(const step of [1,10,20,30,60])for(const rotation of [0,90,180,270]){const placed=snapPlacement({...a,rotation},347,389,step),b=bounds(placed,true);expect(b.left%step).toBe(0);expect(b.top%step).toBe(0);expect(placed.width).toBe(44.6);}
  const first=snapPlacement(a,100,100),second={...first,id:'second',x:first.x+50};
  expect(bounds(first).right).toBeLessThan(bounds(second).left);expect(placementError(second,[first])).toContain('점유 칸');
});
test('이전 작은방 배치를 회전 이동하면서 ID와 실제 크기를 보존한다',()=>{
  const a={id:'old-id',name:'FT-IR',width:46,depth:64.6,height:80,color:'#548fcd',x:150,z:160,elevation:0,rotation:0};
  const result=migrateLegacy([a]);expect(result[0]).toMatchObject({id:'old-id',width:46,depth:64.6,rotation:90,modelKey:'ftir',gridSize:0});
  expect(roomContaining(bounds(result[0]))?.id).toBe('small');expect(result[0].z).toBeCloseTo(440.316,2);
});
test('기존 브라우저 배치를 보존한 채 v2로 자동 이관한다',async({page})=>{
  const legacy=[{id:'legacy',name:'장비',width:50,depth:50,height:50,color:'#548fcd',x:150,z:150,elevation:0,rotation:0}];
  await page.addInitScript(v=>localStorage.setItem('labspace.layout.v1',JSON.stringify(v)),legacy);await page.goto('/');
  await expect.poll(async()=>(await read(page))[0]?.id).toBe('legacy');expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('labspace.layout.v1')!))).toEqual(legacy);
});
test('카메라 제자리 시선 회전과 2D 왕복 후 시점 보존',async({page})=>{
  await page.goto('/');await expect(page.locator('canvas')).toHaveAttribute('data-camera-position',/.+/);const before=await pose(page);const box=(await page.locator('canvas').boundingBox())!;
  await page.mouse.move(box.x+box.width*.5,box.y+box.height*.5);await page.mouse.down({button:'right'});await page.mouse.move(box.x+box.width*.5+70,box.y+box.height*.5-20,{steps:6});await page.mouse.up({button:'right'});
  const after=await pose(page);expect(after.position).toEqual(before.position);expect(after.rotation).not.toEqual(before.rotation);
  await page.getByRole('button',{name:'2D 도면',exact:true}).click();await page.getByRole('button',{name:'3D 공간',exact:true}).click();await expect.poll(()=>pose(page)).toEqual(after);
  await page.getByRole('button',{name:'내부 탐색',exact:true}).click();await page.waitForTimeout(150);const walk=await pose(page);
  await page.getByRole('button',{name:'2D 도면',exact:true}).click();await page.getByRole('button',{name:'3D 공간',exact:true}).click();await expect.poll(()=>pose(page)).toEqual(walk);
});
test('실물 모델 18종을 렌더링하고 전체 및 개별 모양을 전환한다',async({page})=>{
  test.setTimeout(60000);const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));const assets=populate();await page.addInitScript(a=>localStorage.setItem('labspace.layout.v2',JSON.stringify(a)),assets);await page.goto('/');
  await expect(page.locator('canvas')).toHaveAttribute('data-camera-position',/.+/);await page.waitForTimeout(600);
  const rendered=await page.evaluate(async()=>{const {_roots}=await import('/node_modules/.vite/deps/@react-three_fiber.js');const T=await import('/node_modules/.vite/deps/three.js');const {scene}=_roots.get(document.querySelector('canvas')).store.getState();scene.updateMatrixWorld(true);const boxes:{id:string;min:number[];max:number[]}[]=[];scene.traverse(o=>{if(o.userData.assetId){const box=new T.Box3();o.traverse(m=>{if(m.isMesh){m.geometry.computeBoundingBox();box.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld));}});boxes.push({id:o.userData.assetId,min:box.min.toArray(),max:box.max.toArray()});}});return boxes;});
  expect(rendered).toHaveLength(18);for(const box of rendered){const a=assets.find(a=>a.id===box.id)!;expect(box.max[1]-box.min[1],a.name).toBeCloseTo(a.height/100,4);expect(box.min[1]).toBeCloseTo(a.elevation/100,4);expect(box.max[1]).toBeLessThan(2.7);}
  const detail=await page.locator('canvas').screenshot();await page.getByLabel('전체 실물 모양',{exact:true}).uncheck();expect(detail.equals(await page.locator('canvas').screenshot())).toBe(false);
  await page.getByLabel('전체 실물 모양',{exact:true}).check();await page.getByRole('button',{name:/설치 목록/}).click();await page.getByRole('button',{name:'AFM 수정',exact:true}).click();await page.getByLabel('이 장비의 실물 모양',{exact:true}).uncheck();await page.getByRole('button',{name:'수정 저장',exact:true}).click();
  await expect.poll(async()=>(await read(page)).find((a:Asset)=>a.modelKey==='afm')?.showModel).toBe(false);
  await page.getByRole('button',{name:'2D 도면',exact:true}).click();await expect(page.locator('[data-footprint]')).toHaveCount(18);await expect(page.locator('[data-label]')).toHaveCount(18);
  await page.evaluate(()=>document.fonts.ready);
  await expect(page.locator('[data-export-labels]')).toBeHidden();await page.getByRole('button',{name:'이름 표시',exact:true}).click();await expect(page.locator('[data-export-labels]')).toBeVisible();
  expect(await page.locator('[data-label]>rect').count()).toBe(0);
  expect(errors).toEqual([]);
});
test('좁은 현미경도 2D에서 이름을 온전히 표시하고 점유 칸을 보여준다',async({page})=>{
  await page.goto('/');await page.getByRole('button',{name:'2D 도면',exact:true}).click();await page.getByLabel('장비 검색').fill('디지털');await page.getByRole('button',{name:'디지털 현미경 설치',exact:true}).click();await page.getByRole('button',{name:'이 위치에 설치',exact:true}).click();
  const a=(await read(page))[0],label=page.locator(`[data-label="${a.id}"]`);await expect(label).toBeHidden();await page.getByRole('button',{name:'디지털 현미경 선택',exact:true}).hover();await expect(page.getByRole('tooltip')).toContainText('디지털 현미경');await page.getByRole('button',{name:'이름 표시',exact:true}).click();await expect(label).toBeVisible();await expect(label).toContainText('디지털 현미경');await expect(label).toHaveAttribute('pointer-events','none');
  const fitted=await label.evaluate(t=>{const r=(t as SVGGraphicsElement).getBoundingClientRect(),b=document.querySelector(`[data-footprint="${t.getAttribute('data-label')}"]`)!.getBoundingClientRect();return r.width<=b.width+1&&r.height<=b.height+1;});expect(fitted).toBe(true);
  await expect(page.locator('.cell-info')).toContainText('3 × 1칸');await page.getByLabel('배치 격자 크기').selectOption('30');await page.getByRole('button',{name:'이동',exact:true}).click();await expect(page.locator('.cell-info')).toContainText('2 × 1칸');
});
test('방별 조명을 독립적으로 켜고 끄며 설정이 저장된다',async({page})=>{
  await page.goto('/');await expect(page.locator('canvas')).toHaveAttribute('data-camera-position',/.+/);
  const on=await page.locator('canvas').screenshot();await page.getByRole('button',{name:'큰방 황색등 ON',exact:true}).click();await expect(page.getByRole('button',{name:'작은방 백색등 ON',exact:true})).toHaveAttribute('aria-pressed','true');expect(on.equals(await page.locator('canvas').screenshot())).toBe(false);
  await page.getByRole('button',{name:'작은방 백색등 ON',exact:true}).click();await page.reload();await expect(page.getByRole('button',{name:'큰방 황색등 OFF',exact:true})).toHaveAttribute('aria-pressed','false');await expect(page.getByRole('button',{name:'작은방 백색등 OFF',exact:true})).toHaveAttribute('aria-pressed','false');
});
