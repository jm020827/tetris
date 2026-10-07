import { neon } from '@neondatabase/serverless';
import { CREATE_LAYOUT_TABLE, createLayoutStore, type LayoutStore } from './layout-store.ts';

let store: LayoutStore | undefined;
export function database(): LayoutStore | null {
  if (store) return store;
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) return null;
  const sql = neon(url);
  store = createLayoutStore((text, values) => sql.query(text, values ?? []), async () => {
    // Serialize first-use schema creation across separate serverless instances.
    await sql.transaction([
      sql`SELECT pg_advisory_xact_lock(1769307109)`,
      sql.query(CREATE_LAYOUT_TABLE, []),
    ]);
  });
  return store;
}
