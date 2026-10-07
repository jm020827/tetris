import {expect,test,type Page} from '@playwright/test';
const pose=(page:Page)=>page.locator('canvas').evaluate(c=>({position:c.dataset.cameraPosition,rotation:c.dataset.cameraRotation}));
const click=(page:Page,name:string)=>page.getByRole('button',{name,exact:true}).click();
const plan=(page:Page)=>page.locator('#floor-plan').getAttribute('viewBox');
async function drag(page:Page,button:'left'|'right'|'middle'='left'){
  const c=(await page.locator('canvas').boundingBox())!;const x=c.x+c.width*.6,y=c.y+c.height*.3;
  await page.mouse.move(x,y);await page.mouse.down({button});await page.mouse.move(x+60,y+25,{steps:8});await page.mouse.up({button});
}
async function walk(page:Page,key='ArrowUp'){
  const before=await pose(page);await page.keyboard.down(key);await expect.poll(()=>pose(page)).not.toEqual(before);await page.keyboard.up(key);
}

test('관전·이동·내부 탐색과 2D를 오가도 모드별 시점과 확대 위치를 복원한다',async({page})=>{
  test.setTimeout(60000);await page.goto('/');await expect(page.locator('canvas')).toHaveAttribute('data-camera-position',/.+/);
  await drag(page);await drag(page,'right');const overview=await pose(page);
  await click(page,'내부 탐색');await walk(page);await drag(page,'right');const walkthrough=await pose(page);
  await click(page,'2D 도면');await click(page,'도면 확대');const planView=await plan(page);
  await click(page,'이동 모드');expect(await plan(page)).toBe(planView);await click(page,'도면 확대');const planMove=await plan(page);
  await click(page,'3D 공간');await expect.poll(()=>pose(page)).toEqual(walkthrough);await walk(page,'ArrowRight');await drag(page,'right');const walkMove=await pose(page);
  await click(page,'전체 보기');await expect.poll(()=>pose(page)).toEqual(overview);await drag(page);const overviewMove=await pose(page);
  await click(page,'관전 모드');await expect.poll(()=>pose(page)).toEqual(overview);
  await click(page,'내부 탐색');await expect.poll(()=>pose(page)).toEqual(walkthrough);
  await click(page,'이동 모드');await expect.poll(()=>pose(page)).toEqual(walkMove);
  await click(page,'2D 도면');expect(await plan(page)).toBe(planMove);await click(page,'관전 모드');expect(await plan(page)).toBe(planView);
  await click(page,'3D 공간');await expect.poll(()=>pose(page)).toEqual(walkthrough);await click(page,'전체 보기');await expect.poll(()=>pose(page)).toEqual(overview);
  await click(page,'시점 초기화');await expect.poll(()=>pose(page)).not.toEqual(overview);await click(page,'내부 탐색');await expect.poll(()=>pose(page)).toEqual(walkthrough);
  await click(page,'전체 보기');await click(page,'이동 모드');await expect.poll(()=>pose(page)).toEqual(overviewMove);
});

test('방을 바꾸거나 현재 도면을 초기화해도 다른 방의 시점과 도면 위치는 유지한다',async({page})=>{
  await page.goto('/');await expect(page.locator('canvas')).toHaveAttribute('data-camera-position',/.+/);
  await click(page,'큰방');await drag(page);const big=await pose(page);await click(page,'작은방');await drag(page,'right');const small=await pose(page);
  await click(page,'큰방');await expect.poll(()=>pose(page)).toEqual(big);await click(page,'2D 도면');await click(page,'도면 확대');const bigPlan=await plan(page);
  await click(page,'작은방');await click(page,'도면 축소');const smallPlan=await plan(page);await click(page,'3D 공간');await expect.poll(()=>pose(page)).toEqual(small);
  await click(page,'2D 도면');expect(await plan(page)).toBe(smallPlan);await click(page,'도면 배율 초기화');expect(await plan(page)).not.toBe(smallPlan);await click(page,'큰방');expect(await plan(page)).toBe(bigPlan);
});

test('내부 탐색에서는 좌클릭·휠클릭·Shift 드래그 이동을 막고 우클릭 시야와 키보드는 유지한다',async({page})=>{
  await page.goto('/');await click(page,'내부 탐색');await expect(page.locator('canvas')).toHaveAttribute('data-camera-position',/.+/);
  for(const mode of ['관전 모드','이동 모드']){
    await click(page,mode);const before=await pose(page);
    await drag(page);await drag(page,'middle');await page.keyboard.down('Shift');await drag(page);await drag(page,'middle');await page.keyboard.up('Shift');await page.mouse.wheel(0,200);expect(await pose(page)).toEqual(before);
    await drag(page,'right');const looked=await pose(page);expect(looked.position).toBe(before.position);expect(looked.rotation).not.toBe(before.rotation);await walk(page,'w');
  }
});

const sample={id:'label-test',name:'장비 이름 PR asher',width:150,depth:30,height:180,modelKey:'asher',showModel:true,color:'#548fcd',x:330,z:400,elevation:0,rotation:0,gridSize:20};
async function pointAtAsset(page:Page,far:boolean){
  const point=await page.evaluate(async far=>{
    const {_roots}=await import('/node_modules/.vite/deps/@react-three_fiber.js');const T=await import('/node_modules/.vite/deps/three.js');const canvas=document.querySelector('canvas'),{camera}=_roots.get(canvas).store.getState();camera.position.set(3.3,far?32:5,far?30:8);camera.lookAt(3.3,.9,4);camera.updateMatrixWorld(true);const p=new T.Vector3(3.3,.9,4).project(camera),r=canvas.getBoundingClientRect();return{x:r.x+(p.x+1)/2*r.width,y:r.y+(1-p.y)/2*r.height};
  },far);await page.mouse.move(point.x,point.y);
}
async function labelSize(page:Page){return page.evaluate(async()=>{
  const {_roots}=await import('/node_modules/.vite/deps/@react-three_fiber.js');const T=await import('/node_modules/.vite/deps/three.js');const canvas=document.querySelector('canvas'),{scene,camera}=_roots.get(canvas).store.getState();const label=scene.getObjectByName('asset-label-test')?.getObjectByName('equipment-label');if(!label)return null;
  const p=label.getWorldPosition(new T.Vector3()).applyMatrix4(camera.matrixWorldInverse),scale=label.getWorldScale(new T.Vector3()),px=camera.projectionMatrix.elements[5]*canvas.clientHeight/(-p.z*2);return{width:scale.x*px,height:scale.y*px,aspect:label.material.map.image.width/label.material.map.image.height};
});}

test('호버 이름표는 가까이와 멀리에서 같은 화면 크기이며 실물·블록 모두 읽을 수 있다',async({page})=>{
  await page.addInitScript(a=>localStorage.setItem('labspace.layout.v2',JSON.stringify([a])),sample);await page.goto('/');await expect(page.locator('canvas')).toHaveAttribute('data-camera-position',/.+/);
  for(const detailed of [true,false]){
    if(!detailed)await page.getByLabel('전체 실물 모양',{exact:true}).uncheck();
    await pointAtAsset(page,false);await expect.poll(()=>labelSize(page)).not.toBeNull();await expect.poll(async()=>(await labelSize(page))!.height).toBeCloseTo(31,1);const close=(await labelSize(page))!;
    await page.mouse.move(10,10);await expect.poll(()=>labelSize(page)).toBeNull();await pointAtAsset(page,true);await expect.poll(()=>labelSize(page)).not.toBeNull();
    await expect.poll(async()=>(await labelSize(page))!.width).toBeCloseTo(close.width,1);const far=(await labelSize(page))!;expect(far.height).toBeCloseTo(close.height,1);expect(far.width/far.height).toBeCloseTo(far.aspect,4);
  }
});

test('블록의 각 면에 글꼴 비율을 유지하고 실물에는 선택하지 않아도 반투명 박스를 씌운다',async({page})=>{
  await page.addInitScript(a=>localStorage.setItem('labspace.layout.v2',JSON.stringify([a])),sample);await page.goto('/');await expect(page.locator('canvas')).toHaveAttribute('data-camera-position',/.+/);
  const materials=()=>page.evaluate(async()=>{const {_roots}=await import('/node_modules/.vite/deps/@react-three_fiber.js');const {scene}=_roots.get(document.querySelector('canvas')).store.getState();const box=scene.getObjectByName('block-envelope-label-test');return box.material.map(m=>({opacity:m.opacity,transparent:m.transparent,depthWrite:m.depthWrite,map:m.map?{width:m.map.image.width,height:m.map.image.height,...m.map.userData}:null}));});
  expect((await materials()).every(m=>m.transparent&&m.opacity>0&&m.opacity<.3&&!m.depthWrite)).toBe(true);
  await page.getByLabel('전체 실물 모양',{exact:true}).uncheck();await expect.poll(async()=>(await materials()).every(m=>m.map)).toBe(true);
  const faces=await materials();for(const m of faces){expect(m.opacity).toBe(1);expect(m.transparent).toBe(false);expect(m.depthWrite).toBe(true);expect((m.map.width/m.map.faceWidth)/(m.map.height/m.map.faceHeight)).toBeCloseTo(1,2);expect(m.map.lines.join('')).toBe(sample.name);}
  // Integer canvas dimensions allow subpixel rounding; density must match on
  // both axes (checked above), including the wide top and narrow side faces.
  expect(faces[0].map.width/faces[0].map.height).toBeCloseTo(30/180,2);expect(faces[2].map.width/faces[2].map.height).toBeCloseTo(150/30,1);expect(faces[4].map.width/faces[4].map.height).toBeCloseTo(150/180,2);
  await click(page,'2D 도면');await click(page,'3D 공간');await expect(page.locator('canvas')).toHaveAttribute('data-camera-position',/.+/);await page.getByLabel('전체 실물 모양',{exact:true}).check();await expect.poll(async()=>(await materials()).every(m=>m.transparent&&m.opacity<.3)).toBe(true);
});

test('부스 옆 바깥 출입문은 벽으로 막고 작은방 방향 부스 문만 남긴다',async({page})=>{
  await page.goto('/');await expect(page.locator('canvas')).toHaveAttribute('data-camera-position',/.+/);
  const result=await page.evaluate(async()=>{const {_roots}=await import('/node_modules/.vite/deps/@react-three_fiber.js');const T=await import('/node_modules/.vite/deps/three.js');const {scene,camera}=_roots.get(document.querySelector('canvas')).store.getState();scene.updateMatrixWorld(true);const ray=new T.Raycaster(new T.Vector3(8.5,1.4,8.3),new T.Vector3(-1,0,0));ray.camera=camera;ray.layers.enableAll();const hit=ray.intersectObjects(scene.children,true).find(h=>h.object.isMesh);const box=new T.Box3().setFromObject(hit.object);return{wallX:hit.point.x,wallTop:box.max.y,oldDoor:!!scene.getObjectByName('changing-entry-lintel'),smallDoor:!!scene.getObjectByName('air-shower-door')};});
  expect(result).toMatchObject({oldDoor:false,smallDoor:true});expect(result.wallX).toBeCloseTo(8.035,3);expect(result.wallTop).toBeCloseTo(2.7);
  await click(page,'2D 도면');await expect(page.locator('[data-door="changing-entry"]')).toHaveCount(0);await expect(page.locator('[data-air-shower-door="small"]')).toBeVisible();await expect(page.locator('[data-door="small-entry"]')).toBeVisible();
});

test('에어샤워 바깥쪽 벽은 양옆 벽과 겹치지 않고 천장까지 이어진다',async({page})=>{
  await page.goto('/');await expect(page.locator('canvas')).toHaveAttribute('data-camera-position',/.+/);
  const result=await page.evaluate(async()=>{
    const {_roots}=await import('/node_modules/.vite/deps/@react-three_fiber.js');
    const T=await import('/node_modules/.vite/deps/three.js');
    const {scene,camera}=_roots.get(document.querySelector('canvas')).store.getState();scene.updateMatrixWorld(true);
    const wall=scene.getObjectByName('air-shower-exterior-wall'),box=new T.Box3().setFromObject(wall);
    const hits=[];const ray=new T.Raycaster();ray.camera=camera;ray.layers.enableAll();
    for(const x of [7,7.2,7.4,7.6,7.8])for(const y of [.2,1.4,2.5,2.69]){
      ray.set(new T.Vector3(x,y,8),new T.Vector3(0,0,-1));
      const hit=ray.intersectObjects(scene.children,true).find(h=>h.object.isMesh);
      hits.push({z:hit?.point.z,top:hit?new T.Box3().setFromObject(hit.object).max.y:null});
    }
    let leftEnd=null;
    scene.traverse(o=>{if(o.isMesh&&o!==wall){const b=new T.Box3().setFromObject(o);if(Math.abs(b.min.x-6.925)<.001&&Math.abs(b.max.x-6.995)<.001&&Math.abs(b.max.z-7.775)<.001)leftEnd=b.max.x;}});
    return{hits,start:box.min.x,leftEnd,bottom:box.min.y,top:box.max.y};
  });
  expect(result.start).toBeCloseTo(6.995,4);expect(result.leftEnd).toBeCloseTo(result.start,4);
  expect(result.bottom).toBeCloseTo(0,4);expect(result.top).toBeCloseTo(2.7,4);
  for(const hit of result.hits){expect(hit.z).toBeCloseTo(7.685,4);expect(hit.top).toBeCloseTo(2.7,4);}
  await click(page,'2D 도면');
  await expect(page.locator('[data-wall="air-shower-exterior-wall"]')).toHaveAttribute('d','M699.5 765L800 765');
  await expect(page.locator('[data-air-shower-door="small"]')).toBeVisible();
});
