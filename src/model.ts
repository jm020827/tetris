export type Asset = {
  id: string;
  name: string;
  width: number;
  depth: number;
  height: number;
  color: string;
  x: number;
  z: number;
  elevation: number;
  rotation: number;
};

export type Preset = Omit<Asset, 'id' | 'x' | 'z' | 'elevation' | 'rotation'> & {
  category: '장비' | '가구';
  estimatedFootprint?: boolean;
};

export const COLORS = ['#548fcd', '#50a898', '#9c86c8', '#d39b5b', '#cd7f8b', '#778598'];
export const ROOM_HEIGHT = 270;
export const STORAGE_KEY = 'labspace.layout.v1';
export const MAIN_ROOM = { width: 474, depth: 360 };
export const STORAGE_ROOM = { x: 510, z: 54, width: 130, depth: 232 };
export const PRESETS: Preset[] = [
  { name: '표면단차 측정기', width: 126, depth: 50, height: 65, color: COLORS[0], category: '장비' },
  { name: 'FT-IR', width: 46, depth: 64.6, height: 55, color: COLORS[2], category: '장비' },
  { name: '디지털 현미경', width: 44.6, depth: 15.3, height: 45, color: COLORS[0], category: '장비' },
  { name: '유전율 분석기', width: 45, depth: 30, height: 35, color: COLORS[1], category: '장비' },
  { name: '신호원 분석기', width: 46.2, depth: 50.4, height: 35, color: COLORS[3], category: '장비' },
  { name: '신호 / 스펙트럼 분석기', width: 45, depth: 30, height: 35, color: COLORS[2], category: '장비' },
  { name: 'AFM', width: 80, depth: 80, height: 80, color: COLORS[1], category: '장비', estimatedFootprint: true },
  { name: 'Spin coater', width: 60, depth: 60, height: 45, color: COLORS[4], category: '장비', estimatedFootprint: true },
  { name: '온도 가변형 홀 효과 측정장비', width: 46, depth: 65, height: 65, color: COLORS[0], category: '장비', estimatedFootprint: true },
  { name: '통합 모니터 테이블', width: 126, depth: 50, height: 75, color: COLORS[5], category: '가구', estimatedFootprint: true },
  { name: '작업대 100 × 100', width: 100, depth: 100, height: 80, color: COLORS[5], category: '가구' },
  { name: '작업대 120 × 80', width: 120, depth: 80, height: 80, color: COLORS[3], category: '가구' },
  { name: '작업대 160 × 80', width: 160, depth: 80, height: 80, color: COLORS[3], category: '가구' },
  { name: '옷장', width: 130, depth: 50, height: 190, color: COLORS[5], category: '가구', estimatedFootprint: true },
  { name: '소모품 보관함', width: 50, depth: 150, height: 180, color: COLORS[1], category: '가구', estimatedFootprint: true },
];

export function footprint(asset: Pick<Asset, 'width' | 'depth' | 'rotation'>) {
  return asset.rotation % 180 === 0
    ? { width: asset.width, depth: asset.depth }
    : { width: asset.depth, depth: asset.width };
}

export function bounds(asset: Asset) {
  const { width, depth } = footprint(asset);
  return { left: asset.x - width / 2, right: asset.x + width / 2, top: asset.z - depth / 2, bottom: asset.z + depth / 2 };
}

export function pointInRoom(x: number, z: number, margin = 0) {
  const inMain = x >= margin && z >= margin && x <= MAIN_ROOM.width - margin && z <= MAIN_ROOM.depth - margin
    && !(x > 324 - margin && z > 290 - margin);
  const s = STORAGE_ROOM;
  const inStorage = x >= s.x + margin && x <= s.x + s.width - margin && z >= s.z + margin && z <= s.z + s.depth - margin;
  return inMain || inStorage;
}

export function placementError(asset: Asset, others: Asset[]): string | null {
  if (![asset.width, asset.depth, asset.height].every(n => Number.isFinite(n) && n > 0 && n <= 1000)
    || ![asset.x, asset.z, asset.elevation].every(Number.isFinite) || asset.elevation < 0) return '올바른 크기와 위치를 입력해 주세요.';
  if (!asset.name.trim()) return '장비 이름을 입력해 주세요.';
  if (asset.elevation + asset.height > ROOM_HEIGHT) return '블록이 실험실 천장 높이(270cm)를 넘습니다.';
  const b = bounds(asset);
  const s = STORAGE_ROOM;
  const inMain = b.left >= 0 && b.top >= 0 && b.right <= MAIN_ROOM.width && b.bottom <= MAIN_ROOM.depth
    && !(b.right > 324 && b.bottom > 290);
  const inStorage = b.left >= s.x && b.top >= s.z && b.right <= s.x + s.width && b.bottom <= s.z + s.depth;
  if (!inMain && !inStorage) {
    return '실험실 바닥 안에 배치해 주세요.';
  }
  for (const other of others) {
    if (other.id === asset.id) continue;
    const o = bounds(other);
    const overlap = b.left < o.right - .01 && b.right > o.left + .01 && b.top < o.bottom - .01 && b.bottom > o.top + .01;
    const verticalOverlap = asset.elevation < other.elevation + other.height - .01 && asset.elevation + asset.height > other.elevation + .01;
    if (overlap && verticalOverlap) return `‘${other.name}’ 블록과 겹칩니다.`;
  }
  return null;
}

export const snap = (n: number, enabled: boolean) => enabled ? Math.round(n / 5) * 5 : Math.round(n * 10) / 10;

export function createAssetId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // getRandomValues is available on HTTP origins too; randomUUID requires a secure context.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function makeAsset(preset: Pick<Asset, 'name' | 'width' | 'depth' | 'height' | 'color'>): Asset {
  return { ...preset, id: createAssetId(), x: 235, z: 180, elevation: 0, rotation: 0 };
}

export function validateImport(value: unknown): Asset[] {
  if (!Array.isArray(value) || value.length > 500) throw new Error('올바른 LABSPACE 배치 파일이 아닙니다.');
  const ids = new Set<string>();
  const validated: Asset[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') throw new Error('블록 정보가 올바르지 않습니다.');
    const a = item as Asset;
    if (typeof a.id !== 'string' || ids.has(a.id) || typeof a.name !== 'string' || a.name.length > 80 || !/^#[0-9a-f]{6}$/i.test(a.color)
      || ![0, 90, 180, 270].includes(a.rotation)) throw new Error('블록 정보가 올바르지 않습니다.');
    const error = placementError(a, validated);
    if (error) throw new Error(error);
    ids.add(a.id);
    validated.push({ id: a.id, name: a.name, width: a.width, depth: a.depth, height: a.height, color: a.color, x: a.x, z: a.z, elevation: a.elevation, rotation: a.rotation });
  }
  return validated;
}
