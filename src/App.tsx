import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Box, Boxes, Plus, Search, ChevronRight, X, RotateCw, Move, Trash2, Copy, Undo2, Redo2, Image, Download, Upload, Check, CheckCheck, Layers2, Footprints, Grid2X2, Eye, EyeOff, Maximize, PanelLeftClose, PanelLeftOpen, Info, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Ruler, MousePointer2, CircleHelp, Pencil } from 'lucide-react';
import Map2D, { type PlanViews } from './Map2D';
import { floorPlanPng } from './exportPng';
import { COLORS, PRESETS, ROOM_HEIGHT, STORAGE_KEY, LEGACY_STORAGE_KEY, GRID_STEPS, DEFAULT_GRID, createAssetId, makeAsset, placementError, snapPlacement, occupiedSize, migrateLegacy, validateImport, reviseCatalogDimensions, type Asset } from './model';
import { FLOOR_AREA, type RoomId } from './floorPlan';
import { photoUrl } from './catalog';
import type { CameraViews } from './Map3D';
import SharedLayoutControls from './SharedLayoutControls';
import type { SharedLayout } from './sharedLayout';
const Map3D = lazy(() => import('./Map3D'));

type History = { assets: Asset[]; past: Asset[][]; future: Asset[][] };
type Draft = {name:string; width:number; depth:number; height:number; color:string};

function loadLayout(): {assets:Asset[];error:string;notice?:string;hasSavedLayout:boolean} {
  try {
    const value=localStorage.getItem(STORAGE_KEY),legacy=localStorage.getItem(LEGACY_STORAGE_KEY);
    const original=value?validateImport(JSON.parse(value)):legacy?migrateLegacy(JSON.parse(legacy)):[];
    const revised=reviseCatalogDimensions(original);
    if(revised.changed){try{if(!localStorage.getItem('labspace.layout.before-footprint-restore'))localStorage.setItem('labspace.layout.before-footprint-restore',JSON.stringify(original));}catch{return {assets:original,error:'치수 보정 전 백업을 저장하지 못해 기존 배치를 유지했습니다.',hasSavedLayout:true};}}
    return {assets:revised.assets,error:'',hasSavedLayout:value!==null||legacy!==null,notice:revised.changed||revised.pending.length?`장비 ${revised.changed}개의 원본 가로·세로와 사진 추정 높이를 반영했습니다.${revised.moved.length?' 복원한 크기에 맞춰 '+revised.moved.join(', ')+'를 가까운 빈 위치로 옮겼습니다.':''}${revised.pending.length?' 복원할 공간이 부족한 '+revised.pending.join(', ')+'는 속성에서 제원을 확인해 주세요.':''}`:''};
  } catch {return {assets:[],error:'저장된 배치를 읽을 수 없습니다. 기존 데이터는 보존했습니다. JSON 파일로 복원할 수 있습니다.',hasSavedLayout:true};}
}
function loadSettings(){
  try{const s=JSON.parse(localStorage.getItem('labspace.settings.v2')??'{}');return {gridSize:GRID_STEPS.includes(s.gridSize)?Number(s.gridSize):DEFAULT_GRID,lights:{big:s.lights?.big!==false,small:s.lights?.small!==false},showModels:s.showModels!==false,showBounds:s.showBounds!==false,moveSpeed:typeof s.moveSpeed==='number'?Math.max(.25,Math.min(4,s.moveSpeed)):1,bigLightColor:s.bigLightColor==='white'?'white' as const:'yellow' as const};}
  catch{return {gridSize:DEFAULT_GRID,lights:{big:true,small:true},showModels:true,showBounds:true,moveSpeed:1,bigLightColor:'yellow' as const};}
}

function download(blob:Blob,name:string){const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}

function DimensionInputs({value,onChange}: {value: Pick<Asset,'width'|'depth'|'height'>;onChange:(field:'width'|'depth'|'height',value:number)=>void}) {
  return <div className="dimension-inputs">{([['width','가로'],['depth','세로'],['height','높이']] as const).map(([field,label])=><label key={field}>{label}<div className="number-field"><input aria-label={label} type="number" min="1" max={field==='height'?ROOM_HEIGHT:1000} step="0.1" value={value[field] || ''} onChange={e=>onChange(field,Number(e.target.value))}/><span>cm</span></div></label>)}</div>;
}

function ColorPicker({value,onChange}:{value:string;onChange:(color:string)=>void}) {
  return <div className="color-picker" aria-label="블록 색상">{COLORS.map((color,i)=><button type="button" key={color} style={{background:color}} className={value===color?'active':''} aria-label={`색상 ${i+1}`} aria-pressed={value===color} onClick={()=>onChange(color)}>{value===color&&<Check size={13}/>}</button>)}<label className="custom-color" title="원하는 색상 선택"><input aria-label="직접 지정 색상" type="color" value={value} onChange={e=>onChange(e.target.value)}/><span>{value.toUpperCase()}</span></label></div>;
}

export default function App(){
  const [initial]=useState(loadLayout);
  const [settings]=useState(loadSettings);
  const [history,setHistory]=useState<History>(()=>({assets:initial.assets,past:[],future:[]}));
  const {assets}=history;
  const [view,setView]=useState<'3d'|'2d'>('3d');
  const [tab,setTab]=useState<'library'|'custom'>('library');
  const [query,setQuery]=useState('');
  const [category,setCategory]=useState<'전체'|'장비'|'가구'>('전체');
  const [selectedId,setSelectedId]=useState<string|null>(null);
  const [ghost,setGhost]=useState<Asset|null>(null);
  const [custom,setCustom]=useState<Draft>({name:'',width:60,depth:60,height:80,color:COLORS[0]});
  const [edit,setEdit]=useState<Asset|null>(null);
  const [message,setMessage]=useState(initial.error||initial.notice||'');
  const [formError,setFormError]=useState('');
  const [grid,setGrid]=useState(true);
  const [labels2d,setLabels2d]=useState(false);
  const [labels3d,setLabels3d]=useState(true);
  const labels=view==='2d'?labels2d:labels3d;
  const setLabels=view==='2d'?setLabels2d:setLabels3d;
  const [interactionMode,setInteractionMode]=useState<'view'|'move'>('view');
  const [placedOpen,setPlacedOpen]=useState(false);
  const [sharedOpen,setSharedOpen]=useState(false);
  const [context,setContext]=useState<{id:string|null;x:number;y:number}|null>(null);
  const [moveSpeed,setMoveSpeed]=useState(settings.moveSpeed);
  const [walls,setWalls]=useState(true);
  const [gridSize,setGridSize]=useState<number>(settings.gridSize);
  const [lights,setLights]=useState(settings.lights);
  const [bigLightColor,setBigLightColor]=useState<'yellow'|'white'>(settings.bigLightColor);
  const [showModels,setShowModels]=useState(settings.showModels);
  const [showBounds,setShowBounds]=useState(settings.showBounds);
  const [inspectorOpen,setInspectorOpen]=useState(false);
  const selectedSnapshot=useRef<Asset|null>(null);
  const [focusRoom,setFocusRoom]=useState<RoomId|'all'>('all');
  const [referenceTab,setReferenceTab]=useState('full_map.png');
  const cameraMemory=useRef<CameraViews>({});
  const planMemory=useRef<PlanViews>({});
  const [walking,setWalking]=useState(false);
  const [walkDirection,setWalkDirection]=useState<string|null>(null);
  const [cameraReset,setCameraReset]=useState(0);
  const [reference,setReference]=useState(false);
  const [help,setHelp]=useState(false);
  const [mobilePanel,setMobilePanel]=useState(false);
  const [saveError,setSaveError]=useState(false);
  const [exporting,setExporting]=useState(false);
  const fileRef=useRef<HTMLInputElement>(null);
  const inspectorRef=useRef<HTMLElement>(null);
  const selected=assets.find(a=>a.id===selectedId)??null;
  const ghostError=ghost?placementError(ghost,assets):null;
  const moving=!!ghost&&assets.some(a=>a.id===ghost.id);
  const hasEdits=!!selected&&!!edit&&JSON.stringify(selected)!==JSON.stringify(edit);
  const sharedLayout=useMemo<SharedLayout>(()=>({version:2,assets,gridSize,lights,bigLightColor}),[assets,gridSize,lights,bigLightColor]);
  const applySharedLayout=useCallback((layout:SharedLayout)=>{
    setHistory({assets:layout.assets,past:[],future:[]});setGridSize(layout.gridSize);setLights(layout.lights);setBigLightColor(layout.bigLightColor);
    setGhost(null);setSelectedId(null);setEdit(null);setFormError('');setContext(null);
  },[]);

  const commit=useCallback((next:Asset[])=>setHistory(prev=>({assets:next,past:[...prev.past,prev.assets].slice(-50),future:[]})),[]);
  const undo=useCallback(()=>{setHistory(prev=>prev.past.length?{assets:prev.past[prev.past.length-1],past:prev.past.slice(0,-1),future:[prev.assets,...prev.future]}:prev);setGhost(null);setSelectedId(null);},[]);
  const redo=useCallback(()=>{setHistory(prev=>prev.future.length?{assets:prev.future[0],past:[...prev.past,prev.assets],future:prev.future.slice(1)}:prev);setGhost(null);setSelectedId(null);},[]);
  const notify=useCallback((text:string)=>setMessage(text),[]);
  useEffect(()=>{if(!message)return;const id=setTimeout(()=>setMessage(''),4000);return()=>clearTimeout(id);},[message]);
  useEffect(()=>{if(initial.error&&assets===initial.assets){setSaveError(true);return;}try{localStorage.setItem(STORAGE_KEY,JSON.stringify(assets));setSaveError(false);}catch{setSaveError(true);}},[assets,initial]);
  useEffect(()=>{try{localStorage.setItem('labspace.settings.v2',JSON.stringify({gridSize,lights,showModels,showBounds,bigLightColor,moveSpeed}));}catch{setSaveError(true);}},[gridSize,lights,showModels,showBounds,bigLightColor,moveSpeed]);
  useEffect(()=>{
    const previous=selectedSnapshot.current;selectedSnapshot.current=selected;
    const colorOnly=previous&&selected&&JSON.stringify({...previous,color:undefined})===JSON.stringify({...selected,color:undefined});
    setEdit(draft=>colorOnly&&draft?.id===selected!.id?{...draft,color:selected!.color}:selected?{...selected}:null);
    if(!colorOnly)setFormError('');
  },[selected]);
  useEffect(()=>{if(selectedId&&!assets.some(a=>a.id===selectedId))setSelectedId(null);},[assets,selectedId]);
  useEffect(()=>{
    if(!reference&&!help&&!placedOpen&&!sharedOpen)return;
    const previous=document.activeElement as HTMLElement|null;
    const trap=(e:KeyboardEvent)=>{
      if(e.key!=='Tab')return;
      const modal=document.querySelector('[role="dialog"]');
      const nodes=Array.from(modal?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),summary,[tabindex="0"]')??[]).filter(node=>node.getClientRects().length>0&&(!node.closest('details:not([open])')||node.tagName==='SUMMARY'));
      if(!nodes.length)return;
      const first=nodes[0],last=nodes[nodes.length-1];
      if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
      else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
    };
    document.addEventListener('keydown',trap);return()=>{document.removeEventListener('keydown',trap);previous?.focus({preventScroll:true});};
  },[reference,help,placedOpen,sharedOpen]);

  const hover=useCallback((x:number,z:number)=>setGhost(prev=>{
    if(!prev)return null;const next=snapPlacement(prev,x,z,gridSize);
    return prev.x===next.x&&prev.z===next.z&&prev.gridSize===gridSize?prev:next;
  }),[gridSize]);
  const place=useCallback((x:number,z:number)=>{
    if(!ghost)return;
    const next=snapPlacement(ghost,x,z,gridSize);
    const error=placementError(next,assets);
    if(error){notify(error);return;}
    const isMoving=assets.some(a=>a.id===next.id);
    commit(isMoving?assets.map(a=>a.id===next.id?next:a):[...assets,next]);
    setGhost(null);setSelectedId(next.id);notify(isMoving?'블록을 이동했습니다.':`${next.name} 블록을 설치했습니다.`);
  },[ghost,gridSize,assets,commit,notify]);
  const startPlacing=(asset:Asset)=>{setInspectorOpen(true);setGhost(snapPlacement(asset,asset.x,asset.z,gridSize));setSelectedId(null);setFormError('');setMobilePanel(false);};
  const selectAsset=useCallback((id:string|null)=>{
    setInspectorOpen(!!id);setGhost(null);setSelectedId(id);setMobilePanel(false);
  },[]);
  const editAsset=useCallback((id:string)=>{
    const asset=assets.find(a=>a.id===id);if(!asset)return;
    selectAsset(id);setEdit({...asset});setFormError('');
    requestAnimationFrame(()=>{
      if(window.matchMedia('(max-width: 760px)').matches)inspectorRef.current?.scrollIntoView({block:'start'});
      const content=inspectorRef.current?.querySelector('.inspector-content');
      if(content)content.scrollTop=0;
      inspectorRef.current?.querySelector<HTMLInputElement>('[aria-label="선택한 블록 이름"]')?.focus({preventScroll:true});
    });
  },[assets,selectAsset]);
  const removeSelected=useCallback(()=>{if(!selectedId)return;commit(assets.filter(a=>a.id!==selectedId));setSelectedId(null);notify('블록을 삭제했습니다. 실행 취소로 복원할 수 있습니다.');},[assets,selectedId,commit,notify]);
  const rotate=useCallback(()=>{
    if(ghost){setGhost(snapPlacement({...ghost,rotation:(ghost.rotation+90)%360},ghost.x,ghost.z,gridSize));return;}
    if(!selected)return;const next=snapPlacement({...selected,rotation:(selected.rotation+90)%360},selected.x,selected.z,gridSize);const error=placementError(next,assets);
    if(error){notify(error);return;}commit(assets.map(a=>a.id===next.id?next:a));
  },[ghost,selected,assets,commit,notify,gridSize]);
  useEffect(()=>{
    const onKey=(e:KeyboardEvent)=>{
      if((e.target as HTMLElement)?.closest('input,textarea,select'))return;
      if(e.key==='Escape'){if(sharedOpen){setSharedOpen(false);return;}setGhost(null);setSelectedId(null);setReference(false);setHelp(false);setMobilePanel(false);setPlacedOpen(false);setContext(null);setWalking(false);return;}
      if(reference||help||placedOpen||sharedOpen||context)return;
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();e.shiftKey?redo():undo();}
      else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'){e.preventDefault();redo();}
      else if(e.key.toLowerCase()==='r'){e.preventDefault();rotate();}
      else if((e.key==='Delete'||e.key==='Backspace')&&!ghost){e.preventDefault();removeSelected();}
    };
    window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);
  },[rotate,removeSelected,ghost,undo,redo,reference,help,placedOpen,sharedOpen,context]);

  const createCustom=(e:React.FormEvent)=>{
    e.preventDefault();
    if(!custom.name.trim()){setFormError('블록 이름을 입력해 주세요.');return;}
    if(![custom.width,custom.depth,custom.height].every(n=>Number.isFinite(n)&&n>0&&n<=1000)||custom.height>ROOM_HEIGHT){setFormError(`크기는 양수, 높이는 ${ROOM_HEIGHT}cm 이하로 입력해 주세요.`);return;}
    startPlacing(makeAsset({...custom,name:custom.name.trim()},focusRoom==='small'?'small':'big',gridSize));
  };
  const applyEdit=()=>{
    if(!edit)return;const next=snapPlacement({...edit,name:edit.name.trim()},edit.x,edit.z,gridSize);const error=placementError(next,assets);
    if(error){setFormError(error);return;}commit(assets.map(a=>a.id===next.id?next:a));setFormError('');notify('수정 내용을 저장했습니다.');
  };
  const exportLayout=()=>{download(new Blob([JSON.stringify({version:2,assets,gridSize,lights,showModels,showBounds,bigLightColor,moveSpeed},null,2)],{type:'application/json'}),'labspace-layout.json');notify('배치 파일을 저장했습니다.');};
  const importLayout=async(e:ChangeEvent<HTMLInputElement>)=>{
    const file=e.target.files?.[0];if(!file)return;
    try{if(file.size>2*1024*1024)throw new Error('2MB 이하의 배치 파일을 선택해 주세요.');const value=JSON.parse(await file.text());if(![1,2].includes(value.version))throw new Error('지원하지 않는 배치 파일 버전입니다.');const imported=value.version===1?migrateLegacy(value.assets):validateImport(value.assets);const revision=reviseCatalogDimensions(imported);commit(revision.assets);if(GRID_STEPS.includes(value.gridSize))setGridSize(value.gridSize);if(typeof value.lights?.big==='boolean'&&typeof value.lights?.small==='boolean')setLights(value.lights);if(typeof value.showModels==='boolean')setShowModels(value.showModels);if(typeof value.showBounds==='boolean')setShowBounds(value.showBounds);if(['yellow','white'].includes(value.bigLightColor))setBigLightColor(value.bigLightColor);if(typeof value.moveSpeed==='number'&&Number.isFinite(value.moveSpeed))setMoveSpeed(Math.max(.25,Math.min(4,value.moveSpeed)));setGhost(null);setSelectedId(null);notify(revision.changed?'배치 파일을 불러오고 원본 가로·세로와 사진 추정 높이를 복원했습니다.'+(revision.moved.length?' 크기가 커진 장비는 가까운 빈 곳에 배치했습니다.':''):'배치 파일을 불러왔습니다.');}
    catch(error){notify(error instanceof Error?error.message:'파일을 불러올 수 없습니다.');}finally{e.target.value='';}
  };
  const exportPng=async()=>{
    if(exporting)return;setExporting(true);setView('2d');setGhost(null);
    try{
      await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
      const svg=document.getElementById('floor-plan') as SVGSVGElement|null;if(!svg)throw new Error('도면을 준비하지 못했습니다.');
      download(await floorPlanPng(svg),'labspace-floor-plan.png');notify('화면과 같은 글꼴로 2D 도면을 저장했습니다.');
    }catch(error){notify(error instanceof Error?error.message:'도면 이미지를 저장할 수 없습니다.');}finally{setExporting(false);}
  };
  const openContext=useCallback((id:string|null,x:number,y:number)=>{setGhost(null);setSelectedId(id);setContext({id,x:Math.max(8,Math.min(x,window.innerWidth-248)),y:Math.max(8,Math.min(y,window.innerHeight-360))});},[]);
  const moveStart=useCallback((id:string)=>{const asset=assets.find(a=>a.id===id);if(asset){setSelectedId(id);setGhost({...asset});}},[assets]);
  const moveEnd=useCallback((id:string,x:number,z:number)=>{const asset=assets.find(a=>a.id===id);if(!asset)return;const next=snapPlacement(asset,x,z,gridSize),error=placementError(next,assets);setGhost(null);setSelectedId(id);setInspectorOpen(true);if(error){notify(error);return;}commit(assets.map(a=>a.id===id?next:a));},[assets,gridSize,commit,notify]);
  useEffect(()=>{if(!context)return;const dismiss=(e:PointerEvent)=>{if(!(e.target as Element).closest('.asset-context-menu'))setContext(null);};const key=(e:KeyboardEvent)=>{const menu=document.querySelector<HTMLElement>('.asset-context-menu');if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();setContext(null);}else if(e.key==='Tab'){setContext(null);}else if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();e.stopImmediatePropagation();const items=Array.from(menu?.querySelectorAll<HTMLElement>('[role="menuitem"]')??[]);const index=items.indexOf(document.activeElement as HTMLElement);items[(index+(e.key==='ArrowDown'?1:items.length-1))%items.length]?.focus();}};document.addEventListener('pointerdown',dismiss,true);window.addEventListener('keydown',key,true);document.querySelector<HTMLElement>('.asset-context-menu [role="menuitem"]')?.focus({preventScroll:true});return()=>{document.removeEventListener('pointerdown',dismiss,true);window.removeEventListener('keydown',key,true);};},[context]);
  const changeMode=(mode:'view'|'move')=>{setInteractionMode(mode);setGhost(null);setContext(null);};
  const mapProps={assets,selectedId,ghost,error:ghostError,onSelect:selectAsset,onEdit:editAsset,onHover:hover,onPlace:place,labels,grid,gridSize,focusRoom,interactionMode,onContext:openContext,onMoveStart:moveStart,onMoveEnd:moveEnd};
  const filteredPresets=PRESETS.filter(p=>(category==='전체'||p.category===category)&&p.name.toLowerCase().includes(query.toLowerCase()));
  const inspectorAsset=ghost??edit;
  const matchingPresets=PRESETS.filter(p=>p.modelKey===inspectorAsset?.modelKey);
  const inspectorPreset=matchingPresets.find(p=>p.name===inspectorAsset?.name)??(matchingPresets.length===1?matchingPresets[0]:undefined);
  const updateInspector=(patch:Partial<Asset>)=>{if(ghost){const next={...ghost,...patch};setGhost(snapPlacement(next,next.x,next.z,gridSize));}else if(edit)setEdit({...edit,...patch});};

  return <div className="app-shell">
    <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={importLayout}/>
    <main className="workspace">
      <aside className={`asset-panel ${mobilePanel?'mobile-open':''}`} aria-label="장비 라이브러리">
        <div className="panel-title"><h2><Boxes size={17}/>블록 라이브러리</h2><button className="icon-button mobile-panel-close" aria-label="라이브러리 닫기" onClick={()=>setMobilePanel(false)}><X size={18}/></button><span className="count-pill">{PRESETS.length}</span></div>
        <div className="panel-tabs"><button className={tab==='library'?'active':''} onClick={()=>{setTab('library');setFormError('');}}>장비 · 가구</button><button className={tab==='custom'?'active':''} onClick={()=>{setTab('custom');setFormError('');}}><Plus size={14}/>직접 만들기</button></div>
        {tab==='library'?<>
          <div className="library-tools"><div className="search-field"><Search size={15}/><input aria-label="장비 검색" placeholder="장비 이름 검색" value={query} onChange={e=>setQuery(e.target.value)}/>{query&&<button aria-label="검색 지우기" onClick={()=>setQuery('')}><X size={13}/></button>}</div><div className="category-pills">{(['전체','장비','가구'] as const).map(c=><button key={c} className={category===c?'active':''} onClick={()=>setCategory(c)}>{c}</button>)}</div></div>
          <div className="asset-library">{filteredPresets.map((preset,i)=><button className={`asset-card ${ghost?.name===preset.name?'asset-card-active':''}`} key={preset.name} onClick={()=>startPlacing(makeAsset(preset,focusRoom==='all'?(preset.preferredRoom??'big'):focusRoom,gridSize))} aria-label={`${preset.name} 설치`}><span className="asset-cube" style={{color:preset.color,background:`${preset.color}14`}}>{preset.photo!==undefined?<img src={photoUrl(preset.photo)} alt="" loading="lazy"/>:<Box size={26} strokeWidth={1.3}/>}</span><span className="asset-card-copy"><span className="asset-card-name">{preset.name}</span><span className="asset-card-size">{preset.width} × {preset.depth} × {preset.height}<span> cm</span></span></span><span className="asset-add"><Plus size={15}/></span><span className="asset-order">{String(i+1).padStart(2,'0')}</span></button>)}{!filteredPresets.length&&<div className="library-empty">검색한 장비가 없습니다.</div>}</div>
          <div className="library-note"><Info size={14}/><p>가로·세로는 제공 자료를 유지합니다. 높이는 제공된 가로·세로와 사진 비율로 추정했습니다. <a href="/equipment-dimensions.html" target="_blank" rel="noreferrer">치수 기준 전체 보기 ↗</a></p></div>
        </>:<form className="custom-form" onSubmit={createCustom}>
          <div className="custom-intro"><span className="custom-cube"><Box size={35} strokeWidth={1.2}/></span><h3>크기대로, 새로운 블록</h3><p>이름과 실제 크기를 입력해 주세요.</p></div>
          <label className="field-label">블록 이름<input className="text-input" aria-label="블록 이름" placeholder="예: 레이저 측정기" maxLength={80} value={custom.name} onChange={e=>setCustom({...custom,name:e.target.value})}/></label>
          <DimensionInputs value={custom} onChange={(field,value)=>setCustom({...custom,[field]:value})}/>
          <label className="field-label color-label">블록 색상</label><ColorPicker value={custom.color} onChange={color=>setCustom({...custom,color})}/>
          {formError&&<p className="form-error" role="alert">{formError}</p>}
          <button className="button primary create-button" type="submit"><Plus size={16}/>블록 만들고 배치</button><p className="form-note">크기는 cm 단위 · 실험실 높이 {ROOM_HEIGHT} cm</p>
        </form>}

      </aside>
      <section className={`map-panel ${ghost?'placement-mode':''}`} aria-label="공간 편집기">
        <div className="map-toolbar">
          <div className="map-view-toggle" role="group" aria-label="맵 보기 방식"><button aria-label="3D 공간" className={view==='3d'?'active':''} onClick={()=>setView('3d')}><Box size={15}/>3D</button><button aria-label="2D 도면" className={view==='2d'?'active':''} onClick={()=>setView('2d')}><Layers2 size={15}/>2D</button></div>
          <div className="interaction-modes" role="group" aria-label="조작 모드"><button aria-label="관전 모드" className={interactionMode==='view'?'active':''} aria-pressed={interactionMode==='view'} onClick={()=>changeMode('view')}><Eye size={14}/>관전</button><button aria-label="이동 모드" className={interactionMode==='move'?'active':''} aria-pressed={interactionMode==='move'} onClick={()=>changeMode('move')}><Move size={14}/>이동</button></div>
          <button className={`button walk-button ${walking?'active':''}`} disabled={view!=='3d'} onClick={()=>{setWalking(!walking);setWalkDirection(null);}}><Footprints size={15}/><span>{walking?'전체 보기':'내부 탐색'}</span></button>
          <div className="map-toolbar-actions">
            <button className="icon-button" title="실행 취소 (Ctrl+Z)" aria-label="실행 취소" disabled={!history.past.length} onClick={undo}><Undo2 size={16}/></button><button className="icon-button" title="다시 실행 (Ctrl+Shift+Z)" aria-label="다시 실행" disabled={!history.future.length} onClick={redo}><Redo2 size={16}/></button>
            <button className="button quiet installed-toggle" onClick={()=>setPlacedOpen(true)}><Layers2 size={14}/>설치 목록 <b>{assets.length}</b></button>
            <div className="file-actions" role="group" aria-label="파일 및 도움말">
              <SharedLayoutControls layout={sharedLayout} hasSavedLayout={initial.hasSavedLayout} busy={!!ghost||hasEdits||!!context||(!!initial.error&&assets===initial.assets)} open={sharedOpen} onOpen={setSharedOpen} onLoad={applySharedLayout} onNotify={notify}/>
              <button className="icon-button" aria-label="불러오기" title="배치 불러오기" onClick={()=>fileRef.current?.click()}><Upload size={16}/></button><button className="icon-button" aria-label="배치 저장" title="배치 저장" onClick={exportLayout}><Download size={16}/></button><button className="icon-button" aria-label="도면 PNG" title="도면 PNG 저장" onClick={exportPng} disabled={exporting}><Image size={16}/></button>
              <button className="icon-button" aria-label="원본 도면" title={`원본 도면 · ${FLOOR_AREA.toFixed(1)}m² · 천장 ${ROOM_HEIGHT}cm`} onClick={()=>setReference(true)}><Ruler size={16}/></button><button className="icon-button" title="사용 안내" aria-label="사용 안내" onClick={()=>setHelp(true)}><CircleHelp size={16}/></button>
            </div>
          </div>
        </div>
        <div className="environment-bar">
          <div className="room-tabs" aria-label="공간 선택">{([['all','전체'],['big','큰방'],['small','작은방']] as const).map(([id,name])=><button key={id} className={focusRoom===id?'active':''} onClick={()=>setFocusRoom(id)}>{name}</button>)}</div>
          {([['yellow','황색'],['white','백색']] as const).map(([color,name])=>{const on=lights.big&&bigLightColor===color;return <button key={color} className={`light-control ${color==='yellow'?'yellow':''} ${on?'on':''}`} aria-pressed={on} onClick={()=>{setBigLightColor(color);setLights(v=>({...v,big:!on}));}}><span/>큰방 {name}등 {on?'ON':'OFF'}</button>;})}
          <button className={`light-control ${lights.small?'on':''}`} aria-pressed={lights.small} onClick={()=>setLights(v=>({...v,small:!v.small}))}><span/>작은방 백색등 {lights.small?'ON':'OFF'}</button>
          <label className="model-master"><input aria-label="전체 실물 모양" type="checkbox" checked={showModels} onChange={e=>setShowModels(e.target.checked)}/>실물 모양</label>
          <label className="model-master" title="3D 실물 모델을 감싸는 크기 박스"><input aria-label="반투명 박스 표시" type="checkbox" checked={showBounds} onChange={e=>setShowBounds(e.target.checked)}/>반투명 박스</label>
        </div>

        <div className="viewport">
          {view==='2d'?<Map2D key={`${interactionMode}:${focusRoom}`} {...mapProps} navigationMemory={planMemory}/>:<Suspense fallback={<div className="canvas-fallback">실험실 공간을 준비하고 있습니다…</div>}><Map3D {...mapProps} walking={walking} moveSpeed={moveSpeed} navigationEnabled={!reference&&!help&&!mobilePanel&&!placedOpen&&!sharedOpen&&!context} walls={walls} cameraReset={cameraReset} walkDirection={walkDirection} cameraMemory={cameraMemory} lights={lights} bigLightColor={bigLightColor} showModels={showModels} showBounds={showBounds}/></Suspense>}

          {!ghost&&assets.length===0&&<div className="empty-map-hint"><MousePointer2 size={16}/><span>왼쪽에서 장비를 선택하거나, 나만의 블록을 만들어 보세요.</span></div>}
          <div className="view-controls"><button className={`icon-button ${grid?'active':''}`} aria-label="격자 표시" aria-pressed={grid} title="격자 표시" onClick={()=>setGrid(!grid)}><Grid2X2 size={17}/></button><button className={`icon-button ${labels?'active':''}`} aria-label="이름 표시" aria-pressed={labels} title="이름 표시" onClick={()=>setLabels(!labels)}>{labels?<Eye size={17}/>:<EyeOff size={17}/>}</button>{view==='3d'&&<><button className={`icon-button ${walls?'active':''}`} aria-label="벽 표시" aria-pressed={walls} title="벽 표시" disabled={walking} onClick={()=>setWalls(!walls)}><PanelLeftClose size={17}/></button><span/><button className="icon-button" aria-label="시점 초기화" title="시점 초기화" onClick={()=>setCameraReset(n=>n+1)}><Maximize size={17}/></button></>}</div>
          <div className="orientation"><span>N</span><div><span/><span/></div><b>{view==='3d'?'Y':'Z'}</b></div>
          {walking&&view==='3d'&&<><div className="walk-crosshair"/><div className="walk-controls" aria-label="탐색 이동">{[['forward',ArrowUp,'앞으로'],['left',ArrowLeft,'왼쪽으로'],['back',ArrowDown,'뒤로'],['right',ArrowRight,'오른쪽으로']].map(([direction,Icon,label])=>{const DirectionIcon=Icon as typeof ArrowUp;return <button key={String(direction)} aria-label={String(label)} className={`direction-${direction}`} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);setWalkDirection(String(direction));}} onPointerUp={()=>setWalkDirection(null)} onPointerCancel={()=>setWalkDirection(null)}><DirectionIcon size={17}/></button>;})}</div></>}
          <button className="mobile-library-toggle button" onClick={()=>setMobilePanel(true)}><PanelLeftOpen size={17}/>블록 라이브러리</button>
        </div>
        <div className="map-footer">
        <div className="map-status">{ghost?<div className={`placement-strip ${ghostError?'invalid':''}`}><span className="placement-dot"/><div><strong>{moving?'블록 이동':'블록 배치'}<span>{ghost.name}</span></strong><p>{ghostError??'원하는 위치에 놓으세요. R 회전 · Esc 취소'}</p></div><button className="icon-button" aria-label="배치 취소" title="배치 취소 (Esc)" onClick={()=>setGhost(null)}><X size={17}/></button></div>:<span><MousePointer2 size={12}/>{view==='2d'?'빈 곳 끌기: 화면 이동 · 휠: 확대 · 우클릭: 장비 메뉴':walking?'WASD · 방향키: 이동 · 우클릭 끌기: 시야':'좌클릭 끌기: 이동 · 우클릭 끌기: 시야 · 방향키: 이동'}</span>}</div>
          <div className="map-settings" role="group" aria-label="지도 설정">
            <label className="grid-step-label">칸 크기<select aria-label="배치 격자 크기" value={gridSize} onChange={e=>setGridSize(Number(e.target.value))}>{GRID_STEPS.map(n=><option key={n} value={n}>{n} cm</option>)}</select></label>
            <label className="speed-control">이동 속도<input aria-label="카메라 이동 속도" type="range" min="0.25" max="4" step="0.25" value={moveSpeed} onChange={e=>setMoveSpeed(Number(e.target.value))}/><span>{moveSpeed}×</span></label>
            <span className={`save-indicator ${saveError?'save-failed':''}`} title={saveError?'자동 저장 실패 · 배치 저장을 눌러 파일로 보관하세요':'이 브라우저에 자동 저장'} aria-label={saveError?'자동 저장 실패':'자동 저장'}><CheckCheck size={15}/></span>
          </div>
        </div>
      </section>
      <aside ref={inspectorRef} className="inspector-panel" hidden={!inspectorOpen||!inspectorAsset} aria-label="블록 속성">
        <div className="panel-title"><h2><Ruler size={16}/>{ghost?'배치할 블록':selected?'설치된 블록 수정':'블록 속성'}</h2>{selected&&<button className="icon-button" aria-label="선택 해제" onClick={()=>setSelectedId(null)}><X size={15}/></button>}</div>
        {inspectorAsset?<>
          <div className="inspector-content">
            <div className="inspector-color"><h3>박스 색상 <span>{ghost?'배치 시 저장':'즉시 저장'}</span></h3><ColorPicker value={inspectorAsset.color} onChange={color=>{if(ghost)setGhost({...ghost,color});else if(selected)commit(assets.map(a=>a.id===selected.id?{...a,color}:a));}}/></div>
            <div className="selected-preview" style={{background:`${inspectorAsset.color}10`}}>{inspectorPreset?.photo!==undefined?<img src={photoUrl(inspectorPreset.photo)} alt={`${inspectorAsset.name} 참고 사진`}/>:<Box size={58} strokeWidth={1} style={{color:inspectorAsset.color}}/>}<span>{ghost?(moving?'이동 중':'배치 미리보기'):'설치된 블록'}</span></div>
            {inspectorAsset.modelKey&&<div className="model-settings"><label className="toggle-label"><span>이 장비의 실물 모양</span><input aria-label="이 장비의 실물 모양" type="checkbox" checked={inspectorAsset.showModel!==false} onChange={e=>updateInspector({showModel:e.target.checked})}/><span className="toggle-switch"/></label>{!showModels&&<p>전체 실물 모양이 꺼져 있습니다.</p>}{inspectorPreset&&<p>{inspectorPreset.manufacturer}{inspectorPreset.page?` · PDF ${inspectorPreset.page}쪽`:''}<br/>{inspectorPreset.heightNote}</p>}</div>}
            {inspectorPreset&&<div className="dimension-review"><strong>{inspectorPreset.dimensionStatus}</strong>{inspectorPreset.dimensionSources?.map(source=><a key={source.url} href={source.url} target="_blank" rel="noreferrer">{source.title} ↗</a>)}{!inspectorAsset.modelKey&&<p>{inspectorPreset.heightNote}</p>}<button className="button quiet" disabled={inspectorAsset.height===inspectorPreset.height} onClick={()=>updateInspector({height:inspectorPreset.height})}>사진 기준 높이 적용</button></div>}
            <label className="field-label">블록 이름<input className="text-input" aria-label="선택한 블록 이름" maxLength={80} value={inspectorAsset.name} onChange={e=>updateInspector({name:e.target.value})}/></label>
            <div className="inspector-section"><h3>크기</h3><DimensionInputs value={inspectorAsset} onChange={(field,value)=>updateInspector({[field]:value})}/></div>
            <p className="cell-info">점유 {occupiedSize({...inspectorAsset,gridSize}).width/gridSize} × {occupiedSize({...inspectorAsset,gridSize}).depth/gridSize}칸 · 한 칸 {gridSize}cm</p>
            {inspectorPreset?.utility&&<p className="equipment-note">{inspectorPreset.utility}</p>}
            <div className="inspector-section"><h3>위치 <span>블록 중심 기준</span></h3><div className="dimension-inputs">{([['x','X'],['z','Z'],['elevation','바닥 높이']] as const).map(([field,label])=><label key={field}>{label}<div className="number-field"><input aria-label={`위치 ${label}`} type="number" step="1" value={inspectorAsset[field]} onChange={e=>ghost?setGhost({...ghost,[field]:Number(e.target.value)}):updateInspector({[field]:Number(e.target.value)})} onBlur={()=>{if(ghost)setGhost(snapPlacement(ghost,ghost.x,ghost.z,gridSize));}}/><span>cm</span></div></label>)}</div><p className="position-note">X: 오른쪽 · Z: 아래쪽 · 원점: 실험실 좌상단<br/>바닥 높이를 작업대 높이로 설정하면 위에 올릴 수 있습니다.</p></div>
            <div className="inspector-section rotation-section"><h3>회전</h3><div className="rotation-control"><span>{inspectorAsset.rotation}°</span><button className="button quiet" onClick={()=>updateInspector({rotation:(inspectorAsset.rotation+90)%360})}><RotateCw size={14}/>90° 회전</button></div></div>
          </div>
          <div className="inspector-actions">
            {formError&&<p className="form-error" role="alert">{formError}</p>}
            {ghost?<>
              <button className="button primary inspector-apply" disabled={!!ghostError} onClick={()=>place(ghost.x,ghost.z)}><Check size={15}/>이 위치에 설치</button>
              <button className="button secondary inspector-apply" onClick={()=>setGhost(null)}>배치 취소</button>
            </>:<>
              <p className="edit-state">{hasEdits?'수정한 내용이 있습니다. 저장해 반영하세요.':'이름·크기·위치·회전·색상을 수정할 수 있습니다.'}</p>
              <div className="edit-save-actions"><button className="button primary" disabled={!hasEdits} onClick={applyEdit}><Check size={15}/>수정 저장</button><button className="button secondary" disabled={!hasEdits&&!formError} onClick={()=>{setEdit({...selected!});setFormError('');}}>취소</button></div>
              <div className="selection-actions"><button className="button secondary" onClick={()=>startPlacing({...selected!})}><Move size={14}/>이동</button><button className="button secondary" onClick={()=>startPlacing({...selected!,id:createAssetId()})}><Copy size={14}/>복제</button><button className="button delete-button" title="블록 삭제" aria-label="블록 삭제" onClick={removeSelected}><Trash2 size={15}/></button></div>
            </>}
          </div>
        </>:null}
      </aside>
    </main>
    {message&&<div className="toast" role="status"><Info size={17}/>{message}<button aria-label="알림 닫기" onClick={()=>setMessage('')}><X size={15}/></button></div>}
    {(reference||help)&&<div className="modal-backdrop" onClick={()=>{setReference(false);setHelp(false);}}><section className={`modal ${reference?'reference-modal':''}`} role="dialog" aria-modal="true" aria-labelledby="modal-title" onClick={e=>e.stopPropagation()}><div className="modal-heading"><h2 id="modal-title">{reference?'실험실 원본 도면':'공간 설계 사용 안내'}</h2><button className="icon-button" aria-label="닫기" autoFocus onClick={()=>{setReference(false);setHelp(false);}}><X size={20}/></button></div>{reference?<><div className="reference-tabs">{[['full_map.png','전체 도면'],['small_room_2dmap.png','작은방 도면'],['big_room_image.jpg','큰방 사진'],['small_room_image.jpg','작은방 사진']].map(([file,title])=><button key={file} className={referenceTab===file?'active':''} onClick={()=>setReferenceTab(file)}>{title}</button>)}<a href="/refs/equipment_list.pdf" target="_blank" rel="noreferrer">장비 PDF ↗</a></div><img src={`/refs/${referenceTab}`} alt="선택한 실험실 참고 자료"/><p>전체 도면의 큰방·작은방을 빈 공간으로 구성했습니다. 작은방 도면은 전체 도면에 맞춰 90° 회전해 반영했으며 연결문은 닫힌 모습으로 표시되며 탐색 중 통과할 수 있습니다. 자료 간 치수 합계 차이(약 9cm)는 단차로 반영한 개략 모델입니다. 장비 높이·세부 구조는 추정이므로 실제 설치 전 확인해 주세요.</p></>:<div className="help-content"><ol><li><strong>장비를 고르거나 직접 만들기</strong><p>왼쪽 목록에서 장비를 선택하세요. 직접 만들기에서 이름, 가로, 세로, 높이를 입력할 수도 있습니다.</p></li><li><strong>바닥을 클릭해 설치</strong><p>미리보기 블록을 원하는 곳에 놓으세요. 빨간 블록은 다른 장비와 겹치거나 공간을 벗어난 상태입니다. R 키로 회전할 수 있습니다.</p></li><li><strong>2D와 3D로 확인</strong><p>2D에서는 빈 곳을 끌면 도면이 이동하고 휠로 확대·축소합니다. 이름은 기본적으로 숨겨지고 장비에 마우스를 올리면 자세한 정보가 표시됩니다. 3D에서는 문을 통과해 두 방을 탐색할 수 있습니다. 3D 전체 보기에서 좌·우클릭을 누른 채 WASD로 이동하거나 방향키만으로 이동할 수 있습니다. 좌클릭 드래그는 카메라를 이동하고 우클릭 드래그는 제자리에서 시선을 바꾸며, 휠은 시선 방향으로 전진·후진합니다. Shift+드래그 또는 가운데 버튼은 화면을 평행 이동하고, 우클릭+Q/E는 위아래로 이동합니다. 내부 탐색에서는 WASD·방향키·화면 화살표로 이동하고 우클릭 드래그로 시선을 바꿉니다. 좌클릭·가운데 버튼 드래그와 휠 이동은 꺼져 있습니다. 관전·이동·내부 탐색 및 방별 시점과 2D 확대·이동 상태를 따로 기억합니다. 초기화는 현재 화면에만 적용됩니다. 블록은 클릭해서 선택하거나 더블클릭해 수정합니다. 전체 보기의 이동 모드에서는 장비를 직접 끌어서 배치하고, 우클릭 메뉴로 이동·회전·복제·색상·삭제를 실행할 수 있습니다. 지도 아래 설정에서 이동 속도와 칸 크기를 조절합니다. 설치한 장비를 선택하면 속성 맨 위에서 박스 색상을 즉시 변경할 수 있습니다.</p></li><li><strong>배치를 보관하기</strong><p>변경 사항은 이 브라우저에 자동으로 저장됩니다. 상단 공용 저장을 누르면 같은 사이트의 모든 접속자가 배치를 공유합니다. 공용 배치 관리에서 연결 상태와 최신 배치를 확인할 수 있습니다. 배치 저장으로 JSON 파일을 내려받고, 불러오기로 복원할 수 있습니다. 불러오기는 현재 배치를 교체하며 실행 취소가 가능합니다. 도면 PNG로 이미지를 저장할 수 있습니다.</p></li></ol><p className="help-note">실물 모양을 전체 또는 장비별로 켜고 끌 수 있습니다. 실물 모양을 끄면 불투명 블록으로 표시되며, 이름표는 선택하거나 마우스를 올리면 거리에 관계없이 같은 화면 크기로 표시됩니다. 반투명 박스 토글로 실물 모델의 크기 박스를 켜고 끌 수 있고, 2D에서도 반투명 바닥 면적이 표시됩니다. 점선은 칸 단위 점유 면적입니다. 작업대 위에는 바닥 높이를 작업대 높이로 설정해 장비를 놓으세요.</p></div>}</section></div>}
    {placedOpen&&<div className="modal-backdrop" onClick={()=>setPlacedOpen(false)}><section className="modal installed-modal" role="dialog" aria-modal="true" aria-label="설치된 블록 목록" onClick={e=>e.stopPropagation()}><div className="modal-heading"><h2>설치된 블록 목록 · {assets.length}</h2><button className="icon-button" aria-label="목록 닫기" autoFocus onClick={()=>setPlacedOpen(false)}><X size={18}/></button></div>        <div className="placed-section"><div className="placed-heading"><h3><Layers2 size={15}/>설치된 블록</h3><span>{assets.length}</span></div>{assets.length===0?<div className="placed-empty">아직 설치된 블록이 없습니다.<br/>위의 장비를 선택해 배치해 보세요.</div>:<div className="placed-list">{assets.map(a=><div key={a.id} className={`placed-row ${selectedId===a.id?'active':''}`}><button className="placed-select" onClick={()=>{selectAsset(a.id);setPlacedOpen(false);}}><span style={{background:a.color}}/>{a.name}<ChevronRight size={12}/></button><button className="icon-button placed-edit" aria-label={`${a.name} 수정`} title="블록 수정" onClick={()=>{editAsset(a.id);setPlacedOpen(false);}}><Pencil size={13}/></button></div>)}</div>}</div></section></div>}
    {context&&<div className="asset-context-menu" role="menu" aria-label="블록 메뉴" style={{left:context.x,top:context.y}} onContextMenu={e=>e.preventDefault()}><strong>{selected?.name??'실험실'}</strong>{selected?<>
      <button role="menuitem" onClick={()=>{startPlacing({...selected});setContext(null);}}><Move size={15}/>이동</button>
      <button role="menuitem" onClick={()=>{editAsset(selected.id);setContext(null);}}><Pencil size={15}/>속성 수정</button>
      <button role="menuitem" onClick={()=>{rotate();setContext(null);}}><RotateCw size={15}/>90° 회전</button>
      <button role="menuitem" onClick={()=>{startPlacing({...selected,id:createAssetId()});setContext(null);}}><Copy size={15}/>복제</button>
      {selected.modelKey&&<button role="menuitem" onClick={()=>{commit(assets.map(a=>a.id===selected.id?{...a,showModel:a.showModel===false}:a));setContext(null);}}><Box size={15}/>실물 모양 {selected.showModel===false?'켜기':'끄기'}</button>}
      <label className="context-color">블록 색상<input aria-label="메뉴 블록 색상" type="color" value={selected.color} onChange={e=>commit(assets.map(a=>a.id===selected.id?{...a,color:e.target.value}:a))}/></label>
      <button role="menuitem" className="danger" onClick={()=>{removeSelected();setContext(null);}}><Trash2 size={15}/>삭제</button>
    </>:<><button role="menuitem" onClick={()=>changeMode('view')}><Eye size={15}/>관전 모드</button><button role="menuitem" onClick={()=>changeMode('move')}><Move size={15}/>이동 모드</button><button role="menuitem" onClick={()=>{setPlacedOpen(true);setContext(null);}}><Layers2 size={15}/>설치 목록</button></>}</div>}
    {mobilePanel&&<div className="mobile-panel-backdrop" onClick={()=>setMobilePanel(false)}/>}
  </div>;
}
