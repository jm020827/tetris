import { useEffect, useLayoutEffect, useRef, useState, type MutableRefObject } from 'react';
import { bounds, type Asset } from './model';
import { AIR_SHOWER, AIR_SHOWER_DOOR, DOORS, ROOMS, WALLS, polygonPath, type RoomId } from './floorPlan';
export type MapProps = {
  assets:Asset[]; selectedId:string|null; ghost:Asset|null; error:string|null;
  onSelect:(id:string|null)=>void; onEdit:(id:string)=>void; onHover:(x:number,z:number)=>void; onPlace:(x:number,z:number)=>void;
  onContext:(id:string|null,x:number,y:number)=>void; onMoveStart:(id:string)=>void; onMoveEnd:(id:string,x:number,z:number)=>void;
  interactionMode:'view'|'move'; labels:boolean; grid:boolean; gridSize:number; focusRoom:RoomId|'all';
};
type Drag={x:number;y:number;startX:number;startY:number;scale:number;id:number;asset?:Asset;offsetX:number;offsetZ:number;moved:boolean;lastX:number;lastZ:number};
type PlanPose={zoom:number;x:number;z:number};
export type PlanViews=Partial<Record<`${'view'|'move'}:${RoomId|'all'}`,PlanPose>>;
// Labels stay inside the physical footprint, including narrow instruments. SVG stays
// vector-sharp while zooming; the same geometry is used by the full-resolution export.
function FootprintLabel({asset:a}:{asset:Asset}){
  const b=bounds(a),w=b.right-b.left,h=b.bottom-b.top;
  const vertical=h>w*1.6,availableW=Math.max(.3,(vertical?h:w)-3),availableH=Math.max(.3,(vertical?w:h)-3);
  const chars=Array.from(a.name),columns=Math.max(1,Math.ceil(Math.sqrt(chars.length*availableW/Math.max(1,availableH)*1.25)));
  const lines:string[]=[];for(let i=0;i<chars.length;i+=columns)lines.push(chars.slice(i,i+columns).join(''));
  const font=Math.min(12,availableW/Math.max(...lines.map(s=>s.length)),availableH/(lines.length*1.2));
  return <g data-label={a.id} pointerEvents="none" transform={`translate(${a.x} ${a.z}) rotate(${vertical?-90:0})`}><text textAnchor="middle" dominantBaseline="central" fontSize={font} fontWeight="600" fill="#173641" stroke="#fff" strokeWidth={font*.16} paintOrder="stroke" strokeLinejoin="round">{lines.map((line,i)=><tspan key={i} x={0} y={(i-(lines.length-1)/2)*font*1.2}>{line}</tspan>)}</text></g>;
}
export default function Map2D({assets,selectedId,ghost,error,onSelect,onEdit,onHover,onPlace,onContext,onMoveStart,onMoveEnd,interactionMode,labels,grid,gridSize,focusRoom,navigationMemory}:MapProps&{navigationMemory:MutableRefObject<PlanViews>}){
  const ref=useRef<SVGSVGElement>(null);
  const viewKey=`${interactionMode}:${focusRoom}` as const;
  const [navigation,setNavigation]=useState(()=>navigationMemory.current[viewKey]??navigationMemory.current[`${interactionMode==='view'?'move':'view'}:${focusRoom}`]??{zoom:1,x:0,z:0});
  const [dragging,setDragging]=useState(false);
  const [tooltip,setTooltip]=useState<{asset:Asset;x:number;y:number}|null>(null);
  const drag=useRef<Drag|null>(null),suppressClick=useRef(false),lastClick=useRef<{id:string;time:number}|null>(null);
  const navigationRef=useRef(navigation);navigationRef.current=navigation;
  const baseRef=useRef<number[]>([]);
  const base=focusRoom==='small'?[655,245,465,745]:focusRoom==='big'?[-60,-65,810,1090]:[-70,-70,1230,1110];
  baseRef.current=base;const {zoom}=navigation;
  const view=[base[0]+base[2]*(1-1/zoom)/2+navigation.x,base[1]+base[3]*(1-1/zoom)/2+navigation.z,base[2]/zoom,base[3]/zoom];
  const font=13;
  useLayoutEffect(()=>{navigationMemory.current[viewKey]=navigation;},[navigation,navigationMemory,viewKey]);
  useEffect(()=>{
    const svg=ref.current!;
    const wheel=(e:WheelEvent)=>{
      e.preventDefault();setTooltip(null);const matrix=svg.getScreenCTM();if(!matrix)return;
      const point=svg.createSVGPoint();point.x=e.clientX;point.y=e.clientY;const anchor=point.matrixTransform(matrix.inverse());
      const previous=navigationRef.current,b=baseRef.current,delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?svg.clientHeight:1);
      const nextZoom=Math.max(.4,Math.min(10,previous.zoom*Math.exp(-Math.max(-250,Math.min(250,delta))*.0018)));
      const oldX=b[0]+b[2]*(1-1/previous.zoom)/2+previous.x,oldZ=b[1]+b[3]*(1-1/previous.zoom)/2+previous.z,ratio=previous.zoom/nextZoom;
      const next={zoom:nextZoom,x:anchor.x+(oldX-anchor.x)*ratio-b[0]-b[2]*(1-1/nextZoom)/2,z:anchor.y+(oldZ-anchor.y)*ratio-b[1]-b[3]*(1-1/nextZoom)/2};
      navigationRef.current=next;setNavigation(next);
    };
    svg.addEventListener('wheel',wheel,{passive:false});return()=>svg.removeEventListener('wheel',wheel);
  },[]);
  const changeZoom=(factor:number)=>setNavigation(n=>({...n,zoom:Math.max(.4,Math.min(10,n.zoom*factor))}));
  const point=(e:{clientX:number;clientY:number})=>{const svg=ref.current!,p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;return p.matrixTransform(svg.getScreenCTM()!.inverse());};
  const begin=(e:React.PointerEvent,asset?:Asset)=>{
    if(e.button!==0&&e.button!==1)return;e.stopPropagation();setTooltip(null);suppressClick.current=false;
    const p=point(e);ref.current!.setPointerCapture(e.pointerId);
    drag.current={x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,scale:ref.current!.getScreenCTM()!.a,id:e.pointerId,asset:ghost?undefined:asset,offsetX:asset?p.x-asset.x:0,offsetZ:asset?p.y-asset.z:0,moved:false,lastX:p.x,lastZ:p.y};
  };
  const visible=assets.filter(a=>a.id!==ghost?.id),all=ghost?[...visible,ghost]:visible;
  const renderAsset=(a:Asset)=>{const b=bounds(a),r=bounds(a,true),preview=a.id===ghost?.id,selected=a.id===selectedId,c=preview&&error?'#d95c60':a.color;return <g key={a.id} data-asset={a.id} role={preview?undefined:'button'} tabIndex={preview?undefined:0} aria-label={`${a.name} 선택`} className={preview?'map-ghost':`map-block ${interactionMode==='move'?'draggable-asset':''}`}
    onPointerDown={e=>begin(e,a)}
    onPointerMove={e=>{if(!ghost&&!drag.current)setTooltip({asset:a,x:e.clientX,y:e.clientY});}} onPointerLeave={()=>setTooltip(null)}
    onContextMenu={e=>{e.preventDefault();e.stopPropagation();setTooltip(null);onContext(a.id,e.clientX,e.clientY);}}
    onClick={e=>{if(suppressClick.current){e.stopPropagation();suppressClick.current=false;return;}if(!ghost){e.stopPropagation();onSelect(a.id);}}}
    onDoubleClick={e=>{if(!ghost){e.stopPropagation();onEdit(a.id);}}} onKeyDown={e=>{if(e.key==='Enter')onSelect(a.id);if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){e.preventDefault();const r=e.currentTarget.getBoundingClientRect();onContext(a.id,r.x,r.y);}}}>
    <rect x={r.left} y={r.top} width={r.right-r.left} height={r.bottom-r.top} fill={c} fillOpacity={preview?.2:.06} stroke={c} strokeWidth={selected||preview?2.5:1} strokeDasharray="6 4"/>
    <rect data-footprint={a.id} x={b.left} y={b.top} width={b.right-b.left} height={b.bottom-b.top} fill={c} fillOpacity={preview?.45:.28} stroke={c} strokeWidth={selected?3:1.8}/>
    <path d={`M${b.left} ${b.top+2}H${b.right}`} stroke={c} strokeWidth={2}/>
    {selected&&<rect x={r.left-3} y={r.top-3} width={r.right-r.left+6} height={r.bottom-r.top+6} fill="none" stroke="#16997d" strokeWidth={2}/>}
  </g>;};
  return <><svg ref={ref} id="floor-plan" xmlns="http://www.w3.org/2000/svg" viewBox={view.join(' ')} className={`floor-plan ${ghost?'placing':''} ${dragging?'panning':''}`} aria-label="전체 실험실 2D 도면" fontFamily="Noto Sans KR, sans-serif"
    onPointerDown={e=>begin(e)}
    onPointerMove={e=>{const d=drag.current;if(d){const dx=e.clientX-d.x,dy=e.clientY-d.y;d.x=e.clientX;d.y=e.clientY;
      if(!d.moved&&Math.hypot(e.clientX-d.startX,e.clientY-d.startY)>4){d.moved=true;suppressClick.current=true;setDragging(true);if(d.asset&&interactionMode==='move')onMoveStart(d.asset.id);}
      if(d.moved){setTooltip(null);if(d.asset&&interactionMode==='move'){const p=point(e);d.lastX=p.x-d.offsetX;d.lastZ=p.y-d.offsetZ;onHover(d.lastX,d.lastZ);}else setNavigation(n=>({...n,x:n.x-dx/d.scale,z:n.z-dy/d.scale}));}return;}
      if(ghost&&!e.buttons){const p=point(e);onHover(p.x,p.y);}}}
    onPointerUp={e=>{const d=drag.current;if(!d||d.id!==e.pointerId)return;drag.current=null;setDragging(false);if(ref.current!.hasPointerCapture(e.pointerId))ref.current!.releasePointerCapture(e.pointerId);if(d.moved&&d.asset&&interactionMode==='move')onMoveEnd(d.asset.id,d.lastX,d.lastZ);else if(!d.moved&&d.asset){const previous=lastClick.current,now=performance.now();if(previous?.id===d.asset.id&&now-previous.time<400){onEdit(d.asset.id);lastClick.current=null;}else{onSelect(d.asset.id);lastClick.current={id:d.asset.id,time:now};}suppressClick.current=true;}}}
    onPointerCancel={()=>{const d=drag.current;drag.current=null;setDragging(false);if(d?.asset)onSelect(d.asset.id);}}
    onPointerLeave={()=>setTooltip(null)}
    onContextMenu={e=>{e.preventDefault();onContext(null,e.clientX,e.clientY);}}
    onClick={e=>{if(suppressClick.current){suppressClick.current=false;return;}if(ghost){const p=point(e);onPlace(p.x,p.y);}else onSelect(null);}}>
    <rect data-map-background x={view[0]} y={view[1]} width={view[2]} height={view[3]} fill="#f3f6f8"/>
    <defs>{ROOMS.map(room=><pattern key={room.id} id={`grid-${room.id}`} x={room.origin[0]} y={room.origin[1]} width={gridSize} height={gridSize} patternUnits="userSpaceOnUse"><path d={`M${gridSize} 0H0V${gridSize}`} fill="none" stroke="#b9cbd4" strokeWidth={Math.min(.8,gridSize*.08)}/></pattern>)}</defs>
    {ROOMS.map(room=><g key={room.id}><path d={polygonPath(room.polygon)} fill="white"/>{grid&&<path d={polygonPath(room.polygon)} fill={`url(#grid-${room.id})`}/>}<g fill="#a1b3bd" textAnchor="middle" pointerEvents="none"><text x={room.center[0]} y={room.center[1]-25} fontSize={font*1.3} fontWeight="600">{room.name}</text><text x={room.center[0]} y={room.center[1]+font*.7} fontSize={font*.8}>{room.subtitle}</text></g></g>)}
    <rect x={AIR_SHOWER.x} y={AIR_SHOWER.z} width={AIR_SHOWER.width} height={AIR_SHOWER.depth} fill="#dce8e4" stroke="#9db7b0"/>
    <g stroke="#314651" strokeWidth={7}>{WALLS.map((w,i)=><path key={i} data-wall={w.name} d={`M${w.a.join(' ')}L${w.b.join(' ')}`}/>)}</g>
    {DOORS.filter(d=>d.id!==AIR_SHOWER_DOOR.id).map(d=><g key={d.id} data-door={d.id}><title>{d.name}</title>{d.closed?<><path d={`M${d.a.join(' ')}L${d.b.join(' ')}`} stroke="#83979f" strokeWidth={5}/><path d="M684 457h24" stroke="#314651" strokeWidth={3}/><text x={681} y={457} transform="rotate(-90 681 457)" textAnchor="middle" fill="#71848d" fontSize={font*.75}>연결문 · 통과 가능</text></>:<g stroke="#529b88" strokeWidth={2} fill="none" strokeDasharray="6 4"><path d="M716 290V206A84 84 0 0 1 800 290"/></g>}</g>)}
    <g data-air-shower-door="small" aria-label="에어샤워 출입문 · 작은방 방향"><path d={`M766 650V730`} stroke="#f7fbfa" strokeWidth={8}/><path d="M766 650V730" stroke="#529b88" strokeWidth={3}/><path d="M772 664H780V716H772" fill="none" stroke="#87aca1" strokeWidth={1.5}/><path d="M774 690H792m-5-5 5 5-5 5" fill="none" stroke="#529b88" strokeWidth={2}/></g>
    <text x={721} y={690} fontSize={font*.8} fill="#627f75" textAnchor="middle" transform="rotate(-90 721 690)">에어샤워</text>
    <g fill="#768c99" fontSize={font*.9} textAnchor="middle"><path d="M0 -32H523M-35 0V934M0 972H628M696 244H1062M1102 290V765" stroke="#98aeb9" fill="none"/>
      <text x={261} y={-43}>523 cm</text><text x={314} y={1006}>628 cm</text><text x={-48} y={467} transform="rotate(-90 -48 467)">934 cm</text><text x={879} y={226}>366 cm</text><text x={1130} y={527} transform="rotate(-90 1130 527)">475 cm</text></g>
    {all.sort((a,b)=>a.elevation-b.elevation).map(renderAsset)}
    <g data-export-labels style={{display:labels?'inline':'none'}}>{all.map(a=><FootprintLabel key={a.id} asset={a}/>)}</g>
    <text x={790} y={1015} fill="#81959f" fontSize={font*.8}>1칸 = {gridSize} cm</text>
  </svg><div className="plan-zoom"><button aria-label="도면 축소" onClick={()=>changeZoom(1/1.2)}>−</button><button aria-label="도면 배율 초기화" title="확대와 이동 초기화" onClick={()=>setNavigation({zoom:1,x:0,z:0})}>{Math.round(zoom*100)}%</button><button aria-label="도면 확대" onClick={()=>changeZoom(1.2)}>+</button></div>
  {tooltip&&!ghost&&!dragging&&<div className="asset-tooltip" role="tooltip" style={{left:Math.max(8,Math.min(tooltip.x+16,window.innerWidth-268)),top:Math.max(8,Math.min(tooltip.y+18,window.innerHeight-126))}}><strong>{tooltip.asset.name}</strong><span>가로 {tooltip.asset.width} · 세로 {tooltip.asset.depth} · 높이 {tooltip.asset.height} cm</span><span>바닥 높이 {tooltip.asset.elevation} cm · 회전 {tooltip.asset.rotation}°</span><small>클릭: 선택 · 우클릭: 이동 / 수정 / 삭제</small></div>}
  </>;
}
