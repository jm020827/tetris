import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Box, Boxes, Plus, Search, ChevronRight, ChevronDown, X, RotateCw, Move, Trash2, Copy, Undo2, Redo2, Image, Download, Upload, Check, CheckCheck, Layers2, Footprints, Grid2X2, Eye, EyeOff, Maximize, PanelLeftClose, PanelLeftOpen, Info, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Ruler, MousePointer2, Square, CircleHelp, Pencil } from 'lucide-react';
import Map2D from './Map2D';
import { COLORS, MAIN_ROOM, PRESETS, ROOM_HEIGHT, STORAGE_KEY, createAssetId, makeAsset, placementError, snap, validateImport, type Asset } from './model';
const Map3D = lazy(() => import('./Map3D'));

type History = { assets: Asset[]; past: Asset[][]; future: Asset[][] };
type Draft = {name:string; width:number; depth:number; height:number; color:string};

function loadLayout(): Asset[] {
  try { const value=localStorage.getItem(STORAGE_KEY);return value?validateImport(JSON.parse(value)):[]; }
  catch {return [];}
}

function download(blob:Blob,name:string){const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}

function DimensionInputs({value,onChange}: {value: Pick<Asset,'width'|'depth'|'height'>;onChange:(field:'width'|'depth'|'height',value:number)=>void}) {
  return <div className="dimension-inputs">{([['width','가로'],['depth','세로'],['height','높이']] as const).map(([field,label])=><label key={field}>{label}<div className="number-field"><input aria-label={label} type="number" min="1" max={field==='height'?270:1000} step="0.1" value={value[field] || ''} onChange={e=>onChange(field,Number(e.target.value))}/><span>cm</span></div></label>)}</div>;
}

function ColorPicker({value,onChange}:{value:string;onChange:(color:string)=>void}) {
  return <div className="color-picker" aria-label="블록 색상">{COLORS.map((color,i)=><button type="button" key={color} style={{background:color}} className={value===color?'active':''} aria-label={`색상 ${i+1}`} aria-pressed={value===color} onClick={()=>onChange(color)}>{value===color&&<Check size={13}/>}</button>)}</div>;
}

export default function App(){
  const [history,setHistory]=useState<History>(()=>({assets:loadLayout(),past:[],future:[]}));
  const {assets}=history;
  const [view,setView]=useState<'3d'|'2d'>('3d');
  const [tab,setTab]=useState<'library'|'custom'>('library');
  const [query,setQuery]=useState('');
  const [category,setCategory]=useState<'전체'|'장비'|'가구'>('전체');
  const [selectedId,setSelectedId]=useState<string|null>(null);
  const [ghost,setGhost]=useState<Asset|null>(null);
  const [custom,setCustom]=useState<Draft>({name:'',width:60,depth:60,height:80,color:COLORS[0]});
  const [edit,setEdit]=useState<Asset|null>(null);
  const [message,setMessage]=useState('');
  const [formError,setFormError]=useState('');
  const [grid,setGrid]=useState(true);
  const [labels,setLabels]=useState(true);
  const [walls,setWalls]=useState(true);
  const [snapping,setSnapping]=useState(true);
  const [walking,setWalking]=useState(false);
  const [walkDirection,setWalkDirection]=useState<string|null>(null);
  const [cameraReset,setCameraReset]=useState(0);
  const [reference,setReference]=useState(false);
  const [help,setHelp]=useState(false);
  const [mobilePanel,setMobilePanel]=useState(false);
  const [saveError,setSaveError]=useState(false);
  const fileRef=useRef<HTMLInputElement>(null);
  const inspectorRef=useRef<HTMLElement>(null);
  const selected=assets.find(a=>a.id===selectedId)??null;
  const ghostError=ghost?placementError(ghost,assets):null;
  const moving=!!ghost&&assets.some(a=>a.id===ghost.id);
  const hasEdits=!!selected&&!!edit&&JSON.stringify(selected)!==JSON.stringify(edit);

  const commit=useCallback((next:Asset[])=>setHistory(prev=>({assets:next,past:[...prev.past,prev.assets].slice(-50),future:[]})),[]);
  const undo=useCallback(()=>{setHistory(prev=>prev.past.length?{assets:prev.past[prev.past.length-1],past:prev.past.slice(0,-1),future:[prev.assets,...prev.future]}:prev);setGhost(null);setSelectedId(null);},[]);
  const redo=useCallback(()=>{setHistory(prev=>prev.future.length?{assets:prev.future[0],past:[...prev.past,prev.assets],future:prev.future.slice(1)}:prev);setGhost(null);setSelectedId(null);},[]);
  const notify=useCallback((text:string)=>setMessage(text),[]);
  useEffect(()=>{if(!message)return;const id=setTimeout(()=>setMessage(''),4000);return()=>clearTimeout(id);},[message]);
  useEffect(()=>{try{localStorage.setItem(STORAGE_KEY,JSON.stringify(assets));setSaveError(false);}catch{setSaveError(true);}},[assets]);
  useEffect(()=>{setEdit(selected?{...selected}:null);setFormError('');},[selected]);
  useEffect(()=>{if(selectedId&&!assets.some(a=>a.id===selectedId))setSelectedId(null);},[assets,selectedId]);
  useEffect(()=>{
    if(!reference&&!help)return;
    const previous=document.activeElement as HTMLElement|null;
    const trap=(e:KeyboardEvent)=>{
      if(e.key!=='Tab')return;
      const modal=document.querySelector('[role="dialog"]');
      const nodes=modal?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),[tabindex="0"]');
      if(!nodes?.length)return;
      const first=nodes[0],last=nodes[nodes.length-1];
      if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
      else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
    };
    document.addEventListener('keydown',trap);return()=>{document.removeEventListener('keydown',trap);previous?.focus({preventScroll:true});};
  },[reference,help]);

  const hover=useCallback((x:number,z:number)=>setGhost(prev=>{
    if(!prev)return null;const nx=snap(x,snapping),nz=snap(z,snapping);
    return prev.x===nx&&prev.z===nz?prev:{...prev,x:nx,z:nz};
  }),[snapping]);
  const place=useCallback((x:number,z:number)=>{
    if(!ghost)return;
    const next={...ghost,x:snap(x,snapping),z:snap(z,snapping)};
    const error=placementError(next,assets);
    if(error){notify(error);return;}
    const isMoving=assets.some(a=>a.id===next.id);
    commit(isMoving?assets.map(a=>a.id===next.id?next:a):[...assets,next]);
    setGhost(null);setSelectedId(next.id);notify(isMoving?'블록을 이동했습니다.':`${next.name} 블록을 설치했습니다.`);
  },[ghost,snapping,assets,commit,notify]);
  const startPlacing=(asset:Asset)=>{setGhost(asset);setSelectedId(null);setFormError('');setMobilePanel(false);};
  const selectAsset=useCallback((id:string|null)=>{
    setGhost(null);setSelectedId(id);setMobilePanel(false);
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
    if(ghost){setGhost({...ghost,rotation:(ghost.rotation+90)%360});return;}
    if(!selected)return;const next={...selected,rotation:(selected.rotation+90)%360};const error=placementError(next,assets);
    if(error){notify(error);return;}commit(assets.map(a=>a.id===next.id?next:a));
  },[ghost,selected,assets,commit,notify]);
  useEffect(()=>{
    const onKey=(e:KeyboardEvent)=>{
      if((e.target as HTMLElement)?.closest('input,textarea,select'))return;
      if(e.key==='Escape'){setGhost(null);setSelectedId(null);setReference(false);setHelp(false);setMobilePanel(false);setWalking(false);return;}
      if(reference||help)return;
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();e.shiftKey?redo():undo();}
      else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'){e.preventDefault();redo();}
      else if(e.key.toLowerCase()==='r'){e.preventDefault();rotate();}
      else if((e.key==='Delete'||e.key==='Backspace')&&!ghost){e.preventDefault();removeSelected();}
    };
    window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);
  },[rotate,removeSelected,ghost,undo,redo,reference,help]);

  const createCustom=(e:React.FormEvent)=>{
    e.preventDefault();
    if(!custom.name.trim()){setFormError('블록 이름을 입력해 주세요.');return;}
    if(![custom.width,custom.depth,custom.height].every(n=>Number.isFinite(n)&&n>0&&n<=1000)||custom.height>270){setFormError('크기는 양수, 높이는 270cm 이하로 입력해 주세요.');return;}
    startPlacing(makeAsset({...custom,name:custom.name.trim()}));
  };
  const applyEdit=()=>{
    if(!edit)return;const next={...edit,name:edit.name.trim()};const error=placementError(next,assets);
    if(error){setFormError(error);return;}commit(assets.map(a=>a.id===next.id?next:a));setFormError('');notify('수정 내용을 저장했습니다.');
  };
  const exportLayout=()=>{download(new Blob([JSON.stringify({version:1,assets},null,2)],{type:'application/json'}),'labspace-layout.json');notify('배치 파일을 저장했습니다.');};
  const importLayout=async(e:ChangeEvent<HTMLInputElement>)=>{
    const file=e.target.files?.[0];if(!file)return;
    try{if(file.size>2*1024*1024)throw new Error('2MB 이하의 배치 파일을 선택해 주세요.');const value=JSON.parse(await file.text());if(value.version!==1)throw new Error('지원하지 않는 배치 파일 버전입니다.');const items=validateImport(value.assets);commit(items);setGhost(null);setSelectedId(null);notify('배치 파일을 불러왔습니다.');}
    catch(error){notify(error instanceof Error?error.message:'파일을 불러올 수 없습니다.');}finally{e.target.value='';}
  };
  const exportPng=async()=>{
    setView('2d');setWalking(false);setGhost(null);
    await new Promise(resolve=>setTimeout(resolve,120));
    const svg=document.getElementById('floor-plan');if(!svg)return;
    const copy=svg.cloneNode(true) as SVGSVGElement;copy.setAttribute('width','2280');copy.setAttribute('height','1470');
    const source=new XMLSerializer().serializeToString(copy);const url=URL.createObjectURL(new Blob([source],{type:'image/svg+xml;charset=utf-8'}));
    const image=new window.Image();
    image.onload=()=>{const canvas=document.createElement('canvas');canvas.width=2280;canvas.height=1470;canvas.getContext('2d')!.drawImage(image,0,0);canvas.toBlob(blob=>{if(blob){download(blob,'labspace-floor-plan.png');notify('2D 도면 이미지를 저장했습니다.');}},'image/png');URL.revokeObjectURL(url);};
    image.onerror=()=>{URL.revokeObjectURL(url);notify('도면 이미지를 저장할 수 없습니다.');};image.src=url;
  };
  const mapProps={assets,selectedId,ghost,error:ghostError,onSelect:selectAsset,onEdit:editAsset,onHover:hover,onPlace:place,labels,grid};
  const filteredPresets=PRESETS.filter(p=>(category==='전체'||p.category===category)&&p.name.toLowerCase().includes(query.toLowerCase()));
  const inspectorAsset=ghost??edit;

  return <div className="app-shell">
    <header className="app-header">
      <a className="brand" href="/" aria-label="LABSPACE 홈"><span className="brand-icon"><Box size={23}/></span><span>LAB<span className="brand-light">SPACE</span></span></a>
      <span className="header-divider"/>
      <div className="project-name"><span className="project-icon"><Boxes size={15}/></span>나의 실험실<ChevronDown size={13}/></div>
      <span className={`save-indicator ${saveError?'save-failed':''}`}><CheckCheck size={14}/>{saveError?'자동 저장 실패 · 파일로 저장하세요':'이 브라우저에 자동 저장'}</span>
      <div className="header-actions"><button className="button header-button" onClick={()=>fileRef.current?.click()}><Upload size={15}/><span>불러오기</span></button><button className="button header-button" onClick={exportLayout}><Download size={15}/><span>배치 저장</span></button><button className="button primary small" onClick={exportPng}><Image size={15}/><span>도면 PNG</span></button></div>
      <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={importLayout}/>
    </header>
    <div className="workspace-heading"><div className="workspace-heading-text"><div className="breadcrumb">워크스페이스<ChevronRight size={12}/><span>공간 설계</span></div><h1>실험실 공간 설계<span className="project-badge">LAB 01</span></h1></div><div className="workspace-meta"><span><Square size={14}/>실험실 {(MAIN_ROOM.width*MAIN_ROOM.depth/10000-1.5*.7).toFixed(1)} m²</span><button className="button quiet" onClick={()=>setReference(true)}><Image size={15}/>원본 도면</button><button className="icon-button help-button" title="사용 안내" aria-label="사용 안내" onClick={()=>setHelp(true)}><CircleHelp size={18}/></button></div></div>
    <main className="workspace">
      <aside className={`asset-panel ${mobilePanel?'mobile-open':''}`} aria-label="장비 라이브러리">
        <div className="panel-title"><h2><Boxes size={17}/>블록 라이브러리</h2><button className="icon-button mobile-panel-close" aria-label="라이브러리 닫기" onClick={()=>setMobilePanel(false)}><X size={18}/></button><span className="count-pill">{PRESETS.length}</span></div>
        <div className="panel-tabs"><button className={tab==='library'?'active':''} onClick={()=>{setTab('library');setFormError('');}}>도면 속 장비</button><button className={tab==='custom'?'active':''} onClick={()=>{setTab('custom');setFormError('');}}><Plus size={14}/>직접 만들기</button></div>
        {tab==='library'?<>
          <div className="library-tools"><div className="search-field"><Search size={15}/><input aria-label="장비 검색" placeholder="장비 이름 검색" value={query} onChange={e=>setQuery(e.target.value)}/>{query&&<button aria-label="검색 지우기" onClick={()=>setQuery('')}><X size={13}/></button>}</div><div className="category-pills">{(['전체','장비','가구'] as const).map(c=><button key={c} className={category===c?'active':''} onClick={()=>setCategory(c)}>{c}</button>)}</div></div>
          <div className="asset-library">{filteredPresets.map((preset,i)=><button className={`asset-card ${ghost?.name===preset.name?'asset-card-active':''}`} key={preset.name} onClick={()=>startPlacing(makeAsset(preset))} aria-label={`${preset.name} 설치`}><span className="asset-cube" style={{color:preset.color,background:`${preset.color}14`}}><Box size={26} strokeWidth={1.3}/></span><span className="asset-card-copy"><span className="asset-card-name">{preset.name}</span><span className="asset-card-size">{preset.width} × {preset.depth} × {preset.height}<span> cm</span></span></span><span className="asset-add"><Plus size={15}/></span><span className="asset-order">{String(i+1).padStart(2,'0')}</span></button>)}{!filteredPresets.length&&<div className="library-empty">검색한 장비가 없습니다.</div>}</div>
          <div className="library-note"><Info size={14}/><p>높이는 임시값입니다. AFM 등 치수가 없는 장비는 가로·세로도 추정값이며, 설치 전후 수정할 수 있습니다.</p></div>
        </>:<form className="custom-form" onSubmit={createCustom}>
          <div className="custom-intro"><span className="custom-cube"><Box size={35} strokeWidth={1.2}/></span><h3>크기대로, 새로운 블록</h3><p>이름과 실제 크기를 입력해 주세요.</p></div>
          <label className="field-label">블록 이름<input className="text-input" aria-label="블록 이름" placeholder="예: 레이저 측정기" maxLength={80} value={custom.name} onChange={e=>setCustom({...custom,name:e.target.value})}/></label>
          <DimensionInputs value={custom} onChange={(field,value)=>setCustom({...custom,[field]:value})}/>
          <label className="field-label color-label">블록 색상</label><ColorPicker value={custom.color} onChange={color=>setCustom({...custom,color})}/>
          {formError&&<p className="form-error" role="alert">{formError}</p>}
          <button className="button primary create-button" type="submit"><Plus size={16}/>블록 만들고 배치</button><p className="form-note">크기는 cm 단위 · 실험실 높이 {ROOM_HEIGHT} cm</p>
        </form>}
        <div className="placed-section"><div className="placed-heading"><h3><Layers2 size={15}/>설치된 블록</h3><span>{assets.length}</span></div>{assets.length===0?<div className="placed-empty">아직 설치된 블록이 없습니다.<br/>위의 장비를 선택해 배치해 보세요.</div>:<div className="placed-list">{assets.map(a=><div key={a.id} className={`placed-row ${selectedId===a.id?'active':''}`}><button className="placed-select" onClick={()=>selectAsset(a.id)}><span style={{background:a.color}}/>{a.name}<ChevronRight size={12}/></button><button className="icon-button placed-edit" aria-label={`${a.name} 수정`} title="블록 수정" onClick={()=>editAsset(a.id)}><Pencil size={13}/></button></div>)}</div>}</div>
      </aside>
      <section className={`map-panel ${ghost?'placement-mode':''}`} aria-label="공간 편집기">
        <div className="map-toolbar"><div className="map-view-toggle" role="group" aria-label="맵 보기 방식"><button className={view==='3d'?'active':''} onClick={()=>setView('3d')}><Box size={15}/>3D 공간</button><button className={view==='2d'?'active':''} onClick={()=>{setView('2d');setWalking(false);}}><Layers2 size={15}/>2D 도면</button></div><div className="map-toolbar-actions"><button className="icon-button" title="실행 취소 (Ctrl+Z)" aria-label="실행 취소" disabled={!history.past.length} onClick={undo}><Undo2 size={16}/></button><button className="icon-button" title="다시 실행 (Ctrl+Shift+Z)" aria-label="다시 실행" disabled={!history.future.length} onClick={redo}><Redo2 size={16}/></button><span className="toolbar-separator"/><button className={`button walk-button ${walking?'active':''}`} disabled={view!=='3d'} onClick={()=>{setWalking(!walking);setWalkDirection(null);}}><Footprints size={15}/><span>{walking?'전체 보기':'내부 탐색'}</span></button></div></div>
        <div className="viewport">
          <div className="map-context"><span className="context-line"/><span>{view==='3d'?(walking?'WALKTHROUGH':'PERSPECTIVE'):'TOP VIEW'}</span><span className="context-caption">{walking?'눈높이 165 cm':'LAB 01 / 실험실'}</span></div>
          {view==='2d'?<Map2D {...mapProps}/>:<Suspense fallback={<div className="canvas-fallback">실험실 공간을 준비하고 있습니다…</div>}><Map3D {...mapProps} walking={walking} navigationEnabled={!reference&&!help&&!mobilePanel} walls={walls} cameraReset={cameraReset} walkDirection={walkDirection}/></Suspense>}
          {ghost&&<div className={`placement-banner ${ghostError?'invalid':''}`}><span className="placement-dot"/><div><strong>{moving?'블록 이동':'블록 배치'}<span>{ghost.name}</span></strong><p>{ghostError??'원하는 바닥 위치를 클릭해 설치하세요.'}</p></div><button className="icon-button" aria-label="배치 취소" title="배치 취소 (Esc)" onClick={()=>setGhost(null)}><X size={17}/></button></div>}
          {!ghost&&assets.length===0&&<div className="empty-map-hint"><MousePointer2 size={16}/><span>왼쪽에서 장비를 선택하거나, 나만의 블록을 만들어 보세요.</span></div>}
          <div className="view-controls"><button className={`icon-button ${grid?'active':''}`} aria-label="격자 표시" aria-pressed={grid} title="격자 표시" onClick={()=>setGrid(!grid)}><Grid2X2 size={17}/></button><button className={`icon-button ${labels?'active':''}`} aria-label="이름 표시" aria-pressed={labels} title="이름 표시" onClick={()=>setLabels(!labels)}>{labels?<Eye size={17}/>:<EyeOff size={17}/>}</button>{view==='3d'&&<><button className={`icon-button ${walls?'active':''}`} aria-label="벽 표시" aria-pressed={walls} title="벽 표시" disabled={walking} onClick={()=>setWalls(!walls)}><PanelLeftClose size={17}/></button><span/><button className="icon-button" aria-label="시점 초기화" title="시점 초기화" onClick={()=>setCameraReset(n=>n+1)}><Maximize size={17}/></button></>}</div>
          <div className="orientation"><span>N</span><div><span/><span/></div><b>{view==='3d'?'Y':'Z'}</b></div>
          {walking&&<><div className="walk-crosshair"/><div className="walk-controls" aria-label="탐색 이동">{[['forward',ArrowUp,'앞으로'],['left',ArrowLeft,'왼쪽으로'],['back',ArrowDown,'뒤로'],['right',ArrowRight,'오른쪽으로']].map(([direction,Icon,label])=>{const DirectionIcon=Icon as typeof ArrowUp;return <button key={String(direction)} aria-label={String(label)} className={`direction-${direction}`} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);setWalkDirection(String(direction));}} onPointerUp={()=>setWalkDirection(null)} onPointerCancel={()=>setWalkDirection(null)}><DirectionIcon size={17}/></button>;})}</div></>}
          <button className="mobile-library-toggle button" onClick={()=>setMobilePanel(true)}><PanelLeftOpen size={17}/>블록 라이브러리</button>
        </div>
        <div className="map-status"><span><MousePointer2 size={12}/>{ghost?'클릭 설치 · R 회전 · Esc 취소':view==='2d'?'클릭: 선택 · 더블클릭: 수정':walking?'우클릭: 둘러보기 · WASD / 방향키: 이동':'우클릭 + WASD / 방향키: 이동 · 우클릭 드래그: 둘러보기'}</span><span className="map-status-right"><span>{assets.length} blocks</span><span className="toolbar-separator"/>단위 cm</span></div>
      </section>
      <aside ref={inspectorRef} className="inspector-panel" aria-label="블록 속성">
        <div className="panel-title"><h2><Ruler size={16}/>{ghost?'배치할 블록':selected?'설치된 블록 수정':'블록 속성'}</h2>{selected&&<button className="icon-button" aria-label="선택 해제" onClick={()=>setSelectedId(null)}><X size={15}/></button>}</div>
        {inspectorAsset?<>
          <div className="inspector-content">
            <div className="selected-preview" style={{background:`${inspectorAsset.color}10`}}><Box size={58} strokeWidth={1} style={{color:inspectorAsset.color}}/><span>{ghost?(moving?'이동 중':'배치 미리보기'):'설치된 블록'}</span></div>
            <label className="field-label">블록 이름<input className="text-input" aria-label="선택한 블록 이름" maxLength={80} value={inspectorAsset.name} onChange={e=>ghost?setGhost({...ghost,name:e.target.value}):setEdit({...edit!,name:e.target.value})}/></label>
            <div className="inspector-section"><h3>크기</h3><DimensionInputs value={inspectorAsset} onChange={(field,value)=>ghost?setGhost({...ghost,[field]:value}):setEdit({...edit!,[field]:value})}/></div>
            <div className="inspector-section"><h3>위치 <span>블록 중심 기준</span></h3><div className="dimension-inputs">{([['x','X'],['z','Z'],['elevation','바닥 높이']] as const).map(([field,label])=><label key={field}>{label}<div className="number-field"><input aria-label={`위치 ${label}`} type="number" step="1" value={inspectorAsset[field]} onChange={e=>ghost?setGhost({...ghost,[field]:Number(e.target.value)}):setEdit({...edit!,[field]:Number(e.target.value)})}/><span>cm</span></div></label>)}</div><p className="position-note">X: 오른쪽 · Z: 아래쪽 · 원점: 실험실 좌상단<br/>바닥 높이를 작업대 높이로 설정하면 위에 올릴 수 있습니다.</p></div>
            <div className="inspector-section rotation-section"><h3>회전</h3><div className="rotation-control"><span>{inspectorAsset.rotation}°</span><button className="button quiet" onClick={()=>ghost?setGhost({...ghost,rotation:(ghost.rotation+90)%360}):setEdit({...edit!,rotation:(edit!.rotation+90)%360})}><RotateCw size={14}/>90° 회전</button></div></div>
            <div className="inspector-section"><h3>블록 색상</h3><ColorPicker value={inspectorAsset.color} onChange={color=>ghost?setGhost({...ghost,color}):setEdit({...edit!,color})}/></div>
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
        </>:<div className="inspector-empty"><div className="selection-symbol"><Box size={44} strokeWidth={1}/><span/><span/><span/><span/></div><h3>수정할 블록을 선택해 주세요</h3><p>맵에서 설치한 블록을 클릭하거나<br/>설치 목록의 연필 버튼을 누르면<br/>이름·크기·위치를 수정할 수 있습니다.</p><div className="inspector-shortcuts"><span><kbd>R</kbd>90° 회전</span><span><kbd>Del</kbd>블록 삭제</span><span><kbd>Esc</kbd>선택 / 배치 취소</span></div></div>}
        <div className="space-options"><h3>배치 설정</h3><label className="toggle-label"><span><Grid2X2 size={14}/>5cm 격자에 맞추기</span><input type="checkbox" checked={snapping} onChange={e=>setSnapping(e.target.checked)}/><span className="toggle-switch"/></label><div className="space-info"><span>실험실 높이</span><strong>270<span> cm</span></strong></div><p><Info size={13}/>외곽과 출입구는 원본 도면을 간략화한 구조입니다.</p></div>
      </aside>
    </main>
    <footer className="app-footer"><span><Box size={12}/>LABSPACE<span className="footer-dot">·</span>크기를 입력하고, 공간을 설계하세요.</span><span>2D ↔ 3D 실시간 동기화</span></footer>
    {message&&<div className="toast" role="status"><Info size={17}/>{message}<button aria-label="알림 닫기" onClick={()=>setMessage('')}><X size={15}/></button></div>}
    {(reference||help)&&<div className="modal-backdrop" onClick={()=>{setReference(false);setHelp(false);}}><section className={`modal ${reference?'reference-modal':''}`} role="dialog" aria-modal="true" aria-labelledby="modal-title" onClick={e=>e.stopPropagation()}><div className="modal-heading"><h2 id="modal-title">{reference?'실험실 원본 도면':'공간 설계 사용 안내'}</h2><button className="icon-button" aria-label="닫기" autoFocus onClick={()=>{setReference(false);setHelp(false);}}><X size={20}/></button></div>{reference?<><img src="/2dmap.png" alt="실험실 및 보관실의 크기와 기존 장비 배치가 표시된 원본 2D 도면"/><p>맵은 빈 실험실로 시작합니다. 도면의 기존 장비는 라이브러리에서 선택해 설치할 수 있습니다. 실험실 깊이·출입구 위치는 추정값이며, 장비 높이와 일부 가로·세로는 수정 가능한 임시값입니다. 실험실 외부의 작업대도 라이브러리에 포함되어 있습니다.</p></>:<div className="help-content"><ol><li><strong>장비를 고르거나 직접 만들기</strong><p>왼쪽 목록에서 장비를 선택하세요. 직접 만들기에서 이름, 가로, 세로, 높이를 입력할 수도 있습니다.</p></li><li><strong>바닥을 클릭해 설치</strong><p>미리보기 블록을 원하는 곳에 놓으세요. 빨간 블록은 다른 장비와 겹치거나 공간을 벗어난 상태입니다. R 키로 회전할 수 있습니다.</p></li><li><strong>2D와 3D로 확인</strong><p>같은 배치를 도면과 입체 공간으로 확인하세요. 3D 화면에서 우클릭을 누른 채 WASD로 이동하거나 방향키만으로 이동할 수 있습니다. 우클릭 드래그로 둘러보고, 좌클릭 드래그로 회전하며, 휠로 확대합니다. 블록은 클릭해서 선택하거나 더블클릭해 수정합니다.</p></li><li><strong>배치를 보관하기</strong><p>이 브라우저에 자동으로 저장됩니다. 배치 저장으로 JSON 파일을 내려받고, 불러오기로 복원할 수 있습니다. 불러오기는 현재 배치를 교체하며 실행 취소가 가능합니다. 도면 PNG로 이미지를 저장할 수 있습니다.</p></li></ol><p className="help-note">작업대도 단순한 직육면체입니다. 작업대 위에 장비를 놓으려면 장비의 바닥 높이를 작업대의 높이와 같게 설정하세요.</p></div>}</section></div>}
    {mobilePanel&&<div className="mobile-panel-backdrop" onClick={()=>setMobilePanel(false)}/>}
  </div>;
}
