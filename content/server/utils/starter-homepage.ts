import { getDatabaseInfo } from '#database/utils/couchdb'
import { getContentDatabaseName } from './database'
import { saveLocalizedPageDocument } from './content-pages-save'

/** Only the consuming app can opt in. Never create pages on a public read. */
export async function initializeStarterHomepage(starter: unknown): Promise<void> {
  if (!starter || typeof starter !== 'object' ||
    !('title' in starter) || typeof starter.title !== 'string' || !starter.title.trim() ||
    !('body' in starter) || !Array.isArray(starter.body) || !starter.body.length) return

  // Called after initializeDatabase installs _design/content. Any other
  // document (including a draft or history) or deletion means the site is in use.
  const info = await getDatabaseInfo(getContentDatabaseName())
  if (info.doc_count !== 1 || info.doc_del_count !== 0) return

  try {
    await saveLocalizedPageDocument({
      document: {
        path: '/',
        title: starter.title,
        seo: { title: starter.title, description: 'description' in starter ? starter.description : '' },
        layout: { spacing: 'none' },
        body: { type: 'minimal', value: starter.body },
        meta: 'meta' in starter ? starter.meta : {},
        publicationState: 'published',
      },
    }, { isCreate: true })
  } catch (error) {
    // Two workers can start together. Never retry a create as an update.
    if ((error as { statusCode?: number })?.statusCode !== 409) throw error
  }
}
