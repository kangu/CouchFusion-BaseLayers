import { dirname, relative, sep } from 'node:path'
import type { Plugin } from 'vite'

const tailwindImport = /@import\s+["']tailwindcss["']\s*;/

/**
 * Registers admin workspace Vue files as Tailwind v4 source files for a consuming app.
 */
export const createAdminWorkspaceTailwindSourcePlugin = (
  sourceDirectory: string,
): Plugin => ({
  name: 'admin-workspace:tailwind-source',
  enforce: 'pre',
  transform: (code, id) => {
    const [stylesheetId = ''] = id.split('?', 1)

    if (!stylesheetId.endsWith('.css') || !tailwindImport.test(code)) {
      return null
    }

    const sourcePath = relative(dirname(stylesheetId), sourceDirectory)
      .split(sep)
      .join('/')
    const directive = `@source "${sourcePath}";`

    if (code.includes(directive)) {
      return null
    }

    return {
      code: code.replace(tailwindImport, (match) => `${match}\n${directive}`),
      map: null,
    }
  },
})
