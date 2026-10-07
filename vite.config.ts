import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { database } from './server/database.ts';
import { createSharedApi } from './server/shared-api.ts';
import { MAX_LAYOUT_BYTES } from './src/sharedLayout.ts';

// Run the same handler locally as on Vercel. Secrets stay in this Node process;
// only VITE_-prefixed values are eligible for the client bundle.
function sharedApi(): Plugin {
  const handle = createSharedApi(database);
  return { name: 'labspace-shared-api', configureServer(server) {
    server.middlewares.use('/api/layout', async (req, res) => {
      try {
        const chunks: Buffer[] = [];let bytes = 0;
        for await (const chunk of req) {
          const buffer = Buffer.from(chunk);bytes += buffer.length;
          if (bytes > MAX_LAYOUT_BYTES) { res.writeHead(413, { 'Content-Type': 'application/json' });res.end(JSON.stringify({ error: '배치가 2MB를 초과합니다.' }));return; }
          chunks.push(buffer);
        }
        const headers = new Headers();
        for (const [name, value] of Object.entries(req.headers)) if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
        const response = await handle(new Request(`http://${req.headers.host}/api/layout`, {
          method: req.method, headers, body: req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks).toString('utf8'),
        }));
        res.writeHead(response.status, Object.fromEntries(response.headers));res.end(await response.text());
      } catch { res.writeHead(500, { 'Content-Type': 'application/json' });res.end(JSON.stringify({ error: '공용 배치 요청을 처리하지 못했습니다.' })); }
    });
  } };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  if (!process.env.DATABASE_URL && env.DATABASE_URL) process.env.DATABASE_URL = env.DATABASE_URL;
  if (!process.env.POSTGRES_URL && env.POSTGRES_URL) process.env.POSTGRES_URL = env.POSTGRES_URL;
  return {
  plugins: [react(), sharedApi()],
  build: {
    rollupOptions: { output: { manualChunks(id) {
      if (id.includes('node_modules/three/') || id.includes('node_modules/@react-three/')) return 'three';
    } } },
  },
};
});
