import { GRID_STEPS, validateImport, type Asset } from './model.ts';

export type SharedLayout = {
  version: 2;
  assets: Asset[];
  gridSize: number;
  lights: { big: boolean; small: boolean };
  bigLightColor: 'yellow' | 'white';
};
export type SharedSnapshot = { revision: number; layout: SharedLayout | null; updatedAt: string | null };
export const SHARED_BASE_KEY = 'labspace.shared.base.v1';
export const SHARED_BACKUP_KEY = 'labspace.shared.backup.v1';
export const MAX_LAYOUT_BYTES = 2 * 1024 * 1024;

export function parseSharedLayout(value: unknown): SharedLayout {
  if (!value || typeof value !== 'object') throw new Error('배치 정보가 올바르지 않습니다.');
  const v = value as SharedLayout;
  if (v.version !== 2 || !GRID_STEPS.some(n => n === v.gridSize)
    || typeof v.lights?.big !== 'boolean' || typeof v.lights?.small !== 'boolean'
    || !['yellow', 'white'].includes(v.bigLightColor)) throw new Error('배치 설정이 올바르지 않습니다.');
  const assets = validateImport(v.assets);
  if (assets.some(a => !a.id || a.id.length > 128)) throw new Error('블록 ID가 올바르지 않습니다.');
  return { version: 2, assets, gridSize: v.gridSize, lights: { big: v.lights.big, small: v.lights.small }, bigLightColor: v.bigLightColor };
}

// Normalize optional asset fields and property order without running collision
// validation on every render. Camera and display preferences stay per browser.
export function layoutKey(layout: SharedLayout): string {
  return JSON.stringify({ version: 2, assets: layout.assets.map(a => ({
    id: a.id, name: a.name, width: a.width, depth: a.depth, height: a.height,
    color: a.color, x: a.x, z: a.z, elevation: a.elevation, rotation: a.rotation,
    modelKey: a.modelKey, showModel: a.showModel ?? true, gridSize: a.gridSize ?? 0,
  })), gridSize: layout.gridSize, lights: { big: layout.lights.big, small: layout.lights.small }, bigLightColor: layout.bigLightColor });
}

export function parseSnapshot(value: unknown): SharedSnapshot {
  if (!value || typeof value !== 'object') throw new Error('공용 배치 응답이 올바르지 않습니다.');
  const v = value as SharedSnapshot;
  if (!Number.isSafeInteger(v.revision) || v.revision < 0
    || (v.revision === 0 ? v.layout !== null || v.updatedAt !== null
      : !v.layout || typeof v.updatedAt !== 'string' || !Number.isFinite(Date.parse(v.updatedAt)))) {
    throw new Error('공용 배치 응답이 올바르지 않습니다.');
  }
  return { revision: v.revision, layout: v.layout === null ? null : parseSharedLayout(v.layout), updatedAt: v.updatedAt };
}
