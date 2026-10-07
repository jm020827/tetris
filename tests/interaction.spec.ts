import {expect,test,type Page} from '@playwright/test';
import {PRESETS} from '../src/catalog';
import {makeAsset,reviseCatalogDimensions,type Asset} from '../src/model';
const read=(page:Page)=>page.evaluate(()=>JSON.parse(localStorage.getItem('labspace.layout.v2')??'[]') as Asset[]);
const sample={id:'test-equipment',name:'테스트 장비',width:60,depth:40,height:80,color:'#548fcd',x:240,z:360,elevation:0,rotation:0,gridSize:20};
async function setup(page:Page,view='2d'){
  await page.addInitScript(a=>localStorage.setItem('labspace.layout.v2',JSON.stringify([a])),sample);await page.goto('/');
  if(view==='2d')await page.getByRole('button',{name:'2D 도면',exact:true}).click();else await expect(page.locator('canvas')).toHaveAttribute('data-camera-position',/.+/);
}
const world=(page:Page,x:number,z:number)=>page.locator('#floor-plan').evaluate((node,{x,z})=>{const svg=node as SVGSVGElement,p=svg.createSVGPoint();p.x=x;p.y=z;const q=p.matrixTransform(svg.getScreenCTM()!);return{x:q.x,y:q.y};},{x,z});
const pose=(page:Page)=>page.locator('canvas').evaluate(c=>({position:c.dataset.cameraPosition!.split(',').map(Number),rotation:c.dataset.cameraRotation}));
async function screen3d(page:Page){return page.evaluate(async()=>{const {_roots}=await import('/node_modules/.vite/deps/@react-three_fiber.js');const T=await import('/node_modules/.vite/deps/three.js');const canvas=document.querySelector('canvas')!,state=_roots.get(canvas).store.getState(),r=canvas.getBoundingClientRect(),p=new T.Vector3(2.4,.8,3.6).project(state.camera);return{x:r.x+(p.x+1)/2*r.width,y:r.y+(-p.y+1)/2*r.height};});}

test('2D 우클릭으로 이동·회전·색상·삭제하고 실행 취소한다',async({page})=>{
  await setup(page);const asset=page.getByRole('button',{name:'테스트 장비 선택',exact:true});await asset.click({button:'right'});
  const menu=page.getByRole('menu',{name:'블록 메뉴'});await expect(menu).toBeVisible();await menu.getByRole('menuitem',{name:'90° 회전'}).click();expect((await read(page))[0].rotation).toBe(90);
  await asset.click({button:'right'});await menu.getByLabel('메뉴 블록 색상').fill('#ff00aa');await expect.poll(async()=>(await read(page))[0].color).toBe('#ff00aa');
  await menu.getByRole('menuitem',{name:'이동',exact:true}).click();await expect(page.locator('.placement-strip')).toBeVisible();
  const point=await world(page,100,110);await page.mouse.click(point.x,point.y);await expect.poll(async()=>(await read(page))[0].x).toBe(100);
  const updated=(await read(page))[0];expect(updated.z).toBe(110);await page.getByRole('button',{name:'테스트 장비 선택',exact:true}).click({button:'right'});await menu.getByRole('menuitem',{name:'삭제',exact:true}).click();expect(await read(page)).toHaveLength(0);await page.getByRole('button',{name:'실행 취소',exact:true}).click();expect((await read(page))[0]).toMatchObject(updated);
});

test('2D 관전에서는 화면이 이동하고 이동 모드에서는 장비를 격자에 끌어 놓는다',async({page})=>{
  await setup(page);await expect(page.getByRole('button',{name:'관전 모드',exact:true})).toHaveAttribute('aria-pressed','true');
  const svg=page.locator('#floor-plan'),initial=await svg.getAttribute('viewBox'),a=await world(page,240,360);
  await page.mouse.move(a.x,a.y);await page.mouse.down();await page.mouse.move(a.x+70,a.y+20,{steps:8});await page.mouse.up();expect(await svg.getAttribute('viewBox')).not.toBe(initial);expect((await read(page))[0]).toMatchObject(sample);
  await page.getByRole('button',{name:'도면 배율 초기화',exact:true}).click();await page.getByRole('button',{name:'이동 모드',exact:true}).click();const start=await world(page,240,360),end=await world(page,390,440),view=await svg.getAttribute('viewBox');
  await page.mouse.move(start.x,start.y);await page.mouse.down();await page.mouse.move(end.x,end.y,{steps:12});await page.mouse.up();await expect.poll(async()=>(await read(page))[0].x).toBe(390);expect((await read(page))[0].z).toBe(440);expect(await svg.getAttribute('viewBox')).toBe(view);
  await page.getByRole('button',{name:'실행 취소',exact:true}).click();expect((await read(page))[0]).toMatchObject(sample);
});

test('3D 좌클릭은 카메라 이동, 우클릭 드래그는 시야, 짧은 우클릭은 장비 메뉴',async({page})=>{
  await setup(page,'3d');const before=await pose(page),box=(await page.locator('canvas').boundingBox())!;
  await page.mouse.move(box.x+box.width*.45,box.y+box.height*.5);await page.mouse.down();await page.mouse.move(box.x+box.width*.45+60,box.y+box.height*.5-20,{steps:8});await page.mouse.up();
  const panned=await pose(page);expect(panned.position).not.toEqual(before.position);expect(panned.rotation).toBe(before.rotation);
  await page.mouse.down({button:'right'});await page.mouse.move(box.x+box.width*.45+100,box.y+box.height*.5+10,{steps:8});await page.mouse.up({button:'right'});
  const looked=await pose(page);expect(looked.position).toEqual(panned.position);expect(looked.rotation).not.toBe(panned.rotation);await expect(page.getByRole('menu')).toHaveCount(0);
  await page.getByRole('button',{name:'시점 초기화',exact:true}).click();const target=await screen3d(page);await page.mouse.click(target.x,target.y,{button:'right'});const menu=page.getByRole('menu');await expect(menu).toContainText('테스트 장비');await menu.getByRole('menuitem',{name:'속성 수정'}).click();await expect(page.getByLabel('선택한 블록 이름')).toHaveValue('테스트 장비');
});

test('좌클릭을 누른 채 WASD로 이동하고 놓으면 멈춘다',async({page})=>{
  await setup(page,'3d');const r=(await page.locator('canvas').boundingBox())!,before=await pose(page);await page.mouse.move(r.x+r.width*.7,r.y+r.height*.3);await page.mouse.down();await page.keyboard.down('w');await expect.poll(async()=>(await pose(page)).position).not.toEqual(before.position);await page.mouse.up();const stopped=await pose(page);await page.waitForTimeout(180);expect(await pose(page)).toEqual(stopped);await page.keyboard.up('w');
});

test('3D 이동 모드에서 장비를 드래그해도 카메라는 움직이지 않는다',async({page})=>{
  await setup(page,'3d');await page.getByRole('button',{name:'이동 모드',exact:true}).click();const target=await screen3d(page),before=await pose(page);
  await page.mouse.move(target.x,target.y);await page.mouse.down();await page.mouse.move(target.x+35,target.y-20,{steps:12});await page.mouse.up();
  await expect.poll(async()=>(await read(page))[0].x).not.toBe(sample.x);expect(await pose(page)).toEqual(before);expect((await read(page))[0].id).toBe(sample.id);
});

test('속도 조절이 카메라 이동에 반영되고 새로고침 후에도 유지된다',async({page})=>{
  await setup(page,'3d');const slider=page.getByLabel('카메라 이동 속도');
  const drag=async()=>{const r=(await page.locator('canvas').boundingBox())!;await page.mouse.move(r.x+r.width*.5,r.y+r.height*.5);await page.mouse.down();await page.mouse.move(r.x+r.width*.5+100,r.y+r.height*.5,{steps:10});await page.mouse.up();};
  const start=(await pose(page)).position;await drag();const slow=(await pose(page)).position;
  await page.getByRole('button',{name:'시점 초기화',exact:true}).click();await slider.fill('2');await drag();const fast=(await pose(page)).position;
  const distance=(a:number[])=>Math.hypot(...a.map((v,i)=>v-start[i]));expect(distance(fast)/distance(slow)).toBeCloseTo(2,1);await page.reload();await expect(slider).toHaveValue('2');
});

test('일반 3D 화면에도 문 위 벽이 양옆 벽과 천장까지 이어진다',async({page})=>{
  await setup(page,'3d');const lintels=await page.evaluate(async()=>{const {_roots}=await import('/node_modules/.vite/deps/@react-three_fiber.js');const T=await import('/node_modules/.vite/deps/three.js');const state=_roots.get(document.querySelector('canvas')).store.getState();state.scene.updateMatrixWorld(true);return ['connecting-lintel','small-entry-lintel','air-shower-lintel'].map(name=>{const o=state.scene.getObjectByName(name);if(!o)return{name,missing:true};const b=new T.Box3().setFromObject(o);return{name,min:b.min.toArray(),max:b.max.toArray()};});});
  for(const l of lintels){expect(l.missing,l.name).toBeUndefined();expect(l.min![1]).toBeCloseTo(2.2);expect(l.max![1]).toBeCloseTo(2.7);}
});

test('잘못 바뀐 치수는 백업 후 복원하고 사용자 높이와 다른 장비 위치는 보존한다',async({page})=>{
  const asher={...makeAsset(PRESETS.find(p=>p.modelKey==='asher')!),width:150,depth:150,height:100,x:240,z:360};
  const result=reviseCatalogDimensions([asher]);expect(result.changed).toBe(1);expect(result.assets[0]).toMatchObject({width:150,depth:150,height:220,x:240,z:360});
  const custom={...asher,height:200};expect(reviseCatalogDimensions([custom]).assets).toEqual([custom]);
  const oldAsher={...asher,width:60,depth:61.5,height:100};
  const neighbor={...sample,id:'neighbor',x:310};const restored=reviseCatalogDimensions([oldAsher,neighbor]);expect(restored.pending).toEqual([]);expect(restored.moved).toEqual(['PR asher']);expect(restored.assets[0]).toMatchObject({width:150,depth:150});expect(restored.assets[1]).toEqual(neighbor);
  await page.addInitScript(a=>localStorage.setItem('labspace.layout.v2',JSON.stringify([a])),asher);await page.goto('/');await expect.poll(async()=>(await read(page))[0].height).toBe(220);expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('labspace.layout.before-footprint-restore')!)[0].height)).toBe(100);
});

test('PNG는 이름이 꺼져 있어도 전체 도면과 블록 안 이름을 5000px로 저장한다',async({page})=>{
  await setup(page);await expect(page.locator('[data-export-labels]')).toBeHidden();await page.getByRole('button',{name:'도면 확대',exact:true}).click();
  await page.evaluate(()=>{const original=XMLSerializer.prototype.serializeToString;XMLSerializer.prototype.serializeToString=function(node){if(node instanceof SVGElement){(window as any).__exportSvg=node.outerHTML;}return original.call(this,node);};});
  const promise=page.waitForEvent('download');await page.getByRole('button',{name:'도면 PNG',exact:true}).click();const download=await promise;expect(download.suggestedFilename()).toBe('labspace-floor-plan.png');
  const svg=await page.evaluate(()=>(window as any).__exportSvg as string);expect(svg).toContain('width="5000"');expect(svg).toContain('height="4500"');expect(svg).toContain('viewBox="-70 -70 1230 1110"');expect(svg).toContain('display: inline');expect(svg).toContain('data-export-text="테스트 장비"');expect(svg).not.toContain('<text');expect(svg).toContain('data:image/png;base64');
  const path=await download.path();const {readFile}=await import('node:fs/promises');const bytes=await readFile(path!);expect(bytes.readUInt32BE(16)).toBe(5000);expect(bytes.readUInt32BE(20)).toBe(4500);
});
