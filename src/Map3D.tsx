import { Component, Suspense, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { bounds, pointInRoom, ROOM_HEIGHT, type Asset } from './model';
import type { MapProps } from './Map2D';

type Props = MapProps & { walking: boolean; walls: boolean; cameraReset: number; walkDirection: string | null; navigationEnabled: boolean };

function Block({ asset, selected, preview, invalid, labels, onSelect, onEdit, placing }: {
  asset: Asset; selected: boolean; preview?: boolean; invalid?: boolean; labels: boolean;
  onSelect: (id: string) => void; onEdit: (id: string) => void; placing: boolean;
}) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = invalid ? '#d57878' : asset.color;
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = 'rgba(255,255,255,.13)';
    ctx.fillRect(12, 12, 488, 232);
    if (labels) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 34px sans-serif';
      const lines: string[] = [];
      let line = '';
      for (const char of asset.name) {
        if (ctx.measureText(line + char).width > 445) { lines.push(line); line = char; }
        else line += char;
      }
      if (line) lines.push(line);
      lines.slice(0,3).forEach((text, i) => ctx.fillText(text, 256, 100 + i * 40 - (Math.min(lines.length,3)-1)*20));
      ctx.font = '24px sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,.78)';
      ctx.fillText(`${asset.width} × ${asset.depth} × ${asset.height} cm`, 256, 200);
    }
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    return map;
  }, [asset.name, asset.color, asset.width, asset.depth, asset.height, labels, invalid]);
  useEffect(() => () => texture.dispose(), [texture]);
  const edges = useMemo(() => {
    const box = new THREE.BoxGeometry(asset.width/100+.002,asset.height/100+.002,asset.depth/100+.002);
    const geometry = new THREE.EdgesGeometry(box);
    box.dispose();
    return geometry;
  },[asset.width,asset.height,asset.depth]);
  useEffect(() => () => edges.dispose(),[edges]);
  const opacity = preview ? .55 : 1;
  const color = invalid ? '#d57878' : asset.color;
  return <group position={[asset.x/100, (asset.elevation + asset.height/2)/100, asset.z/100]} rotation={[0,-asset.rotation*Math.PI/180,0]}>
    <mesh castShadow={!preview} receiveShadow
      onClick={e => { if(e.button!==0||e.delta>5)return; e.stopPropagation(); if (!placing) onSelect(asset.id); }}
      onDoubleClick={e => { if(e.button!==0||placing||preview)return; e.stopPropagation(); onEdit(asset.id); }}>
      <boxGeometry args={[asset.width/100, asset.height/100, asset.depth/100]} />
      {[0,1,2,3,4,5].map(i => <meshStandardMaterial key={i} attach={`material-${i}`} color={i === 2 || i === 4 ? '#ffffff' : color} map={i === 2 || i === 4 ? texture : null} roughness={.65} transparent={!!preview} opacity={opacity} />)}
    </mesh>
    <lineSegments geometry={edges}>
      <lineBasicMaterial color={selected ? '#154d41' : color} transparent opacity={preview ? .8 : .5} />
    </lineSegments>
    {selected && <mesh rotation={[-Math.PI/2,0,0]} position={[0,-asset.height/200 + .003,0]}>
      <planeGeometry args={[asset.width/100+.12,asset.depth/100+.12]} />
      <meshBasicMaterial color="#31b798" transparent opacity={.25} side={THREE.DoubleSide} depthWrite={false} />
    </mesh>}
  </group>;
}

function FloorLabel({x,z,title,caption='',width=1.5,color='#9cb2bf'}:{x:number;z:number;title:string;caption?:string;width?:number;color?:string}) {
  const texture=useMemo(()=>{
    const canvas=document.createElement('canvas');canvas.width=512;canvas.height=128;
    const ctx=canvas.getContext('2d')!;ctx.fillStyle=color;ctx.textAlign='center';ctx.font='600 36px sans-serif';ctx.fillText(title,256,caption?53:77);
    if(caption){ctx.font='22px sans-serif';ctx.fillText(caption,256,93);}
    const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;return map;
  },[title,caption,color]);
  useEffect(()=>()=>texture.dispose(),[texture]);
  return <mesh position={[x,.008,z]} rotation={[-Math.PI/2,0,0]}><planeGeometry args={[width,width/4]}/><meshBasicMaterial map={texture} transparent depthWrite={false}/></mesh>;
}

function Wall({ x, z, width, depth, height, muted = false }: { x: number; z: number; width: number; depth: number; height: number; muted?: boolean }) {
  return <mesh position={[x/100,height/200,z/100]} castShadow receiveShadow>
    <boxGeometry args={[width/100,height/100,depth/100]} />
    <meshStandardMaterial color={muted ? '#d5e0e6' : '#e8eef1'} roughness={.8} />
  </mesh>;
}

function Laboratory({ props }: { props: Props }) {
  const { assets, selectedId, ghost, error, onSelect, onEdit, onHover, onPlace, labels, grid, walking, walls } = props;
  const floorShape = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(0,0);shape.lineTo(4.74,0);shape.lineTo(4.74,-2.9);shape.lineTo(3.24,-2.9);shape.lineTo(3.24,-3.6);shape.lineTo(0,-3.6);shape.closePath();
    return shape;
  },[]);
  const gridLines = useMemo(() => {
    const points: number[] = [];
    for(let x=0;x<=470;x+=10) { points.push(x/100,.003,0,x/100,.003,x>324?2.9:3.6); }
    for(let z=0;z<=360;z+=10) { points.push(0,.003,z/100,z>290?3.24:4.74,.003,z/100); }
    for(let x=510;x<=640;x+=10) points.push(x/100,.003,.54,x/100,.003,2.86);
    for(let z=54;z<=286;z+=10) points.push(5.1,.003,z/100,6.4,.003,z/100);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
    return geometry;
  },[]);
  useEffect(() => () => gridLines.dispose(),[gridLines]);
  const move = (e: ThreeEvent<PointerEvent>) => { if(ghost&&!(e.buttons&2)) { e.stopPropagation(); onHover(e.point.x*100,e.point.z*100); } };
  const click = (e: ThreeEvent<MouseEvent>) => { if(e.button!==0||e.delta>5)return; e.stopPropagation(); if(ghost) onPlace(e.point.x*100,e.point.z*100); else onSelect(null); };
  const height = walls || walking ? ROOM_HEIGHT : 12;
  const frontHeight = walking ? ROOM_HEIGHT : 12;
  return <>
    <color attach="background" args={['#f0f4f7']} />
    <ambientLight intensity={.5} />
    <hemisphereLight args={['#ffffff','#b9c6d1',.9]} />
    <directionalLight position={[-3,9,5]} intensity={2} castShadow shadow-mapSize={[2048,2048]} shadow-camera-left={-7} shadow-camera-right={7} shadow-camera-top={7} shadow-camera-bottom={-7} shadow-normalBias={.025} />
    <mesh rotation={[-Math.PI/2,0,0]} position={[3,-.065,1.8]} receiveShadow>
      <planeGeometry args={[200,200]} /><meshStandardMaterial color="#edf2f5" roughness={1} />
    </mesh>
    <mesh rotation={[-Math.PI/2,0,0]} receiveShadow onPointerMove={move} onClick={click}>
      <shapeGeometry args={[floorShape]} /><meshStandardMaterial color="#fafcfd" roughness={.9} side={THREE.DoubleSide} />
    </mesh>
    <mesh position={[5.75,0,1.7]} rotation={[-Math.PI/2,0,0]} receiveShadow onPointerMove={move} onClick={click}>
      <planeGeometry args={[1.3,2.32]} /><meshStandardMaterial color="#fafcfd" roughness={.9} />
    </mesh>
    <mesh position={[3.99,-.015,3.25]} receiveShadow><boxGeometry args={[1.5,.05,.7]}/><meshStandardMaterial color="#cde5df"/></mesh>
    {labels && <FloorLabel x={3.99} z={3.25} title="에어샤워" width={1} color="#709f91"/>}
    {grid && <lineSegments geometry={gridLines}><lineBasicMaterial color="#c3d3de" transparent opacity={.45}/></lineSegments>}
    <Wall x={237} z={0} width={482} depth={8} height={height} />
    <Wall x={474} z={145} width={8} depth={298} height={frontHeight} />
    <Wall x={0} z={128} width={8} depth={256} height={height}/>
    <Wall x={0} z={350} width={8} depth={20} height={height}/>
    <Wall x={162} z={360} width={332} depth={8} height={frontHeight}/>
    <Wall x={324} z={325} width={8} depth={70} height={frontHeight}/>
    <Wall x={575} z={54} width={138} depth={8} height={height}/>
    <Wall x={510} z={170} width={8} depth={232} height={frontHeight}/>
    <Wall x={640} z={170} width={8} depth={240} height={frontHeight}/>
    <Wall x={521.5} z={286} width={23} depth={8} height={frontHeight}/>
    <Wall x={628.5} z={286} width={23} depth={8} height={frontHeight}/>
    {!walking && labels && <>
      <FloorLabel x={2.37} z={1.55} title="MAIN LAB" caption="474 × 약 360 cm"/>
      <FloorLabel x={5.75} z={1.6} title="보관실" caption="130 × 232 cm" width={1}/>
    </>}
    {assets.filter(a=>a.id!==ghost?.id).map(asset=><Block key={asset.id} asset={asset} selected={selectedId===asset.id} labels={labels} onSelect={id=>onSelect(id)} onEdit={onEdit} placing={!!ghost}/>) }
    {ghost && <group onClick={e=>{if(e.button!==0||e.delta>5)return;e.stopPropagation();onPlace(ghost.x,ghost.z);}}><Block asset={ghost} selected={false} preview invalid={!!error} labels={labels} onSelect={()=>{}} onEdit={()=>{}} placing={false}/></group>}
  </>;
}

function CameraController({ props }: { props: Props }) {
  const { camera, gl } = useThree();
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const keys = useRef(new Set<string>());
  const rightHeld = useRef(false);
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  const lookDistance = useRef(5);
  const [looking, setLooking] = useState(false);
  const { walking, cameraReset, assets, walkDirection, navigationEnabled } = props;
  const current = useRef({ assets, walkDirection });
  current.current = { assets, walkDirection };
  const vectors = useMemo(() => ({ forward: new THREE.Vector3(), side: new THREE.Vector3(), delta: new THREE.Vector3() }), []);
  const isEditing = (target: EventTarget | null) => target instanceof Element && !!target.closest('input,textarea,select,[contenteditable="true"],[role="dialog"]');

  useEffect(() => {
    if (walking) {
      const candidates: [number, number][] = [[235, 255]];
      for (let z = 330; z >= 30; z -= 30) for (let x = 30; x < 450; x += 30) candidates.push([x, z]);
      const free = candidates.find(([x, z]) => pointInRoom(x, z, 15) && !current.current.assets.some(a => {
        if (a.elevation > 180 || a.elevation + a.height < 15) return false;
        const b = bounds(a);
        return x > b.left - 15 && x < b.right + 15 && z > b.top - 15 && z < b.bottom + 15;
      })) ?? [235, 255];
      camera.position.set(free[0] / 100, 1.65, free[1] / 100);
      camera.rotation.set(0, 0, 0, 'YXZ');
    } else {
      camera.position.set(8.8, 8.2, 10.5);
      controls.current?.target.set(3.05, .1, 1.8);
      controls.current?.update();
    }
  }, [walking, cameraReset, camera]);

  useEffect(() => {
    if (!navigationEnabled) return;
    const canvas = gl.domElement;
    const clear = () => {
      keys.current.clear();
      rightHeld.current = false;
      lastPointer.current = null;
      setLooking(false);
      if (controls.current) controls.current.enabled = true;
    };
    const down = (e: KeyboardEvent) => {
      if (isEditing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      const arrow = ['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key);
      const letter = ['w', 'a', 's', 'd'].includes(key);
      if (arrow || (letter && (walking || rightHeld.current))) {
        e.preventDefault();
        keys.current.add(key);
      }
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase());
    const pointerDown = (e: PointerEvent) => {
      canvas.focus({ preventScroll: true });
      if (e.button !== 2 && !(walking && e.button === 0)) return;
      rightHeld.current = e.button === 2;
      lastPointer.current = { x: e.clientX, y: e.clientY };
      camera.rotation.reorder('YXZ');
      lookDistance.current = Math.max(.5, controls.current?.target.distanceTo(camera.position) ?? 5);
      if (controls.current) controls.current.enabled = false;
      setLooking(true);
    };
    const pointerUp = (e: PointerEvent) => {
      if (e.button !== 2 && !(walking && e.button === 0)) return;
      rightHeld.current = false;
      lastPointer.current = null;
      setLooking(false);
      if (!walking) for (const key of ['w', 'a', 's', 'd']) keys.current.delete(key);
      if (controls.current) {
        controls.current.enabled = true;
        controls.current.update();
      }
    };
    const look = (e: PointerEvent) => {
      if (!lastPointer.current || !(e.buttons & 2 || (walking && e.buttons & 1))) return;
      const dx = e.clientX - lastPointer.current.x;
      const dy = e.clientY - lastPointer.current.y;
      lastPointer.current = { x: e.clientX, y: e.clientY };
      camera.rotation.y -= dx * .004;
      camera.rotation.x = THREE.MathUtils.clamp(camera.rotation.x - dy * .004, -1.5, 1.5);
      if (controls.current) {
        camera.getWorldDirection(vectors.forward);
        controls.current.target.copy(camera.position).addScaledVector(vectors.forward, lookDistance.current);
      }
    };
    const contextMenu = (e: MouseEvent) => e.preventDefault();
    const visibility = () => { if (document.hidden) clear(); };
    const focus = (e: FocusEvent) => { if (isEditing(e.target)) clear(); };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clear);
    window.addEventListener('pointerup', pointerUp);
    window.addEventListener('pointercancel', clear);
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('focusin', focus);
    canvas.addEventListener('pointerdown', pointerDown);
    canvas.addEventListener('pointermove', look);
    canvas.addEventListener('contextmenu', contextMenu);
    return () => {
      clear();
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clear);
      window.removeEventListener('pointerup', pointerUp);
      window.removeEventListener('pointercancel', clear);
      document.removeEventListener('visibilitychange', visibility);
      document.removeEventListener('focusin', focus);
      canvas.removeEventListener('pointerdown', pointerDown);
      canvas.removeEventListener('pointermove', look);
      canvas.removeEventListener('contextmenu', contextMenu);
    };
  }, [walking, navigationEnabled, camera, gl, vectors]);

  useFrame((state, delta) => {
    if (!navigationEnabled || isEditing(document.activeElement)) return;
    const k = keys.current;
    const direction = current.current.walkDirection;
    const letters = walking || rightHeld.current;
    const forward = Number((letters && k.has('w')) || k.has('arrowup') || direction === 'forward') - Number((letters && k.has('s')) || k.has('arrowdown') || direction === 'back');
    const side = Number((letters && k.has('d')) || k.has('arrowright') || direction === 'right') - Number((letters && k.has('a')) || k.has('arrowleft') || direction === 'left');
    if (!forward && !side) return;
    const step = Math.min(delta, .05) * (walking ? 1.15 : 3) / Math.max(1, Math.hypot(forward, side));
    camera.getWorldDirection(vectors.forward);
    vectors.forward.y = 0;
    vectors.forward.normalize();
    vectors.side.crossVectors(vectors.forward, camera.up).normalize();
    vectors.delta.copy(vectors.forward).multiplyScalar(forward * step).addScaledVector(vectors.side, side * step);
    if (walking) {
      const canMove = (x: number, z: number) => {
        if (!pointInRoom(x * 100, z * 100, 15)) return false;
        return !current.current.assets.some(a => {
          if (a.elevation > 180 || a.elevation + a.height < 15) return false;
          const b = bounds(a);
          const inside = (px: number, pz: number) => px * 100 > b.left - 15 && px * 100 < b.right + 15 && pz * 100 > b.top - 15 && pz * 100 < b.bottom + 15;
          return inside(x, z) && !inside(camera.position.x, camera.position.z);
        });
      };
      if (canMove(camera.position.x + vectors.delta.x, camera.position.z)) camera.position.x += vectors.delta.x;
      if (canMove(camera.position.x, camera.position.z + vectors.delta.z)) camera.position.z += vectors.delta.z;
    } else {
      camera.position.add(vectors.delta);
      controls.current?.target.add(vectors.delta);
      controls.current?.update();
    }
    if (props.ghost) state.events.update?.();
  });

  useEffect(() => {
    gl.domElement.style.cursor = looking ? 'grabbing' : props.ghost ? 'crosshair' : 'grab';
  }, [looking, gl, props.ghost]);
  return walking ? null : <OrbitControls ref={controls} makeDefault target={[3.05, .1, 1.8]} minDistance={.4} maxDistance={30} maxPolarAngle={Math.PI - .04} enableDamping={false} mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: undefined }} />;
}

class SceneBoundary extends Component<{ children: ReactNode }, { error: boolean }> {
  state = {error:false};
  static getDerivedStateFromError(){return {error:true};}
  render(){return this.state.error?<div className="canvas-fallback">3D 화면을 열 수 없습니다. 2D 도면에서 계속 배치할 수 있습니다.</div>:this.props.children;}
}

export default function Map3D(props: Props) {
  return <SceneBoundary><Suspense fallback={<div className="canvas-fallback">실험실 공간을 준비하고 있습니다…</div>}>
    <Canvas shadows dpr={[1,2]} camera={{position:[8.8,8.2,10.5],fov:42,near:.05,far:200}} gl={{antialias:true}} onPointerMissed={e=>{if(e.button===0&&!props.ghost)props.onSelect(null);}} onCreated={({gl})=>{gl.domElement.tabIndex=0;gl.domElement.setAttribute('aria-label','3D 실험실 맵');}}>
      <Laboratory props={props}/><CameraController props={props}/>
    </Canvas>
  </Suspense></SceneBoundary>;
}
