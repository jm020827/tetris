import { createAssetId } from './model';
import { parseSharedLayout, parseSnapshot, type SharedLayout, type SharedSnapshot } from './sharedLayout';

export const SHARED_HISTORY_PREFIX = 'labspace.shared.history.v1.';
export type SharedBackup = {
  version: 1;
  id: string;
  createdAt: string;
  reason: 'publish' | 'load' | 'sync';
  local: SharedLayout;
  remote: SharedSnapshot;
};

// Each operation has its own key. Never replace or prune an earlier backup,
// including the legacy labspace.shared.backup.v1 entry.
export function storeSharedBackup(local: SharedLayout, remote: SharedSnapshot, reason: SharedBackup['reason']): SharedBackup {
  const backup: SharedBackup = {
    version: 1, id: createAssetId(), createdAt: new Date().toISOString(), reason,
    local: parseSharedLayout(local), remote: parseSnapshot(remote),
  };
  localStorage.setItem(SHARED_HISTORY_PREFIX + backup.id, JSON.stringify(backup));
  return backup;
}

export function readSharedBackups(): SharedBackup[] {
  const backups: SharedBackup[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(SHARED_HISTORY_PREFIX)) continue;
      try {
        const value = JSON.parse(localStorage.getItem(key)!);
        if (value?.version !== 1 || typeof value.id !== 'string' || key !== SHARED_HISTORY_PREFIX + value.id
          || typeof value.createdAt !== 'string' || !Number.isFinite(Date.parse(value.createdAt)) || !['publish', 'load', 'sync'].includes(value.reason)) continue;
        backups.push({ ...value, local: parseSharedLayout(value.local), remote: parseSnapshot(value.remote) });
      } catch { /* Keep unreadable entries untouched so they can still be recovered. */ }
    }
  } catch { /* The live layout remains available if browser storage is blocked. */ }
  return backups.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
