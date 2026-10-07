import { parseSnapshot, type SharedLayout, type SharedSnapshot } from '../src/sharedLayout.ts';

export const CREATE_LAYOUT_TABLE = `CREATE TABLE IF NOT EXISTS labspace_shared_layout (
  id TEXT PRIMARY KEY CHECK (id = 'main'),
  revision INTEGER NOT NULL CHECK (revision > 0),
  layout JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
)`;
export type Query = (text: string, values?: unknown[]) => Promise<Record<string, unknown>[]>;
export type LayoutStore = ReturnType<typeof createLayoutStore>;

function snapshot(rows: Record<string, unknown>[]): SharedSnapshot {
  if (!rows.length) return { revision: 0, layout: null, updatedAt: null };
  const row = rows[0];
  return parseSnapshot({ revision: row.revision, layout: row.layout,
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at });
}

export function createLayoutStore(query: Query, initialize = async () => { await query(CREATE_LAYOUT_TABLE); }) {
  let ready: Promise<void> | undefined;
  const ensureTable = () => ready ??= initialize().catch(error => { ready = undefined; throw error; });
  return {
    async read() {
      await ensureTable();
      return snapshot(await query('SELECT revision, layout, updated_at FROM labspace_shared_layout WHERE id = $1', ['main']));
    },
    async save(layout: SharedLayout, revision: number): Promise<SharedSnapshot | null> {
      await ensureTable();
      // The version check and write are one atomic statement. In particular,
      // two first-time visitors cannot both initialize and overwrite the row.
      const rows = revision === 0
        ? await query(`INSERT INTO labspace_shared_layout (id, revision, layout)
            VALUES ('main', 1, $1::jsonb) ON CONFLICT (id) DO NOTHING
            RETURNING revision, layout, updated_at`, [JSON.stringify(layout)])
        : await query(`UPDATE labspace_shared_layout SET layout = $1::jsonb,
            revision = revision + 1, updated_at = CURRENT_TIMESTAMP
            WHERE id = 'main' AND revision = $2 RETURNING revision, layout, updated_at`, [JSON.stringify(layout), revision]);
      return rows.length ? snapshot(rows) : null;
    },
  };
}
