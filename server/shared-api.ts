import { MAX_LAYOUT_BYTES, parseSharedLayout } from '../src/sharedLayout.ts';
import type { LayoutStore } from './layout-store.ts';

const json = (body: unknown, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});

export function createSharedApi(getStore: () => LayoutStore | null) {
  return async (request: Request): Promise<Response> => {
    if (!['GET', 'PUT'].includes(request.method)) {
      const response = json({ error: '지원하지 않는 요청입니다.' }, 405);
      response.headers.set('Allow', 'GET, PUT');return response;
    }
    let payload: { revision: number; layout: ReturnType<typeof parseSharedLayout> } | undefined;
    if (request.method === 'PUT') {
      const origin = request.headers.get('origin');
      if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
        return json({ error: '사이트에서 저장해 주세요.' }, 403);
      }
      if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
        return json({ error: 'JSON 형식으로 저장해 주세요.' }, 415);
      }
      if (Number(request.headers.get('content-length')) > MAX_LAYOUT_BYTES) return json({ error: '배치가 2MB를 초과합니다.' }, 413);
      const text = await request.text();
      if (new TextEncoder().encode(text).length > MAX_LAYOUT_BYTES) return json({ error: '배치가 2MB를 초과합니다.' }, 413);
      try {
        const value = JSON.parse(text);
        if (!value || !Number.isSafeInteger(value.revision) || value.revision < 0 || value.revision >= 2147483647) throw new Error('배치 버전이 올바르지 않습니다.');
        payload = { revision: value.revision, layout: parseSharedLayout(value.layout) };
      } catch (error) {
        return json({ error: error instanceof SyntaxError ? '배치 JSON이 올바르지 않습니다.' : error instanceof Error ? error.message : '배치 정보가 올바르지 않습니다.' }, 400);
      }
    }
    try {
      const store = getStore();
      if (!store) return json({ code: 'DATABASE_NOT_CONFIGURED', error: '공용 DB가 연결되지 않았습니다. Vercel의 DATABASE_URL 설정과 재배포를 확인해 주세요.' }, 503);
      if (!payload) return json(await store.read());
      const saved = await store.save(payload.layout, payload.revision);
      return saved ? json(saved) : json({ code: 'CONFLICT', error: '다른 사람이 먼저 저장했습니다. 최신 공용 배치를 확인해 주세요.', current: await store.read() }, 409);
    } catch {
      // Connection strings and database exception details never reach clients.
      return json({ code: 'DATABASE_UNAVAILABLE', error: '공용 DB에 연결하지 못했습니다. 브라우저의 배치는 유지됩니다. 잠시 후 다시 시도해 주세요.' }, 503);
    }
  };
}
