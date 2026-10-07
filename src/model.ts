import { COLORS, MODEL_KEYS, PRESETS, type ModelKey, type Preset } from './catalog.ts';
import { ROOM_HEIGHT, ROOMS, roomAt, roomContaining, type RoomId } from './floorPlan.ts';
export { COLORS, PRESETS, ROOM_HEIGHT };
export type { Preset };
export type Asset = {
  id:string; name:string; width:number; depth:number; height:number; color:string;
  x:number; z:number; elevation:number; rotation:number;
  modelKey?:ModelKey; showModel?:boolean; gridSize?:number;
};
export const STORAGE_KEY='labspace.layout.v2';
export const LEGACY_STORAGE_KEY='labspace.layout.v1';
export const GRID_STEPS=[1,10,20,30,60] as const;
export const DEFAULT_GRID=20;
export const MAIN_ROOM={width:696,depth:934};
export const footprint=(a:Pick<Asset,'width'|'depth'|'rotation'>)=>a.rotation%180===0?{width:a.width,depth:a.depth}:{width:a.depth,depth:a.width};
export function occupiedSize(a:Asset){
  const size=footprint(a),step=a.gridSize??0;
  return step?{width:Math.ceil((size.width-.00001)/step)*step,depth:Math.ceil((size.depth-.00001)/step)*step}:size;
}
export function bounds(a:Asset,reserved=false){
  const s=reserved?occupiedSize(a):footprint(a);
  return {left:a.x-s.width/2,right:a.x+s.width/2,top:a.z-s.depth/2,bottom:a.z+s.depth/2};
}
export function placementError(a:Asset,others:Asset[]):string|null{
  if(![a.width,a.depth,a.height].every(n=>Number.isFinite(n)&&n>0&&n<=1000)||![a.x,a.z,a.elevation].every(Number.isFinite)||a.elevation<0)return '올바른 크기와 위치를 입력해 주세요.';
  if(!a.name.trim())return '장비 이름을 입력해 주세요.';
  if(a.elevation+a.height>ROOM_HEIGHT)return `블록이 천장 높이(${ROOM_HEIGHT}cm)를 넘습니다.`;
  const b=bounds(a,true);
  if(!roomContaining(b))return '장비와 점유 칸이 실험실 바닥 안에 들어가야 합니다.';
  for(const other of others){
    if(other.id===a.id)continue;
    const o=bounds(other,true);
    if(b.left<o.right-.01&&b.right>o.left+.01&&b.top<o.bottom-.01&&b.bottom>o.top+.01&&a.elevation<other.elevation+other.height-.01&&a.elevation+a.height>other.elevation+.01)return `‘${other.name}’의 점유 칸과 겹칩니다.`;
  }
  return null;
}
export function snapPlacement(a:Asset,x:number,z:number,step=DEFAULT_GRID):Asset{
  const next={...a,gridSize:step};
  const size=occupiedSize(next);
  const origin=roomAt(x,z)?.origin??[0,0];
  next.x=origin[0]+Math.round((x-origin[0]-size.width/2)/step+1e-7)*step+size.width/2;
  next.z=origin[1]+Math.round((z-origin[1]-size.depth/2)/step+1e-7)*step+size.depth/2;
  return next;
}
export function createAssetId():string{
  if(typeof crypto.randomUUID==='function')return crypto.randomUUID();
  const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
  const h=Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}
export function makeAsset(preset:Pick<Asset,'name'|'width'|'depth'|'height'|'color'>&Partial<Pick<Asset,'modelKey'>>,room:RoomId='big',step=DEFAULT_GRID):Asset{
  const center=ROOMS.find(r=>r.id===room)!.center;
  return snapPlacement({name:preset.name,width:preset.width,depth:preset.depth,height:preset.height,color:preset.color,modelKey:preset.modelKey,showModel:true,id:createAssetId(),x:center[0],z:center[1],elevation:0,rotation:0},center[0],center[1],step);
}
export function validateImport(value:unknown):Asset[]{
  if(!Array.isArray(value)||value.length>500)throw new Error('올바른 LABSPACE 배치 파일이 아닙니다.');
  const ids=new Set<string>(),valid:Asset[]=[];
  for(const item of value){
    if(!item||typeof item!=='object')throw new Error('블록 정보가 올바르지 않습니다.');
    const a=item as Asset;
    if(typeof a.id!=='string'||ids.has(a.id)||typeof a.name!=='string'||a.name.length>80||!/^#[0-9a-f]{6}$/i.test(a.color)||![0,90,180,270].includes(a.rotation)
      ||(a.modelKey!==undefined&&!MODEL_KEYS.includes(a.modelKey))||(a.showModel!==undefined&&typeof a.showModel!=='boolean')
      ||(a.gridSize!==undefined&&![0,...GRID_STEPS].includes(a.gridSize)))throw new Error('블록 정보가 올바르지 않습니다.');
    const error=placementError(a,valid);if(error)throw new Error(error);
    ids.add(a.id);valid.push({id:a.id,name:a.name,width:a.width,depth:a.depth,height:a.height,color:a.color,x:a.x,z:a.z,elevation:a.elevation,rotation:a.rotation,modelKey:a.modelKey,showModel:a.showModel??true,gridSize:a.gridSize??0});
  }
  return valid;
}
export function migrateLegacy(value:unknown):Asset[]{
  if(!Array.isArray(value))throw new Error('이전 배치 파일을 읽을 수 없습니다.');
  const migrated:Asset[]=[];
  for(const old of value){
    const storage=old.x>=510;
    const preset=PRESETS.find(p=>p.name===old.name)||(old.name==='Spin coater'?PRESETS.find(p=>p.modelKey==='spin'):undefined);
    let a:Asset={...old,x:storage?800+(286-old.z)*212/232:696+(360-old.z)*366/360,z:storage?765+(old.x-510)*160/130:290+old.x*475/474,rotation:((old.rotation||0)+90)%360,gridSize:0,modelKey:preset?.modelKey,showModel:true};
    if(placementError(a,migrated)){
      let found=false;
      for(const room of [ROOMS[1],ROOMS[0]]){
        for(let z=room.origin[1]+10;z<934&&!found;z+=10)for(let x=room.origin[0]+10;x<(room.id==='small'?1062:696);x+=10){
          const candidate={...a,x,z};if(!placementError(candidate,migrated)){a=candidate;found=true;break;}
        }
        if(found)break;
      }
      if(!found)throw new Error('이전 배치를 전체 도면에 옮길 공간이 없습니다. 이전 저장 데이터는 보존되어 있습니다.');
    }
    migrated.push(a);
  }
  return validateImport(migrated);
}

/** Undo recognized catalog revisions while preserving custom dimensions. */
export function reviseCatalogDimensions(items:Asset[]){
  let changed=0;const pending:string[]=[],moved:string[]=[],next=items.map(a=>({...a}));
  for(let i=0;i<next.length;i++){
    const a=next[i],matches=PRESETS.filter(p=>p.modelKey===a.modelKey);
    const preset=matches.find(p=>p.name===a.name)??(matches.length===1?matches[0]:undefined);
    if(!preset?.previousDimensions)continue;
    const incorrect=preset.retractedFootprint;
    const restore=!!incorrect&&a.width===incorrect[0]&&a.depth===incorrect[1];
    const originalFootprint=a.width===preset.width&&a.depth===preset.depth;
    const restoreHeight=(restore||originalFootprint)&&a.height===preset.retractedHeight;
    if(!restore&&!restoreHeight)continue;
    let candidate={...a,width:restore?preset.width:a.width,depth:restore?preset.depth:a.depth,height:restoreHeight?preset.height:a.height};
    if(candidate.width===a.width&&candidate.depth===a.depth&&candidate.height===a.height)continue;
    if(placementError(candidate,next)){
      // A restored footprint may be larger. Keep other equipment fixed and find
      // the nearest vacant position, preferring the current room.
      if(restore){
        let vacant:Asset|undefined;
        const room=roomAt(a.x,a.z)?.id,step=a.gridSize||DEFAULT_GRID;
        for(const r of [...ROOMS].sort((u,v)=>Number(v.id===room)-Number(u.id===room))){
          const origin=snapPlacement(candidate,a.x,a.z,step),maxRadius=Math.ceil(1100/step);
          for(let radius=0;radius<=maxRadius&&!vacant;radius++){
            const candidates:Asset[]=[];
            for(let dx=-radius;dx<=radius;dx++)for(const dz of radius===0?[0]:[-radius,radius])candidates.push({...origin,x:origin.x+dx*step,z:origin.z+dz*step});
            for(let dz=-radius+1;dz<radius;dz++)for(const dx of [-radius,radius])candidates.push({...origin,x:origin.x+dx*step,z:origin.z+dz*step});
            candidates.sort((u,v)=>Math.hypot(u.x-a.x,u.z-a.z)-Math.hypot(v.x-a.x,v.z-a.z));
            vacant=candidates.find(c=>roomContaining(bounds(c,true))?.id===r.id&&!placementError(c,next));
          }
          if(vacant)break;
        }
        if(vacant){candidate=vacant;moved.push(a.name);}else{pending.push(a.name);continue;}
      }else{pending.push(a.name);continue;}
    }
    next[i]=candidate;changed++;
  }
  return {assets:next,changed,pending,moved};
}
