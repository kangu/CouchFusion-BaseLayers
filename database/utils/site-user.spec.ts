import { describe, expect, it } from 'vitest'
import { hasSiteAdminRole, isEditorOutsideSite } from './site-user'

describe('site content permissions', () => {
  it('only enables site-wide tools for administrators', () => {
    for (const roles of [undefined, [], ['auth'], ['editor'], 'admin']) {
      expect(hasSiteAdminRole(roles)).toBe(false)
    }
    for (const roles of [['_admin'], ['admin'], ['editor', 'admin']]) {
      expect(hasSiteAdminRole(roles)).toBe(true)
    }
  })

  it('requires an exact site prefix and a non-empty local name for editors', () => {
    expect(isEditorOutsideSite('ab-writer', ['editor'], 'ab-')).toBe(false)
    for (const user of ['ab-', 'abc-writer', 'cd-writer', 'writer', null]) {
      expect(isEditorOutsideSite(user, ['editor'], 'ab-')).toBe(true)
    }
    expect(isEditorOutsideSite('ab-writer', ['editor'], '')).toBe(true)
    expect(isEditorOutsideSite('admin', ['admin', 'editor'], 'ab-')).toBe(false)
  })
})
