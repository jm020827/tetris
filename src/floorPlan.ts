export type RoomId = 'big' | 'small';
export type Point = [number, number];
export type Rect = { left: number; right: number; top: number; bottom: number };
export type WallSegment = { a: Point; b: Point; room: RoomId; name?: string; extendStart?: boolean; extendEnd?: boolean };
export const ROOM_HEIGHT = 270;
export const WALL_THICKNESS = 7;
export const SMALL_ORIGIN: Point = [696, 290];
export const BIG_POLYGON: Point[] = [[0,0],[523,0],[523,290],[696,290],[696,615],[676,615],[676,765],[696,765],[696,774],[628,774],[628,934],[0,934]];
export const SMALL_POLYGON: Point[] = [[696,290],[1062,290],[1062,765],[1012,765],[1012,925],[800,925],[800,765],[766,765],[766,615],[696,615]];
export const ROOMS = [
  { id:'big' as RoomId, name:'큰방', subtitle:'황색 조명 실험실', polygon:BIG_POLYGON, origin:[0,0] as Point, center:[330,480] as Point, layer:1,
    rectangles:[{left:0,right:523,top:0,bottom:934},{left:523,right:628,top:290,bottom:934},{left:628,right:676,top:290,bottom:774},{left:676,right:696,top:290,bottom:615},{left:676,right:696,top:765,bottom:774}] },
  { id:'small' as RoomId, name:'작은방', subtitle:'백색 조명 실험실', polygon:SMALL_POLYGON, origin:SMALL_ORIGIN, center:[900,510] as Point, layer:2,
    rectangles:[{left:696,right:1062,top:290,bottom:615},{left:766,right:1062,top:615,bottom:765},{left:800,right:1012,top:765,bottom:925}] },
];
export const AIR_SHOWER = {x:676,z:615,width:90,depth:150,height:220};
export const AIR_SHOWER_DOOR = {id:'air-shower-entry',name:'에어샤워 출입문 · 작은방 방향',a:[766,650] as Point,b:[766,730] as Point,room:'small' as RoomId,closed:true};
export const DOORS = [
  AIR_SHOWER_DOOR,
  { id:'connecting', name:'방 사이 연결문 · 닫힘, 탐색 시 통과 가능', a:[696,366] as Point, b:[696,548] as Point, room:'big' as RoomId, closed:true },
  { id:'small-entry', name:'작은방 출입문', a:[716,290] as Point, b:[800,290] as Point, room:'small' as RoomId, closed:false },
];

export const polygonPath = (points:Point[]) => `M${points.map(p=>p.join(' ')).join('L')}Z`;
export function pointInPolygon(x:number,z:number,polygon:Point[]) {
  let inside=false;
  for(let i=0,j=polygon.length-1;i<polygon.length;j=i++) {
    const [xi,zi]=polygon[i], [xj,zj]=polygon[j];
    if(Math.abs((x-xi)*(zj-zi)-(z-zi)*(xj-xi))<.0001&&x>=Math.min(xi,xj)&&x<=Math.max(xi,xj)&&z>=Math.min(zi,zj)&&z<=Math.max(zi,zj))return true;
    if((zi>z)!==(zj>z)&&x<(xj-xi)*(z-zi)/(zj-zi)+xi)inside=!inside;
  }
  return inside;
}
export const roomAt = (x:number,z:number) => ROOMS.find(r=>pointInPolygon(x,z,r.polygon));
// Coverage by disjoint rectangles also rejects footprints spanning a concave notch.
export function roomContaining(rect:Rect) {
  const area=(rect.right-rect.left)*(rect.bottom-rect.top);
  return ROOMS.find(room=>Math.abs(room.rectangles.reduce((sum,r)=>sum+Math.max(0,Math.min(rect.right,r.right)-Math.max(rect.left,r.left))*Math.max(0,Math.min(rect.bottom,r.bottom)-Math.max(rect.top,r.top)),0)-area)<.01);
}
export const FLOOR_AREA = ROOMS.reduce((sum,r)=>sum+r.rectangles.reduce((n,b)=>n+(b.right-b.left)*(b.bottom-b.top),0),0)/10000;
function wallSegments():WallSegment[] {
  const output:WallSegment[]=[];
  for(const room of ROOMS)for(let i=0;i<room.polygon.length;i++){
    const a=room.polygon[i], b=room.polygon[(i+1)%room.polygon.length];
    const vertical=a[0]===b[0], axis=vertical?1:0, fixed=vertical?0:1;
    const low=Math.min(a[axis],b[axis]),high=Math.max(a[axis],b[axis]);
    // The shared partition is drawn once by the large room.
    if(room.id==='small'&&vertical&&a[0]===696)continue;
    const gaps=DOORS.filter(d=>d.a[fixed]===a[fixed]&&d.b[fixed]===a[fixed]&&d.a[axis]>=low&&d.b[axis]<=high).sort((x,y)=>x.a[axis]-y.a[axis]);
    let cursor=low;
    const push=(start:number,end:number)=>{if(end-start<.01)return;const p:Point=[...a],q:Point=[...b];p[axis]=start;q[axis]=end;output.push({a:p,b:q,room:room.id});};
    for(const gap of gaps){push(cursor,gap.a[axis]);cursor=gap.b[axis];}push(cursor,high);
  }
  // The booth sits outside both room polygons. Continue the small-room exterior
  // wall across its rear face, meeting the big-room wall without overlapping it.
  const rearZ=AIR_SHOWER.z+AIR_SHOWER.depth;
  const left=output.find(w=>w.room==='big'&&w.a[1]===rearZ&&w.b[1]===rearZ&&w.a[0]===AIR_SHOWER.x)!;
  const right=output.find(w=>w.room==='small'&&w.a[1]===rearZ&&w.b[1]===rearZ&&w.a[0]===AIR_SHOWER.x+AIR_SHOWER.width)!;
  left.extendEnd=false;
  // Meet the outside face of the perpendicular big-room return wall. Its half
  // thickness already closes this part of the gap in both the plan and 3D view.
  right.a=[left.b[0]+WALL_THICKNESS/2,rearZ];
  right.extendStart=false;
  right.name='air-shower-exterior-wall';
  return output;
}
export const WALLS=wallSegments();
export function clearOfWalls(x:number,z:number,radius=14){
  // Door leaves are visual only; wall jambs and fixed equipment still collide.
  return WALLS.every(({a,b})=>{
    const dx=b[0]-a[0],dz=b[1]-a[1];
    const t=Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz)));
    return Math.hypot(x-a[0]-t*dx,z-a[1]-t*dz)>=radius;
  }) && [[AIR_SHOWER.x,AIR_SHOWER.z,AIR_SHOWER.x+AIR_SHOWER.width,AIR_SHOWER.z],[AIR_SHOWER.x,AIR_SHOWER.z+AIR_SHOWER.depth,AIR_SHOWER.x+AIR_SHOWER.width,AIR_SHOWER.z+AIR_SHOWER.depth]].every(([x1,z1,x2,z2])=>Math.hypot(x-Math.max(x1,Math.min(x2,x)),z-Math.max(z1,Math.min(z2,z)))>=radius);
}
