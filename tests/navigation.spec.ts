import {expect,test,type Page} from '@playwright/test';
const view=(page:Page)=>page.locator('#floor-plan').getAttribute('viewBox');
const assets=(page:Page)=>page.evaluate(()=>JSON.parse(localStorage.getItem('labspace.layout.v2')??'[]'));
const position=(page:Page)=>page.locator('canvas').evaluate(c=>c.dataset.cameraPosition!.split(',').map(Number));

test('2D 휠은 커서 지점을 유지해 확대하고 이동 모드로 도면만 끈다',async({page})=>{
  await page.goto('/');await page.getByRole('button',{name:'2D 도면',exact:true}).click();
  const svg=page.locator('#floor-plan'),initial=await view(page),box=(await svg.boundingBox())!;
  const x=Math.round(box.x+box.width*.62),y=Math.round(box.y+box.height*.42);
  const world=()=>svg.evaluate((node,p)=>{const s=node as SVGSVGElement;const v=s.createSVGPoint();v.x=p.x;v.y=p.y;const q=v.matrixTransform(s.getScreenCTM()!.inverse());return{x:q.x,y:q.y};},{x,y});
  const anchor=await world();await page.mouse.move(x,y);await page.mouse.wheel(0,-240);
  await expect.poll(async()=>Number((await view(page))!.split(' ')[2])).toBeLessThan(1230);
  const after=await world();expect(after.x).toBeCloseTo(anchor.x,3);expect(after.y).toBeCloseTo(anchor.y,3);
  await page.getByRole('button',{name:'FT-IR 설치',exact:true}).click();
  await page.mouse.move(x,y);
  const before=(await view(page))!.split(' ').map(Number);
  await page.mouse.down();await page.mouse.move(x+90,y+45,{steps:8});await page.mouse.up();
  const panned=(await view(page))!.split(' ').map(Number);expect(panned[0]).toBeLessThan(before[0]);expect(panned[1]).toBeLessThan(before[1]);expect(panned.slice(2)).toEqual(before.slice(2));expect(await assets(page)).toHaveLength(0);
  await expect(page.getByRole('button',{name:'도면 화면 이동',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'도면 배율 초기화',exact:true}).click();await expect(svg).toHaveAttribute('viewBox',initial!);
  await page.getByRole('button',{name:'이 위치에 설치',exact:true}).click();expect(await assets(page)).toHaveLength(1);
  await page.mouse.move(x,y);await page.mouse.wheel(0,200);await expect.poll(async()=>Number((await view(page))!.split(' ')[2])).toBeGreaterThan(1230);
});

test('큰방 백색등을 선택하고 조명 색을 저장 및 JSON 복원한다',async({page})=>{
  await page.goto('/');await expect(page.locator('canvas')).toHaveAttribute('data-camera-position',/.+/);
  const yellow=await page.locator('canvas').screenshot();await page.getByRole('button',{name:'큰방 백색등 OFF',exact:true}).click();
  await expect(page.getByRole('button',{name:'큰방 황색등 OFF',exact:true})).toHaveAttribute('aria-pressed','false');await expect(page.getByRole('button',{name:'큰방 백색등 ON',exact:true})).toHaveAttribute('aria-pressed','true');expect(yellow.equals(await page.locator('canvas').screenshot())).toBe(false);
  await page.reload();await expect(page.getByRole('button',{name:'큰방 백색등 ON',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'큰방 백색등 ON',exact:true}).click();await expect(page.getByRole('button',{name:'작은방 백색등 ON',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.locator('input[type=file]').setInputFiles({name:'white.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({version:2,assets:[],lights:{big:true,small:false},bigLightColor:'white'}))});
  await expect(page.getByRole('button',{name:'큰방 백색등 ON',exact:true})).toHaveAttribute('aria-pressed','true');await expect(page.getByRole('button',{name:'작은방 백색등 OFF',exact:true})).toBeVisible();
});

test('내부 탐색에서 닫힌 연결문을 통과해 두 방을 왕복한다',async({page})=>{
  test.setTimeout(60000);await page.goto('/');await page.getByRole('button',{name:'내부 탐색',exact:true}).click();await expect(page.locator('canvas')).toHaveAttribute('data-camera-position',/^3\.3000,1\.6500,5\.8000$/);
  await page.keyboard.down('ArrowUp');await expect.poll(async()=>(await position(page))[2],{timeout:12000,intervals:[50]}).toBeLessThan(4.7);await page.keyboard.up('ArrowUp');
  const doorZ=(await position(page))[2];expect(doorZ).toBeGreaterThan(3.9);
  await page.keyboard.down('ArrowRight');await expect.poll(async()=>(await position(page))[0],{timeout:15000,intervals:[50]}).toBeGreaterThan(7.5);await page.keyboard.up('ArrowRight');
  await page.keyboard.down('ArrowLeft');await expect.poll(async()=>(await position(page))[0],{timeout:12000,intervals:[50]}).toBeLessThan(6.5);await page.keyboard.up('ArrowLeft');
  expect((await position(page))[2]).toBeCloseTo(doorZ,3);
});

test('연결벽의 각 방 면과 문 위 벽이 시선에 맞게 하나씩 보인다',async({page})=>{
  await page.goto('/');await page.getByRole('button',{name:'내부 탐색',exact:true}).click();await expect(page.locator('canvas')).toHaveAttribute('data-camera-position',/^3\.3000/);
  // Raycast the actual rendered scene, including face culling, rather than duplicating wall formulas.
  const hits=await page.evaluate(async()=>{
    const { _roots }=await import('/node_modules/.vite/deps/@react-three_fiber.js');
    const THREE=await import('/node_modules/.vite/deps/three.js');
    const scene=_roots.get(document.querySelector('canvas')).store.getState().scene;scene.updateMatrixWorld(true);
    const ray=new THREE.Raycaster();ray.camera=_roots.get(document.querySelector('canvas')).store.getState().camera;ray.layers.enableAll();
    return [[6,1.4,3.2,1],[8,1.4,3.2,-1],[6,2.6,4.57,1],[8,2.6,4.57,-1],[6,1.4,4.8,1]].map(([x,y,z,dx])=>{ray.set(new THREE.Vector3(x,y,z),new THREE.Vector3(dx,0,0));const hit=ray.intersectObjects(scene.children,true).find(h=>h.object.isMesh);return{name:hit?.object.name,x:hit?.point.x};});
  });
  expect(hits[0].name).toMatch(/partition-\d+-big/);expect(hits[1].name).toMatch(/partition-\d+-small/);expect(hits[0].x).toBeCloseTo(6.925,3);expect(hits[1].x).toBeCloseTo(6.995,3);
  expect(hits[2].name).toBe('connecting-lintel-big');expect(hits[3].name).toBe('connecting-lintel-small');expect(hits[4].name).toBe('connecting-door-big');
});

test('실물 모델에는 항상 반투명 박스가 있고 실물을 끄면 불투명 블록이다',async({page})=>{
  await page.goto('/');await page.getByRole('button',{name:'FT-IR 설치',exact:true}).click();await page.getByRole('button',{name:'이 위치에 설치',exact:true}).click();await page.getByRole('button',{name:'선택 해제',exact:true}).click();
  const inspect=()=>page.evaluate(async()=>{const {_roots}=await import('/node_modules/.vite/deps/@react-three_fiber.js');const scene=_roots.get(document.querySelector('canvas')).store.getState().scene;let labels=0;const envelopes:{size:number[];opacity:number[];transparent:boolean[]}[]=[];scene.traverse(o=>{if(o.name.startsWith('asset-'))o.traverse(n=>{if(n.isSprite)labels++;});if(o.name.startsWith('block-envelope-'))envelopes.push({size:[o.geometry.parameters.width,o.geometry.parameters.height,o.geometry.parameters.depth],opacity:o.material.map(m=>m.opacity),transparent:o.material.map(m=>m.transparent)});});return{labels,envelopes};});
  await expect.poll(async()=>(await inspect()).labels).toBe(0);const initial=(await inspect()).envelopes;expect(initial).toHaveLength(1);expect(initial[0].opacity.every(n=>n>0&&n<.5)).toBe(true);expect(initial[0].transparent.every(Boolean)).toBe(true);
  await page.getByLabel('전체 실물 모양',{exact:true}).uncheck();await expect.poll(async()=>(await inspect()).envelopes.length).toBe(1);const block=(await inspect()).envelopes[0];block.size.forEach((n,i)=>expect(n).toBeCloseTo([1,.8,.646][i],6));expect(block.opacity.every(n=>n===1)).toBe(true);expect(block.transparent.every(v=>!v)).toBe(true);
  await page.getByLabel('전체 실물 모양',{exact:true}).check();await page.getByRole('button',{name:/설치 목록/}).click();await page.getByRole('button',{name:'FT-IR 수정',exact:true}).click();await page.getByRole('button',{name:'이동',exact:true}).click();
  const moving=(await inspect()).envelopes[0];expect(moving.size).toEqual(block.size);expect(moving.opacity.every(n=>n>0&&n<.5)).toBe(true);
});
