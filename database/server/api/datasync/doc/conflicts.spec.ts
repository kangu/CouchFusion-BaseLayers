import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { H3Event } from '#database/http';
import { RemoteFetchError } from '#database/utils/remote-fetch';
import { REMOTE_HOST_ALLOWLIST_ERROR } from '#database/utils/remote-host';

vi.mock('#auth/server/utils/assert-admin-session', () => ({ assertAdminSession: vi.fn() }));

let requestBody: Record<string, unknown>;
let runtimeConfig: Record<string, unknown>;

vi.mock('#database/http', async importOriginal => ({
  ...await importOriginal<typeof import('#database/http')>(),
  readBody: async () => requestBody,
  useRuntimeConfig: () => runtimeConfig,
}));

vi.mock('#database/utils/remote-fetch', async importOriginal => ({
  ...await importOriginal<typeof import('#database/utils/remote-fetch')>(),
  remoteFetch: (url: string, init: RequestInit) => fetch(url, init),
}));

const event = (headers: Record<string, string> = {}): H3Event => ({
  node: {
    req: {
      headers: {
        host: 'app.example.com',
        origin: 'https://app.example.com',
        'x-forwarded-proto': 'https',
        'sec-fetch-site': 'same-origin',
        ...headers,
      },
      socket: {},
    },
  },
} as unknown as H3Event);

beforeEach(() => {
  requestBody = { side: 'remote', host: 'https://db.example.com', username: 'fixture', password: 'fixture', dbName: 'fixture', docId: 'page-/index', action: 'inspect' };
  runtimeConfig = { datasync: { allowedHosts: 'db.example.com' } };
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('negotiates JSON instead of parsing CouchDB multipart revisions', async () => {
  const transport = vi.fn(async (_url: string, init: RequestInit) => new Response(init.headers && (init.headers as Record<string, string>).Accept === 'application/json' ? JSON.stringify([{ ok: { _rev: '2-a' } }]) : '--boundary\r\n'));
  vi.stubGlobal('fetch', transport);
  const { default: handler } = await import('./conflicts.post');
  expect(await handler(event())).toEqual({ leaves: [{ _rev: '2-a' }] });
  expect(transport.mock.calls[0]![0]).toContain('/page-%2Findex?open_revs=all');
  expect(transport.mock.calls[0]![1].method).toBeUndefined();
});

it('rejects a host outside the configured allowlist before any network call', async () => {
  runtimeConfig = { datasync: { allowedHosts: 'other.example.com' } };
  const transport = vi.fn();
  vi.stubGlobal('fetch', transport);
  const { default: handler } = await import('./conflicts.post');
  await expect(handler(event())).rejects.toMatchObject({
    statusCode: 400,
    statusMessage: REMOTE_HOST_ALLOWLIST_ERROR,
  });
  expect(transport).not.toHaveBeenCalled();
});

it('rejects a cross-origin mutation before any network call', async () => {
  const transport = vi.fn();
  vi.stubGlobal('fetch', transport);
  const { default: handler } = await import('./conflicts.post');
  await expect(handler(event({ origin: 'https://evil.example.com' }))).rejects.toMatchObject({
    statusCode: 403,
    statusMessage: 'Same-origin request required.',
  });
  expect(transport).not.toHaveBeenCalled();
});

it('returns a generic error without the remote response body', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const transport = vi.fn(async () => new Response(JSON.stringify({ error: 'unauthorized', reason: 'secret upstream detail' }), { status: 401 }));
  vi.stubGlobal('fetch', transport);
  const { default: handler } = await import('./conflicts.post');
  const error = await handler(event()).catch((caught: unknown) => caught);
  expect(error).toMatchObject({
    statusCode: 502,
    statusMessage: 'The remote server refused the username or password.',
  });
  expect(JSON.stringify(error)).not.toContain('secret upstream detail');
});

it('maps safe-transport failures to generic errors without leaking the address', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const transport = vi.fn(async () => {
    throw new RemoteFetchError('blocked-address', 'https://db.example.com secret detail');
  });
  vi.stubGlobal('fetch', transport);
  const { default: handler } = await import('./conflicts.post');
  const error = await handler(event()).catch((caught: unknown) => caught);
  expect(error).toMatchObject({
    statusCode: 400,
    statusMessage: 'The remote address is not permitted.',
  });
  expect(JSON.stringify(error)).not.toContain('secret detail');
});
