import { useRuntimeConfig } from '#database/http'
import { initializeDatabase, validateCouchDBEnvironment } from '#database/utils/couchdb'
import { contentDesignDocument } from '../../utils/design-documents'
import { refreshLlmTranslationsRuntimeConfig } from '../utils/llm-translations-config'
import { initializeStarterHomepage } from '../utils/starter-homepage'

async function initializeContentLayer(): Promise<void> {
    console.log('🧩 Initializing CouchDB for content layer...')

    try {
        validateCouchDBEnvironment()

        const runtimeConfig = useRuntimeConfig()
        const dbLoginPrefix = runtimeConfig.dbLoginPrefix

        if (!dbLoginPrefix) {
            throw new Error('Missing dbLoginPrefix runtime configuration for content layer')
        }

        const contentDatabaseName = `${dbLoginPrefix}-content`

        await initializeDatabase(contentDatabaseName, [contentDesignDocument])
        await initializeStarterHomepage(runtimeConfig.content?.starterHomepage)
        await refreshLlmTranslationsRuntimeConfig()

        console.log(`📄 Content database ready: ${contentDatabaseName}`)
    } catch (error) {
        console.error('💥 Content layer initialization failed:', error)
    }
}

// Nitro 2 and 3 both pass the hook registry to a plain server plugin.
interface ServerApp {
    hooks: {
        hook(name: 'request', handler: (event: { path: string }) => Promise<void> | undefined): () => void
    }
}

export default (nitroApp: ServerApp) => {
    const ready = initializeContentLayer()
    if (!useRuntimeConfig().content?.starterHomepage) return ready

    // Nitro can accept requests while plugins are still starting. Share the
    // first write across concurrent visitors, then remove the hook entirely.
    const detach = nitroApp.hooks.hook('request', (event) => {
        const path = event.path.split('?', 1)[0]
        if (path === '/' || path === '/api/content/pages') return ready
    })
    return ready.finally(detach)
}
