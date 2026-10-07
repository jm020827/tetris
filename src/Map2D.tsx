import { useRef, type PointerEvent } from 'react';
import type { Asset } from './model';
import { bounds, MAIN_ROOM, STORAGE_ROOM } from './model';

export type MapProps = {
  assets: Asset[];
  selectedId: string | null;
  ghost: Asset | null;
  error: string | null;
  onSelect: (id: string | null) => void;
  onEdit: (id: string) => void;
  onHover: (x: number, z: number) => void;
  onPlace: (x: number, z: number) => void;
  labels: boolean;
  grid: boolean;
};

export default function Map2D({ assets, selectedId, ghost, error, onSelect, onEdit, onHover, onPlace, labels, grid }: MapProps) {
  const ref = useRef<SVGSVGElement>(null);
  const point = (event: PointerEvent<SVGSVGElement>) => {
    const svg = ref.current!;
    const p = svg.createSVGPoint();
    p.x = event.clientX;
    p.y = event.clientY;
    return p.matrixTransform(svg.getScreenCTM()!.inverse());
  };
  const renderAsset = (asset: Asset, preview = false) => {
    const b = bounds(asset);
    const selected = selectedId === asset.id && !preview;
    const color = preview && error ? '#dd6262' : asset.color;
    const id = `clip-${asset.id}-${preview}`;
    return <g key={preview ? 'ghost' : asset.id} className={preview ? 'map-ghost' : 'map-block'}
      onClick={event => { if (!ghost && !preview) { event.stopPropagation(); onSelect(asset.id); } }}
      onDoubleClick={event => { if (!ghost && !preview) { event.stopPropagation(); onEdit(asset.id); } }}
      role={preview ? undefined : 'button'} tabIndex={preview ? undefined : 0} aria-label={`${asset.name} 선택`}
      onKeyDown={event => { if (event.key === 'Enter' && !preview) onSelect(asset.id); }}>
      <defs><clipPath id={id}><rect x={b.left + 2} y={b.top + 2} width={b.right - b.left - 4} height={b.bottom - b.top - 4} /></clipPath></defs>
      {selected && <rect x={b.left - 3} y={b.top - 3} width={b.right - b.left + 6} height={b.bottom - b.top + 6} rx="3" fill="none" stroke="#179d83" strokeWidth="2" strokeDasharray="5 3" />}
      <rect x={b.left} y={b.top} width={b.right - b.left} height={b.bottom - b.top} rx="2" fill={color} fillOpacity={preview ? .5 : .22} stroke={color} strokeWidth={selected ? 2.2 : 1.4} />
      <path d={`M${b.left} ${b.top + 5}h${b.right - b.left}`} stroke={color} strokeWidth="3" />
      {labels && <g clipPath={`url(#${id})`} fill="#233c48" textAnchor="middle" pointerEvents="none">
        <text x={asset.x} y={asset.z - 2} fontSize={Math.min(12, (b.right - b.left) / Math.max(5, asset.name.length) * 1.5)} fontWeight="600">{asset.name}</text>
        {b.bottom - b.top > 30 && <text x={asset.x} y={asset.z + 12} fontSize="8" fill="#506773">{asset.width} × {asset.depth} cm</text>}
      </g>}
      {selected && [[b.left,b.top],[b.right,b.top],[b.left,b.bottom],[b.right,b.bottom]].map(([x,y],i) => <rect key={i} x={x-2} y={y-2} width="4" height="4" fill="white" stroke="#179d83" />)}
    </g>;
  };
  return <svg ref={ref} id="floor-plan" xmlns="http://www.w3.org/2000/svg" viewBox="-65 -65 760 490" className={`floor-plan ${ghost ? 'placing' : ''}`} aria-label="실험실 2D 도면"
    onPointerMove={e => { if (ghost) { const p = point(e); onHover(p.x,p.y); } }}
    onClick={e => { if (ghost) { const p = point(e as unknown as PointerEvent<SVGSVGElement>); onPlace(p.x,p.y); } else onSelect(null); }}>
    <defs>
      <pattern id="small-grid" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" fill="none" stroke="#dfe7eb" strokeWidth=".45" /></pattern>
      <pattern id="big-grid" width="50" height="50" patternUnits="userSpaceOnUse"><rect width="50" height="50" fill="url(#small-grid)"/><path d="M50 0H0V50" fill="none" stroke="#cfdbe1" strokeWidth=".7" /></pattern>
      <marker id="dimension-arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="#91a2ad" /></marker>
    </defs>
    <rect x="-65" y="-65" width="760" height="490" fill="#f3f6f8" />
    <path d={`M0 0H${MAIN_ROOM.width}V290H324V360H0Z`} fill="white" />
    <rect x={STORAGE_ROOM.x} y={STORAGE_ROOM.z} width={STORAGE_ROOM.width} height={STORAGE_ROOM.depth} fill="white" />
    {grid && <><path d="M0 0H474V290H324V360H0Z" fill="url(#big-grid)"/><rect x="510" y="54" width="130" height="232" fill="url(#big-grid)" /></>}
    <g fill="none" stroke="#243d48" strokeWidth="5" strokeLinejoin="miter">
      <path d="M0 256V0H474V290H408M324 290V360H0V340" />
      <path d="M533 286H510V54H640V286H617" />
    </g>
    <g fill="none" stroke="#7eaaa0" strokeWidth="1.2" strokeDasharray="4 3">
      <path d="M0 256H-84A84 84 0 0 0 0 340"/>
      <path d="M533 286V370A84 84 0 0 0 617 286" />
      <path d="M324 290H408V374A84 84 0 0 1 324 290" />
    </g>
    <rect x="330" y="299" width="138" height="55" rx="2" fill="#e1efec" stroke="#c4ded6" />
    <text x="399" y="324" textAnchor="middle" fill="#678e84" fontSize="12" fontWeight="600">에어샤워</text>
    <text x="399" y="340" textAnchor="middle" fill="#78988f" fontSize="8">150 × 70 cm</text>
    <g fill="none" stroke="#91a2ad" strokeWidth=".9">
      <path d="M0 -8V-35M474 -8V-35M0 -26H474" markerStart="url(#dimension-arrow)" markerEnd="url(#dimension-arrow)" />
      <path d="M-8 0H-35M-8 360H-35M-26 0V360" markerStart="url(#dimension-arrow)" markerEnd="url(#dimension-arrow)" />
      <path d="M510 46V27M640 46V27M510 34H640" markerStart="url(#dimension-arrow)" markerEnd="url(#dimension-arrow)" />
    </g>
    <g fontSize="11" fill="#71838f" textAnchor="middle" fontFamily="sans-serif">
      <rect x="209" y="-35" width="56" height="17" fill="#f3f6f8" /><text x="237" y="-22">474 cm</text>
      <text x="-33" y="180" transform="rotate(-90 -33 180)">약 360 cm</text>
      <rect x="550" y="26" width="50" height="17" fill="#f3f6f8" /><text x="575" y="38">130 cm</text>
    </g>
    <g fill="#a5b4bd" textAnchor="middle" pointerEvents="none">
      <text x="237" y="140" fontSize="15" fontWeight="600" letterSpacing="2">MAIN LAB</text>
      <text x="237" y="159" fontSize="10">실험실 · 천장 높이 270 cm</text>
      <text x="575" y="158" fontSize="11" fontWeight="600">보관실</text>
      <text x="575" y="174" fontSize="9">130 × 232 cm</text>
    </g>
    {[...assets].sort((a,b)=>a.elevation-b.elevation).map(a => renderAsset(a))}
    {ghost && renderAsset(ghost, true)}
    <text x="-8" y="397" fontSize="9" fill="#98a6af">도면 기준의 간략 모델 · 깊이 및 출입구 위치는 추정값</text>
    <g transform="translate(510 385)" fill="#6b818d"><path d="M0 0H100M0 -3V3M100 -3V3" stroke="#6b818d" strokeWidth="1.5"/><text x="50" y="14" fontSize="9" textAnchor="middle">100 cm</text></g>
  </svg>;
}
