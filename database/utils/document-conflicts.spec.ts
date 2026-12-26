import { describe, it, expect, vi } from 'vitest';
import { resolveConflict, type ConflictRequest } from './document-conflicts';

const leaf = (rev: string) => ({ _id: 'doc', _rev: rev, title: rev });
const fixture = () => {
  let leaves = [leaf('2-a'), leaf('2-b')];
  const request = vi.fn<ConflictRequest>(async (path, init) => {
    if (path.includes('open_revs')) return leaves.map(ok => ({ ok }));
    if (!init) return { ...leaf('2-b'), _attachments: { 'file.torrent': { data: 'YQ==', content_type: 'application/octet-stream' } } };
    if (init.method === 'PUT') { leaves = [leaf('3-merged'), leaf('2-a')]; return { ok: true, rev: '3-merged' }; }
    leaves = [leaf('3-merged')];
    return [{ ok: true, rev: '3-deleted' }];
  });
  return { request };
};
describe('safe conflict resolution', () => {
  it('rejects stale review before any writes', async () => {
    const { request } = fixture();
    await expect(resolveConflict(request, ['1-old'], '2-b')).rejects.toThrow(/changed/);
    expect(request.mock.calls.every(([, init]) => !init)).toBe(true);
  });
  it('saves selected attachment bytes before discarding other leaves and verifies', async () => {
    const { request } = fixture();
    const result = await resolveConflict(request, ['2-a', '2-b'], '2-b', { title: 'merged' });
    expect(result.resolved).toBe(true);
    const put = request.mock.calls.find(([, init]) => init?.method === 'PUT')!;
    expect(JSON.parse(put[1]!.body)._attachments['file.torrent'].data).toBe('YQ==');
    expect(JSON.parse(put[1]!.body).title).toBe('merged');
  });
  it('does not discard any branch when attachment fetch fails', async () => {
    const { request } = fixture();
    request.mockImplementation(async path => { if (path.includes('open_revs')) return [{ ok: leaf('2-a') }, { ok: leaf('2-b') }]; throw Error('attachment unavailable'); });
    await expect(resolveConflict(request, ['2-a', '2-b'], '2-b')).rejects.toThrow('attachment unavailable');
    expect(request.mock.calls.every(([, init]) => !init)).toBe(true);
  });
  it('reports partial cleanup without claiming resolution', async () => {
    const { request } = fixture();
    const original = request.getMockImplementation()!;
    request.mockImplementation(async (path, init) => init?.method === 'POST' ? [{ error: 'conflict' }] : original(path, init));
    expect((await resolveConflict(request, ['2-a', '2-b'], '2-b')).resolved).toBe(false);
  });
});

describe('concurrent and verification safety', () => {
  it('does not discard branches introduced during the write', async () => {
    const { request } = fixture();
    const original = request.getMockImplementation()!;
    let saved = false;
    request.mockImplementation(async (path, init) => {
      if (saved && path.includes('open_revs')) return [{ ok: leaf('3-merged') }, { ok: leaf('2-a') }, { ok: leaf('2-concurrent') }];
      const result = await original(path, init);
      if (init?.method === 'PUT') saved = true;
      return result;
    });
    expect((await resolveConflict(request, ['2-a','2-b'], '2-b')).resolved).toBe(false);
    expect(request.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });
  it('does not claim resolution if final verification is unavailable', async () => {
    const { request } = fixture();
    const original = request.getMockImplementation()!;
    let cleaned = false;
    request.mockImplementation(async (path, init) => {
      if (cleaned) throw Error('offline');
      const result = await original(path, init);
      if (init?.method === 'POST') cleaned = true;
      return result;
    });
    expect((await resolveConflict(request, ['2-a','2-b'], '2-b')).resolved).toBe(false);
  });
  it('rejects attachment stubs before saving', async () => {
    const { request } = fixture();
    const original = request.getMockImplementation()!;
    request.mockImplementation(async (path, init) => path.includes('attachments=true') ? {...leaf('2-b'), _attachments:{'file':{stub:true}}} : original(path, init));
    await expect(resolveConflict(request, ['2-a','2-b'], '2-b')).rejects.toThrow(/Attachment bytes/);
    expect(request.mock.calls.some(([, init]) => init)).toBe(false);
  });
});

describe('save failure', () => {
  it('never discards branches after a rejected result write', async () => {
    const { request } = fixture();
    const original = request.getMockImplementation()!;
    request.mockImplementation(async (path, init) => { if (init?.method === 'PUT') throw Error('write conflict'); return original(path, init); });
    await expect(resolveConflict(request, ['2-a','2-b'], '2-b')).rejects.toThrow('write conflict');
    expect(request.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });
});
