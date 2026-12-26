import { createError, defineEventHandler, readBody, useRuntimeConfig } from '#database/http';
import { assertAdminSession } from '#auth/server/utils/assert-admin-session';
import { isValidDbName, isValidDocId } from '#database/utils/conflict-resolution';
import { normalizeRemoteHost } from '#database/utils/remote-host';
import { readConflictLeaves, resolveConflict, type ConflictRequest } from '#database/utils/document-conflicts';
/** Admin-only inspection and reviewed resolution of one document on one server. */
export default defineEventHandler(async event => {
  await assertAdminSession(event);
  const body = await readBody<{
    side: string; dbName: string; docId: string;
    host?: string; username?: string; password?: string;
    action: string; expected?: string[]; selectedRev?: string; merged?: Record<string, unknown>;
  }>(event);
  if (!body || !['local', 'remote'].includes(body.side) || !isValidDbName(body.dbName) || !isValidDocId(body.docId)) throw createError({ statusCode: 400, statusMessage: 'Server, database and ordinary document required.' });
  const config = useRuntimeConfig();
  const base = body.side === 'remote' ? normalizeRemoteHost(body.host ?? '') : String(config.couchUrl ?? '').replace(/\/+$/, '');
  const auth = body.side === 'remote' && typeof body.username === 'string' && typeof body.password === 'string' && body.username && body.password ? Buffer.from(`${body.username}:${body.password}`).toString('base64') : body.side === 'local' ? process.env.COUCHDB_ADMIN_AUTH : '';
  if (!base || !auth) throw createError({ statusCode: 400, statusMessage: 'Connection configuration missing.' });
  const db = `${base}/${encodeURIComponent(body.dbName)}`;
  const doc = `${db}/${encodeURIComponent(body.docId)}`;
  const request: ConflictRequest = async (suffix, init) => {
    const response = await fetch(suffix === '/_bulk_docs' ? `${db}/_bulk_docs` : `${doc}${suffix}`, { ...init, headers: { Accept: 'application/json', Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw createError({ statusCode: response.status, statusMessage: response.status === 409 ? 'Revisions changed. Refresh and review again.' : 'CouchDB request failed. Refresh to inspect current state.' });
    return response.json();
  };
  if (body.action === 'inspect') return { leaves: await readConflictLeaves(request) };
  if (body.action !== 'resolve' || !Array.isArray(body.expected) || !body.expected.every((rev: unknown) => typeof rev === 'string') || typeof body.selectedRev !== 'string' || (body.merged !== undefined && (!body.merged || typeof body.merged !== 'object' || Array.isArray(body.merged)))) throw createError({ statusCode: 400, statusMessage: 'Invalid resolution request.' });
  try { return await resolveConflict(request, body.expected, body.selectedRev, body.merged); }
  catch (error: any) { throw createError({ statusCode: error.statusCode ?? 409, statusMessage: error.message }); }
});
