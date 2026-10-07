import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import EquipmentModel from './EquipmentModel';
import { bounds, occupiedSize, type Asset } from './model';
import { AIR_SHOWER, AIR_SHOWER_DOOR, DOORS, ROOM_HEIGHT, ROOMS, WALLS, WALL_THICKNESS, clearOfWalls, roomAt, type RoomId, type Point } from './floorPlan';
import type { MapProps } from './Map2D';
export type CameraPose={position:[number,number,number];rotation:[number,number,number]};
export type CameraViews=Partial<Record<`${'walk'|'overview'}:${'view'|'move'}:${RoomId|'all'}`,CameraPose>>;
export type CameraMemory=MutableRefObject<CameraViews>;
type Props=MapProps&{moveSpeed:number;walking:boolean;walls:boolean;cameraReset:number;walkDirection:string|null;navigationEnabled:boolean;cameraMemory:CameraMemory;lights:Record<RoomId,boolean>;bigLightColor:'yellow'|'white';showModels:boolean;showBounds:boolean};

// Render each room with its own lights into the same depth buffer. Three.js light
// layers alone do not isolate illumination per mesh; these passes do, even in cutaway mode.
function RoomRenderer(){const {gl,scene,camera}=useThree();useFrame(()=>{const bg=scene.background,auto=gl.autoClear;gl.autoClear=false;gl.clear();for(const layer of [0,1,2]){camera.layers.set(layer);scene.background=layer===0?bg:null;gl.render(scene,camera);}scene.background=bg;camera.layers.enableAll();gl.autoClear=auto;},1);return null;}
function Scope({layer,children}:{layer:number;children:ReactNode}){const ref=useRef<THREE.Group>(null);useLayoutEffect(()=>{ref.current?.traverse(o=>o.layers.set(layer));});return <group ref={ref}>{children}</group>;}
function Label({text,caption='',width=1.6,position,flat=false,compact=false}:{text:string;caption?:string;width?:number;position:[number,number,number];flat?:boolean;compact?:boolean}){
  const sprite=useRef<THREE.Sprite>(null);const {camera,size:viewport}=useThree();const world=useMemo(()=>new THREE.Vector3(),[]);
  const [fontReady,setFontReady]=useState(false);useEffect(()=>{let mounted=true;document.fonts.load('16px "Noto Sans KR"').then(()=>{if(mounted)setFontReady(true);});return()=>{mounted=false;};},[]);
  const texture=useMemo(()=>{
    const canvas=document.createElement('canvas'),c=canvas.getContext('2d')!;
    const font=compact?13:14,padding=10,lineHeight=font+6;c.font=`${font}px "Noto Sans KR"`;
    const screenWidth=flat?240:Math.min(240,Math.max(80,Math.ceil(c.measureText(text).width)+padding*2));
    const lines:string[]=[];let line='';for(const char of text){if(line&&c.measureText(line+char).width>screenWidth-padding*2){lines.push(line);line=char;}else line+=char;}if(line)lines.push(line);
    const screenHeight=flat?60:Math.max(1,lines.length)*lineHeight+12+(caption?18:0);
    canvas.width=screenWidth*3;canvas.height=screenHeight*3;c.scale(3,3);
    c.fillStyle='rgba(250,253,254,.94)';c.fillRect(0,0,screenWidth,screenHeight);c.fillStyle='#2c4654';c.textAlign='center';c.textBaseline='middle';c.font=`${font}px "Noto Sans KR"`;
    lines.forEach((l,i)=>c.fillText(l,screenWidth/2,6+lineHeight*(i+.5)));
    if(caption){c.font='11px "Noto Sans KR"';c.fillStyle='#69838e';c.fillText(caption,screenWidth/2,screenHeight-12);}
    const t=new THREE.CanvasTexture(canvas);t.colorSpace=THREE.SRGBColorSpace;t.userData={screenWidth,screenHeight};return t;
  },[text,caption,fontReady,compact,flat]);
  // Convert CSS pixels to world units at this label's camera-space depth. There
  // is no world-size cap: distant equipment keeps the same readable text size.
  useFrame(()=>{if(!sprite.current)return;sprite.current.getWorldPosition(world).applyMatrix4(camera.matrixWorldInverse);const units=2*Math.max(.001,-world.z)/(camera.projectionMatrix.elements[5]*viewport.height);sprite.current.scale.set(texture.userData.screenWidth*units,texture.userData.screenHeight*units,1);});
  useEffect(()=>()=>texture.dispose(),[texture]);
  return flat?<mesh name={`floor-label-${text}`} position={position} rotation={[-Math.PI/2,0,0]}><planeGeometry args={[width,width/4]}/><meshBasicMaterial map={texture} transparent depthWrite={false}/></mesh>:<sprite name="equipment-label" ref={sprite} position={position} renderOrder={1000} raycast={()=>{}}><spriteMaterial map={texture} transparent depthWrite={false} depthTest={false}/></sprite>;
}
function Edges({size,color}:{size:[number,number,number];color:string}){const geometry=useMemo(()=>{const box=new THREE.BoxGeometry(...size),edge=new THREE.EdgesGeometry(box);box.dispose();return edge;},[size[0],size[1],size[2]]);useEffect(()=>()=>geometry.dispose(),[geometry]);return <lineSegments geometry={geometry}><lineBasicMaterial color={color} transparent opacity={.85}/></lineSegments>;}
function BlockEnvelope({asset,size,color,selected,detailed,preview,labels}:{asset:Asset;size:[number,number,number];color:string;selected:boolean;detailed:boolean;preview:boolean;labels:boolean}){
  const [ready,setReady]=useState(false);
  useEffect(()=>{let mounted=true;document.fonts.load('16px "Noto Sans KR"').then(()=>{if(mounted)setReady(true);});return()=>{mounted=false;};},[]);
  const textures=useMemo(()=>{
    if(!labels)return [];
    // BoxGeometry maps side, top and front faces independently. Rasterize each
    // pair at its physical aspect ratio so glyphs never stretch to fit a face.
    return [[size[2],size[1]],[size[0],size[2]],[size[0],size[1]]].map(([w,h])=>{
      const density=Math.min(512,1024/Math.max(w,h)),canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(w*density));canvas.height=Math.max(1,Math.round(h*density));
      const c=canvas.getContext('2d')!;c.fillStyle=color;c.fillRect(0,0,canvas.width,canvas.height);
      const padding=Math.min(canvas.width,canvas.height)*.08,maxWidth=canvas.width-padding*2,maxHeight=canvas.height-padding*2;
      let font=Math.min(.12*density,maxHeight*.24,maxWidth*.25),lines:string[]=[];
      for(let attempt=0;attempt<60;attempt++){
        c.font=`${font}px "Noto Sans KR"`;lines=[];let line='';
        for(const char of asset.name){if(line&&c.measureText(line+char).width>maxWidth){lines.push(line);line=char;}else line+=char;}if(line)lines.push(line);
        if(lines.length*font*1.4<=maxHeight&&lines.every(l=>c.measureText(l).width<=maxWidth))break;font*=.9;
      }
      c.fillStyle='#fff';c.textAlign='center';c.textBaseline='middle';
      lines.forEach((line,i)=>c.fillText(line,canvas.width/2,canvas.height/2+(i-(lines.length-1)/2)*font*1.4));
      const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
      texture.userData={faceWidth:w,faceHeight:h,fontSize:font,lines};return texture;
    });
  },[asset.name,color,labels,ready,size[0],size[1],size[2]]);
  useEffect(()=>()=>textures.forEach(t=>t.dispose()),[textures]);
  return <group position={[0,size[1]/2,0]}><mesh name={`block-envelope-${asset.id}`}>
    <boxGeometry args={size}/>
    {Array.from({length:6},(_,i)=><meshStandardMaterial key={i} attach={`material-${i}`} color={labels?'#fff':color} map={labels?textures[Math.floor(i/2)]:null} transparent={detailed||preview} opacity={detailed?.16:preview?.38:1} depthWrite={!detailed&&!preview} polygonOffset={detailed} polygonOffsetFactor={-1} polygonOffsetUnits={-1} roughness={.65}/>)}</mesh>
    <Edges size={size} color={selected?'#167d69':color}/>
  </group>;
}

function Block({asset,props,preview=false}:{asset:Asset;props:Props;preview?:boolean}){
  const {onSelect,onEdit,ghost,labels,selectedId,showModels,error}=props;
  const [hovered,setHovered]=useState(false);
  const detailed=showModels&&asset.showModel!==false&&!!asset.modelKey;
  const selected=selectedId===asset.id;
  const c=preview&&error?'#d95c60':asset.color;
  const size:[number,number,number]=[asset.width/100,asset.height/100,asset.depth/100];
  const occupied=occupiedSize(asset);
  return <Scope layer={roomAt(asset.x,asset.z)?.layer??1}><group name={`asset-${asset.id}`} userData={{assetId:asset.id}} position={[asset.x/100,asset.elevation/100,asset.z/100]} onPointerOver={e=>{if(!ghost&&e.buttons===0){e.stopPropagation();setHovered(true);}}} onPointerOut={()=>setHovered(false)} onClick={e=>{if(e.button!==0||e.delta>5)return;e.stopPropagation();if(preview)props.onPlace(asset.x,asset.z);else if(!ghost)onSelect(asset.id);}} onDoubleClick={e=>{if(e.button===0&&!ghost&&e.delta<5){e.stopPropagation();onEdit(asset.id);}}}>
    <group rotation={[0,-asset.rotation*Math.PI/180,0]}>
      {detailed&&<group scale={size}><EquipmentModel kind={asset.modelKey!}/></group>}
      {(!detailed||props.showBounds)&&<BlockEnvelope asset={asset} size={size} color={c} selected={selected} detailed={detailed} preview={preview} labels={labels&&!detailed}/>}
    </group>
    {(preview||selected)&&<mesh rotation={[-Math.PI/2,0,0]} position={[0,.012,0]}><planeGeometry args={[occupied.width/100,occupied.depth/100]}/><meshBasicMaterial color={c} transparent opacity={.25} depthWrite={false} side={THREE.DoubleSide}/></mesh>}
    {labels&&!preview&&(selected||hovered)&&<Label text={asset.name} width={1.1} position={[0,size[1]+.16,0]} compact/>}
  </group></Scope>;
}
const DOOR_HEIGHT=220;
const isPartition=(w:{a:Point;b:Point})=>w.a[0]===696&&w.b[0]===696&&Math.min(w.a[1],w.b[1])>=290&&Math.max(w.a[1],w.b[1])<=615;
function Wall({a,b,height=ROOM_HEIGHT,bottom=0,color='#f1f0eb',thickness=WALL_THICKNESS,name,extendStart=true,extendEnd=true}:{a:Point;b:Point;height?:number;bottom?:number;color?:string;thickness?:number;name?:string;extendStart?:boolean;extendEnd?:boolean}){
  const dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz);
  const start=extendStart?thickness/2:0,end=extendEnd?thickness/2:0;
  const x=(a[0]+b[0])/2+dx/length*(end-start)/2,z=(a[1]+b[1])/2+dz/length*(end-start)/2;
  return <mesh name={name} position={[x/100,(bottom+height/2)/100,z/100]}><boxGeometry args={[(dx?Math.abs(dx)+start+end:thickness)/100,height/100,(dz?Math.abs(dz)+start+end:thickness)/100]}/><meshStandardMaterial color={color} roughness={.83}/></mesh>;
}
// A single volume with one outward-facing surface for each room. No coplanar
// duplicate boxes: the west face receives big-room light, the east small-room light.
function Partition({a,b,bottom=0,height,thickness=WALL_THICKNESS,door=false,name='partition'}:{a:Point;b:Point;bottom?:number;height:number;thickness?:number;door?:boolean;name?:string}){
  const middle=(a[1]+b[1])/200,length=Math.abs(b[1]-a[1])/100,y=(bottom+height/2)/100,half=thickness/200;
  return <group name={name}>
    {([-1,1] as const).map(side=><Scope key={side} layer={side===-1?1:2}><mesh name={`${name}-${side===-1?'big':'small'}`} position={[6.96+side*half,y,middle]} rotation={[0,side*Math.PI/2,0]}><planeGeometry args={[length,height/100]}/><meshStandardMaterial color={door?'#dfe5e5':'#f1f0eb'} roughness={.83} side={THREE.FrontSide}/></mesh>
      {door&&<><mesh position={[6.96+side*(half+.002),y,middle]} rotation={[0,side*Math.PI/2,0]}><planeGeometry args={[.009,height/100]}/><meshStandardMaterial color="#879897" side={THREE.FrontSide}/></mesh>{[-1,1].map(handle=><mesh key={handle} position={[6.96+side*(half+.008),Math.min(1.05,y),middle+handle*.08]}><boxGeometry args={[.016,.1,.022]}/><meshStandardMaterial color="#85938e" metalness={.6} roughness={.4}/></mesh>)}</>}
    </Scope>)}
    <Scope layer={0}><mesh name={`${name}-top`} position={[6.96,(bottom+height)/100,middle]} rotation={[-Math.PI/2,0,0]}><planeGeometry args={[thickness/100,length]}/><meshBasicMaterial color="#d8dedb"/></mesh>{[a[1],b[1]].map((z,i)=><mesh key={i} name={`${name}-end-${i}`} position={[6.96,y,z/100]} rotation={[0,i===0?Math.PI:0,0]}><planeGeometry args={[thickness/100,height/100]}/><meshBasicMaterial color="#d8dedb"/></mesh>)}</Scope>
  </group>;
}
function SharedWalls({props}:{props:Props}){
  const height=(props.walking||props.walls)?ROOM_HEIGHT:10,door=DOORS.find(d=>d.id==='connecting')!;
  return <>{WALLS.filter(isPartition).map((w,i)=><Partition key={i} {...w} height={height} name={`partition-${i}`}/>)}
    <Partition a={door.a} b={door.b} height={Math.min(DOOR_HEIGHT,height)} thickness={4} door name="connecting-door"/>
    {(props.walking||props.walls)&&<Partition a={door.a} b={door.b} bottom={DOOR_HEIGHT} height={ROOM_HEIGHT-DOOR_HEIGHT} name="connecting-lintel"/>}
  </>;
}

function Room({room,props}:{room:typeof ROOMS[number];props:Props}){
  const shape=useMemo(()=>new THREE.Shape(room.polygon.map(([x,z])=>new THREE.Vector2(x/100,-z/100))),[room]);
  const geometry=useMemo(()=>{const points:number[]=[];const step=props.gridSize;for(const r of room.rectangles){for(let x=room.origin[0]+Math.ceil((r.left-room.origin[0])/step)*step;x<=r.right;x+=step)points.push(x/100,.007,r.top/100,x/100,.007,r.bottom/100);for(let z=room.origin[1]+Math.ceil((r.top-room.origin[1])/step)*step;z<=r.bottom;z+=step)points.push(r.left/100,.007,z/100,r.right/100,.007,z/100);}const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));return g;},[room,props.gridSize]);
  useEffect(()=>()=>geometry.dispose(),[geometry]);
  const fixtures=room.id==='big'?[[160,180],[385,180],[160,430],[425,430],[160,700],[425,700]]:[[810,410],[965,410],[900,640],[905,850]];
  const on=props.lights[room.id],yellow=room.id==='big'&&props.bigLightColor==='yellow',lightColor=yellow?'#ffda36':'#f6faff';
  const wallHeight=(props.walking||props.walls)?ROOM_HEIGHT:10;
  const click=(e:ThreeEvent<MouseEvent>)=>{if(e.button!==0||e.delta>5)return;e.stopPropagation();if(props.ghost)props.onPlace(e.point.x*100,e.point.z*100);else props.onSelect(null);};
  return <Scope layer={room.layer}>
    <ambientLight intensity={on?.48:.18} color={on?lightColor:'#bfcad8'}/>
    {on&&<directionalLight color={lightColor} intensity={2.1} position={[room.center[0]/100,6,room.center[1]/100-2]}/>}
    {on&&fixtures.map(([x,z],i)=><pointLight key={i} color={lightColor} intensity={2} distance={4.5} decay={2} position={[x/100,(ROOM_HEIGHT-20)/100,z/100]}/>)}
    <mesh rotation={[-Math.PI/2,0,0]} receiveShadow onClick={click} onPointerMove={e=>{if(props.ghost&&!e.buttons){e.stopPropagation();props.onHover(e.point.x*100,e.point.z*100);}}}><shapeGeometry args={[shape]}/><meshStandardMaterial color="#f3f3ef" roughness={.8} side={THREE.DoubleSide}/></mesh>
    {props.grid&&<lineSegments geometry={geometry}><lineBasicMaterial color={on?(yellow?'#b6a545':'#afc0c8'):'#667381'} transparent opacity={props.gridSize===1?.12:.5}/></lineSegments>}
    {WALLS.filter(w=>w.room===room.id&&!isPartition(w)).map((w,i)=><Wall key={i} {...w} height={wallHeight}/>)}
    {DOORS.filter(d=>d.room===room.id&&d.id!=='connecting'&&d.id!==AIR_SHOWER_DOOR.id).map(d=><group key={d.id}>
      <Wall a={d.a} b={d.id==='small-entry'?[d.a[0],d.a[1]-84]:[d.a[0]-84,d.a[1]]} height={(props.walking||props.walls)?DOOR_HEIGHT:65} thickness={3} color="#c3d9d4"/>
      {(props.walking||props.walls)&&<Wall a={d.a} b={d.b} bottom={DOOR_HEIGHT} height={ROOM_HEIGHT-DOOR_HEIGHT} name={`${d.id}-lintel`}/>}
    </group>)}
    {room.id==='small'&&(props.walking||props.walls)&&<Wall a={AIR_SHOWER_DOOR.a} b={AIR_SHOWER_DOOR.b} bottom={AIR_SHOWER.height} height={ROOM_HEIGHT-AIR_SHOWER.height} name="air-shower-lintel"/>}
    {props.walking&&<><mesh position={[0,ROOM_HEIGHT/100,0]} rotation={[-Math.PI/2,0,0]}><shapeGeometry args={[shape]}/><meshStandardMaterial color="#f3f2eb" side={THREE.DoubleSide}/></mesh>{fixtures.map(([x,z],i)=><group key={i} position={[x/100,(ROOM_HEIGHT-3)/100,z/100]}><mesh><boxGeometry args={[.64,.04,.64]}/><meshStandardMaterial color="#c0c8c9"/></mesh><mesh position={[0,-.023,0]} rotation={[Math.PI/2,0,0]}><planeGeometry args={[.56,.56]}/><meshBasicMaterial color={on?lightColor:'#7e878b'} side={THREE.DoubleSide}/></mesh></group>)}</>}
    {!props.walking&&props.labels&&<Label text={room.name} caption={on?(yellow?'황색 조명 실험실':'백색 조명 실험실'):'조명 꺼짐'} position={[room.center[0]/100,.02,room.center[1]/100]} width={1.8} flat/>}
    {props.assets.filter(a=>a.id!==props.ghost?.id&&(roomAt(a.x,a.z)?.id??'big')===room.id).map(a=><Block key={a.id} asset={a} props={props}/>)}
    {props.ghost&&(roomAt(props.ghost.x,props.ghost.z)?.id??'big')===room.id&&<Block asset={props.ghost} props={props} preview/>}
  </Scope>;
}
function AirShower({labels}:{labels:boolean}){
  const {x,z,width,depth,height}=AIR_SHOWER,cx=(x+width/2)/100,cz=(z+depth/2)/100;
  return <Scope layer={2}><group name="air-shower" userData={{doorFacing:'small',doorNormal:[1,0,0]}}>
    <mesh position={[cx,.008,cz]} rotation={[-Math.PI/2,0,0]}><planeGeometry args={[width/100,depth/100]}/><meshStandardMaterial color="#d1dcda" roughness={.8}/></mesh>
    {/* The left side and the jambs are the room walls. Inner panels are offset
        from those faces; the only entrance faces +X, into the small room. */}
    <mesh position={[(x+4)/100,height/200,cz]}><boxGeometry args={[.01,height/100,(depth-8)/100]}/><meshStandardMaterial color="#dde5e2" roughness={.6}/></mesh>
    {[z+4,z+depth-4].map(v=><mesh key={v} position={[cx,height/200,v/100]}><boxGeometry args={[(width-8)/100,height/100,.02]}/><meshStandardMaterial color="#d7e0dd" roughness={.6}/></mesh>)}
    <mesh position={[cx,height/100,cz]}><boxGeometry args={[width/100,.05,depth/100]}/><meshStandardMaterial color="#baccc5" roughness={.6}/></mesh>
    <group name="air-shower-door" position={[(x+width)/100,0,690/100]} rotation={[0,Math.PI/2,0]}>
      <mesh name="air-shower-door-leaf" position={[0,1.025,0]}><boxGeometry args={[.8,2.05,.035]}/><meshStandardMaterial color="#c3d6d0" metalness={.2} roughness={.65}/></mesh>
      <mesh name="air-shower-door-window" position={[0,1.4,.021]}><planeGeometry args={[.57,.78]}/><meshStandardMaterial color="#92bdc8" metalness={.35} roughness={.3} side={THREE.DoubleSide}/></mesh>
      <mesh name="air-shower-door-handle" position={[.29,.94,.043]}><boxGeometry args={[.025,.18,.035]}/><meshStandardMaterial color="#637e82" metalness={.65} roughness={.3}/></mesh>
      <mesh position={[0,2.125,0]}><boxGeometry args={[.8,.15,.05]}/><meshStandardMaterial color="#c3d6d0"/></mesh>
      {[-.42,.42].map(v=><mesh key={v} position={[v,1.1,0]}><boxGeometry args={[.04,2.2,.06]}/><meshStandardMaterial color="#8ea69d"/></mesh>)}
    </group>
    {labels&&<Label text="에어샤워" position={[(x+width+65)/100,.025,cz]} width={1.1} flat/>}
  </group></Scope>;
}
function Laboratory({props}:{props:Props}){return <><color attach="background" args={['#eef2f5']}/><mesh rotation={[-Math.PI/2,0,0]} position={[5,-.055,5]}><planeGeometry args={[200,200]}/><meshBasicMaterial color="#e9eef2"/></mesh>{ROOMS.map(room=><Room key={room.id} room={room} props={props}/>)}<SharedWalls props={props}/><AirShower labels={props.labels}/></>;}

function CameraController({props}:{props:Props}){
  const {camera,gl,raycaster,scene}=useThree();const keys=useRef(new Set<string>()),pointer=useRef<{x:number;y:number;startX:number;startY:number;button:number;position:THREE.Vector3;asset:Asset|null;offset:THREE.Vector3;last:THREE.Vector3;moved:boolean;dragging:boolean}|null>(null);
  const current=useRef(props);current.current=props;
  const velocity=useRef(new THREE.Vector3());
  const resetSeen=useRef(props.cameraReset);
  const viewKey=`${props.walking?'walk':'overview'}:${props.interactionMode}:${props.focusRoom}` as const;
  const vectors=useMemo(()=>({forward:new THREE.Vector3(),side:new THREE.Vector3(),desired:new THREE.Vector3()}),[]);
  const editing=(target:EventTarget|null)=>target instanceof Element&&!!target.closest('input,textarea,select,[contenteditable="true"],[role="dialog"]');
  const canMove=(x:number,z:number)=>clearOfWalls(x*100,z*100)&&x>-.95&&x<11.6&&z>-.95&&z<10.4&&!current.current.assets.some(a=>{if(a.elevation>180||a.elevation+a.height<15)return false;const b=bounds(a);return x*100>b.left-14&&x*100<b.right+14&&z*100>b.top-14&&z*100<b.bottom+14;});
  const navigationHeld=()=>{const held=pointer.current;return !!held&&(held.button===2||(held.button===0&&!(current.current.interactionMode==='move'&&held.asset)));};
  const walkMove=(dx:number,dz:number)=>{const steps=Math.max(1,Math.ceil(Math.max(Math.abs(dx),Math.abs(dz))/.08));for(let i=0;i<steps;i++){if(canMove(camera.position.x+dx/steps,camera.position.z))camera.position.x+=dx/steps;if(canMove(camera.position.x,camera.position.z+dz/steps))camera.position.z+=dz/steps;}};
  useLayoutEffect(()=>{
    camera.rotation.order='YXZ';camera.layers.enableAll();raycaster.layers.enableAll();velocity.current.set(0,0,0);keys.current.clear();pointer.current=null;
    const reset=resetSeen.current!==props.cameraReset;resetSeen.current=props.cameraReset;
    const sibling=`${props.walking?'walk':'overview'}:${props.interactionMode==='view'?'move':'view'}:${props.focusRoom}` as const;
    const old=reset?undefined:props.cameraMemory.current[viewKey]??props.cameraMemory.current[sibling];
    if(old){camera.position.fromArray(old.position);camera.rotation.set(...old.rotation,'YXZ');}
    else if(props.walking){const room=ROOMS.find(r=>r.id===props.focusRoom)??ROOMS[0];const candidates:Point[]=[[room.center[0],room.center[1]+100]];for(let z=room.origin[1]+40;z<930;z+=40)for(let x=room.origin[0]+40;x<1060;x+=40)if(roomAt(x,z)?.id===room.id)candidates.push([x,z]);const free=candidates.find(([x,z])=>canMove(x/100,z/100))??room.center;camera.position.set(free[0]/100,1.65,free[1]/100);camera.rotation.set(0,0,0,'YXZ');}
    else{const center=props.focusRoom==='small'?[8.85,5.9]:props.focusRoom==='big'?[3.4,4.6]:[5.3,4.65];const distance=props.focusRoom==='small'?6:props.focusRoom==='big'?9:11.5;camera.position.set(center[0]+distance*.35,distance,center[1]+distance*.8);camera.lookAt(center[0],0,center[1]);}
    const save=()=>{props.cameraMemory.current[viewKey]={position:camera.position.toArray(),rotation:[camera.rotation.x,camera.rotation.y,camera.rotation.z]};};
    save();return save;
  },[props.walking,props.interactionMode,props.cameraReset,props.focusRoom,camera,raycaster,props.cameraMemory,viewKey]);
  useEffect(()=>{
    if(!props.navigationEnabled)return;
    const canvas=gl.domElement;
    const clear=()=>{keys.current.clear();pointer.current=null;velocity.current.set(0,0,0);canvas.style.cursor=current.current.ghost?'crosshair':props.walking?'default':'grab';};
    const down=(e:KeyboardEvent)=>{if(editing(e.target)||e.ctrlKey||e.metaKey||e.altKey)return;const k=e.key.toLowerCase();if(k.startsWith('arrow')||(['w','a','s','d','q','e'].includes(k)&&(props.walking||navigationHeld()))){e.preventDefault();keys.current.add(k);}};
    const up=(e:KeyboardEvent)=>{keys.current.delete(e.key.toLowerCase());if(!keys.current.size)velocity.current.set(0,0,0);};
    const ray=(e:{clientX:number;clientY:number})=>{const rect=canvas.getBoundingClientRect();raycaster.setFromCamera(new THREE.Vector2((e.clientX-rect.left)/rect.width*2-1,-(e.clientY-rect.top)/rect.height*2+1),camera);raycaster.layers.enableAll();};
    const pick=(e:PointerEvent)=>{ray(e);scene.updateMatrixWorld(true);let object=raycaster.intersectObjects(scene.children,true).find(hit=>hit.object instanceof THREE.Mesh)?.object;while(object){if(object.userData.assetId)return current.current.assets.find(a=>a.id===object!.userData.assetId)??null;object=object.parent??undefined;}return null;};
    const ground=(e:PointerEvent)=>{ray(e);return raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),0),new THREE.Vector3());};
    const pd=(e:PointerEvent)=>{if(e.button>2)return;canvas.focus({preventScroll:true});if(props.walking&&e.button!==2){if(e.button===1)e.preventDefault();return;}const asset=pick(e),floor=ground(e);pointer.current={x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,button:e.button,position:camera.position.clone(),asset,offset:asset&&floor?floor.clone().sub(new THREE.Vector3(asset.x/100,0,asset.z/100)):new THREE.Vector3(),last:floor??new THREE.Vector3(),moved:false,dragging:false};canvas.style.cursor='grabbing';};
    const pu=(e:PointerEvent)=>{const p=pointer.current;pointer.current=null;if(p?.dragging&&p.asset)current.current.onMoveEnd(p.asset.id,p.last.x*100,p.last.z*100);else if(p&&p.button===2&&!p.moved&&camera.position.distanceTo(p.position)<.015)current.current.onContext(p.asset?.id??null,e.clientX,e.clientY);if(!props.walking)velocity.current.set(0,0,0);canvas.style.cursor=current.current.ghost?'crosshair':props.walking?'default':'grab';if(!props.walking)for(const key of ['w','a','s','d','q','e'])keys.current.delete(key);};
    const pm=(e:PointerEvent)=>{const p=pointer.current;if(!p||!e.buttons)return;const dx=e.clientX-p.x,dy=e.clientY-p.y;p.x=e.clientX;p.y=e.clientY;if(!p.moved&&Math.hypot(e.clientX-p.startX,e.clientY-p.startY)>4)p.moved=true;if(!p.moved)return;
      if(p.button===0&&p.asset&&current.current.interactionMode==='move'){
        if(!p.dragging){p.dragging=true;current.current.onMoveStart(p.asset.id);}const floor=ground(e);if(floor){p.last.copy(floor).sub(p.offset);current.current.onHover(p.last.x*100,p.last.z*100);}return;
      }
      if(!props.walking&&(p.button===0||p.button===1||e.shiftKey)){
        const speed=current.current.moveSpeed;vectors.side.set(1,0,0).applyQuaternion(camera.quaternion);
        vectors.forward.set(0,1,0).applyQuaternion(camera.quaternion);camera.position.addScaledVector(vectors.side,-dx*.007*speed).addScaledVector(vectors.forward,dy*.007*speed);camera.position.y=Math.max(.15,camera.position.y);
      }else{camera.rotation.y-=dx*.003;camera.rotation.x=THREE.MathUtils.clamp(camera.rotation.x-dy*.003,-1.53,1.53);}};
    const wheel=(e:WheelEvent)=>{e.preventDefault();if(props.walking)return;camera.getWorldDirection(vectors.forward);camera.position.addScaledVector(vectors.forward,-THREE.MathUtils.clamp(e.deltaY,-140,140)*.008*current.current.moveSpeed);camera.position.y=Math.max(.15,camera.position.y);};
    const context=(e:MouseEvent)=>e.preventDefault();const focus=(e:FocusEvent)=>{if(editing(e.target))clear();};const visibility=()=>{if(document.hidden)clear();};
    window.addEventListener('keydown',down);window.addEventListener('keyup',up);window.addEventListener('blur',clear);window.addEventListener('pointerup',pu);window.addEventListener('pointercancel',clear);window.addEventListener('pointermove',pm);document.addEventListener('focusin',focus);document.addEventListener('visibilitychange',visibility);canvas.addEventListener('pointerdown',pd);canvas.addEventListener('contextmenu',context);canvas.addEventListener('wheel',wheel,{passive:false});
    return()=>{clear();window.removeEventListener('keydown',down);window.removeEventListener('keyup',up);window.removeEventListener('blur',clear);window.removeEventListener('pointerup',pu);window.removeEventListener('pointercancel',clear);window.removeEventListener('pointermove',pm);document.removeEventListener('focusin',focus);document.removeEventListener('visibilitychange',visibility);canvas.removeEventListener('pointerdown',pd);canvas.removeEventListener('contextmenu',context);canvas.removeEventListener('wheel',wheel);};
  },[props.walking,props.navigationEnabled,camera,gl,vectors,raycaster,scene]);
  useFrame((state,dt)=>{
    const p=current.current,k=keys.current,dir=p.walkDirection,letters=p.walking||navigationHeld();
    const active=p.navigationEnabled&&!editing(document.activeElement);
    const forward=active?(Number(k.has('arrowup')||(letters&&k.has('w'))||dir==='forward')-Number(k.has('arrowdown')||(letters&&k.has('s'))||dir==='back')):0;
    const side=active?(Number(k.has('arrowright')||(letters&&k.has('d'))||dir==='right')-Number(k.has('arrowleft')||(letters&&k.has('a'))||dir==='left')):0;
    const vertical=active&&letters&&!p.walking?Number(k.has('e'))-Number(k.has('q')):0;
    camera.getWorldDirection(vectors.forward);if(p.walking){vectors.forward.y=0;vectors.forward.normalize();}vectors.side.set(1,0,0).applyQuaternion(camera.quaternion);vectors.desired.copy(vectors.forward).multiplyScalar(forward).addScaledVector(vectors.side,side);vectors.desired.y+=vertical;
    if(vectors.desired.lengthSq()>0)vectors.desired.normalize().multiplyScalar((p.walking?1.3:3.4)*p.moveSpeed);
    const delta=Math.min(dt,.05);velocity.current.lerp(vectors.desired,1-Math.exp(-16*delta));if(velocity.current.lengthSq()<.00001)velocity.current.set(0,0,0);const movement=velocity.current.clone().multiplyScalar(delta);
    if(p.walking){walkMove(movement.x,movement.z);camera.position.y=1.65;}else{camera.position.add(movement);camera.position.y=Math.max(.15,camera.position.y);}
    if(p.ghost&&movement.lengthSq()>.000001)state.events.update?.();
    const pose:CameraPose={position:camera.position.toArray(),rotation:[camera.rotation.x,camera.rotation.y,camera.rotation.z]};p.cameraMemory.current[viewKey]=pose;
    gl.domElement.dataset.cameraPosition=pose.position.map(n=>n.toFixed(4)).join(',');gl.domElement.dataset.cameraRotation=pose.rotation.map(n=>n.toFixed(4)).join(',');
  });return null;
}
class SceneBoundary extends Component<{children:ReactNode},{error:boolean}>{state={error:false};static getDerivedStateFromError(){return{error:true};}render(){return this.state.error?<div className="canvas-fallback">3D 화면을 열 수 없습니다. 2D 도면에서 계속 배치할 수 있습니다.</div>:this.props.children;}}
export default function Map3D(props:Props){return <SceneBoundary><Suspense fallback={<div className="canvas-fallback">실험실 공간을 준비하고 있습니다…</div>}><Canvas dpr={[1,1.5]} camera={{position:[9.3,11.5,13.8],fov:48,near:.03,far:200}} gl={{antialias:true}} onCreated={({gl,raycaster})=>{gl.domElement.tabIndex=0;gl.domElement.setAttribute('aria-label','3D 실험실 맵');raycaster.layers.enableAll();}}><Laboratory props={props}/><CameraController props={props}/><RoomRenderer/></Canvas></Suspense></SceneBoundary>;}
