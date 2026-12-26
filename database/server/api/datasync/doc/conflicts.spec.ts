import { afterEach, expect, it, vi } from 'vitest';
vi.mock('#auth/server/utils/assert-admin-session', () => ({ assertAdminSession: vi.fn() }));
vi.mock('#database/http', async importOriginal => ({
  ...await importOriginal<typeof import('#database/http')>(),
  readBody: async () => ({ side: 'remote', host: 'https://db.example.com', username: 'fixture', password: 'fixture', dbName: 'fixture', docId: 'page-/index', action: 'inspect' }),
}));
afterEach(() => vi.unstubAllGlobals());
it('negotiates JSON instead of parsing CouchDB multipart revisions', async () => {
  vi.stubGlobal('useRuntimeConfig', () => ({}));
  const transport = vi.fn(async (_url, init) => new Response(init.headers.Accept === 'application/json' ? JSON.stringify([{ ok: { _rev: '2-a' } }]) : '--boundary\r\n'));
  vi.stubGlobal('fetch', transport);
  const { default: handler } = await import('./conflicts.post');
  expect(await handler({} as never)).toEqual({ leaves: [{ _rev: '2-a' }] });
  expect(transport.mock.calls[0]![0]).toContain('/page-%2Findex?open_revs=all');
  expect(transport.mock.calls[0]![1].method).toBeUndefined();
});
