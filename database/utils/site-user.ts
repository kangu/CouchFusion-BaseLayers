export function hasSiteAdminRole(roles: unknown): boolean {
  return Array.isArray(roles) && (roles.includes('admin') || roles.includes('_admin'))
}

/**
 * CouchDB sessions are shared across ports on the same host. An editor's
 * username must belong to this site's prefix, even when given a valid cookie.
 * Administrator accounts keep their existing server-wide access.
 */
export function isEditorOutsideSite(name: string | null | undefined, roles: unknown, prefix: unknown): boolean {
  if (!Array.isArray(roles) || !roles.includes('editor') || hasSiteAdminRole(roles)) {
    return false
  }
  return typeof prefix !== 'string' || !prefix || !name || !name.startsWith(prefix) || name === prefix
}
