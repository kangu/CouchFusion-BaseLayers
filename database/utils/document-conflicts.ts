/** Leaf metadata and application content returned by CouchDB. */
export interface ConflictLeaf { _id: string; _rev: string; _deleted?: boolean; [key: string]: any }
/** Authenticated transport scoped to a document, with a database bulk endpoint. */
export type ConflictRequest = (suffix: string, init?: { method: string; body: string }) => Promise<any>;
/** Read every leaf, rejecting missing revisions instead of silently omitting them. */
export const readConflictLeaves = async (request: ConflictRequest): Promise<ConflictLeaf[]> => {
  const rows = await request('?open_revs=all');
  if (!Array.isArray(rows) || rows.some(row => !row.ok?._rev)) throw Error('Revisions unavailable. Refresh before resolving.');
  return rows.map(row => row.ok);
};
/** Return editable application fields, excluding server-managed metadata. */
export const conflictContent = (doc: Record<string, unknown>) => Object.fromEntries(Object.entries(doc).filter(([key]) => !key.startsWith('_')));
/** Compare the full snapshot, including deleted leaves. */
const same = (leaves: ConflictLeaf[], expected: string[]) => JSON.stringify(leaves.map(doc => doc._rev).sort()) === JSON.stringify([...expected].sort());
/** Save before discarding branches; report partial outcomes and verify the surviving revision. */
export const resolveConflict = async (request: ConflictRequest, expected: string[], selectedRev: string, merged?: Record<string, unknown>) => {
  const before = await readConflictLeaves(request);
  if (!same(before, expected)) throw Error('Revisions changed. Refresh and review again.');
  const active = before.filter(doc => !doc._deleted);
  if (active.length < 2 || !active.some(doc => doc._rev === selectedRev)) throw Error('Select a live conflicting revision.');
  if (merged && (Array.isArray(merged) || Object.keys(merged).some(key => key.startsWith('_')))) throw Error('Use application fields only.');
  const selected = await request(`?rev=${encodeURIComponent(selectedRev)}&attachments=true`);
  if (selected._rev !== selectedRev || selected._deleted) throw Error('Selected revision unavailable.');
  if (Object.values(selected._attachments ?? {}).some((a: any) => typeof a.data !== 'string')) throw Error('Attachment bytes unavailable; nothing saved.');
  if (!same(await readConflictLeaves(request), expected)) throw Error('Revisions changed. Refresh and review again.');
  const saved = await request('', { method: 'PUT', body: JSON.stringify({ ...(merged ?? conflictContent(selected)), _id: selected._id, _rev: selectedRev, ...(selected._attachments ? { _attachments: selected._attachments } : {}) }) });
  if (!saved.ok || !saved.rev) throw Error('Save unconfirmed. Refresh to inspect current state.');
  let failed = false;
  try {
    if (!same(await readConflictLeaves(request), expected.map(rev => rev === selectedRev ? saved.rev : rev))) return { resolved: false, message: 'Result saved; revisions changed. No branches discarded. Refresh and review.' };
    const discarded = active.filter(doc => doc._rev !== selectedRev);
    const results = await request('/_bulk_docs', { method: 'POST', body: JSON.stringify({ docs: discarded.map(doc => ({ _id: doc._id, _rev: doc._rev, _deleted: true })) }) });
    failed = !Array.isArray(results) || results.length !== discarded.length || results.some(row => !row.ok || row.error);
  } catch { failed = true; }
  try {
    const remaining = (await readConflictLeaves(request)).filter(doc => !doc._deleted);
    const resolved = !failed && remaining.length === 1 && remaining[0]?._rev === saved.rev;
    return { resolved, message: resolved ? 'Verified: one live revision remains on this server.' : 'Result saved; cleanup incomplete or concurrent changes detected. Refresh and review.' };
  } catch { return { resolved: false, message: 'Result saved; verification failed. Refresh to inspect remaining revisions.' }; }
};
