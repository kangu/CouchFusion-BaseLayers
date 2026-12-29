import { readBrowserSession } from '#database/utils/browser-session'
import { createError, createEventStream, defineEventHandler, setHeaders } from '#database/http'
import { validateCouchSession } from '../utils/couchSession'
import { usersHub } from '../utils/usersHub'

export default defineEventHandler(async (event) => {
  const user = await validateCouchSession(readBrowserSession(event))
  if (!user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized: Invalid or missing AuthSession cookie'
    })
  }

  setHeaders(event, {
    'X-Accel-Buffering': 'no'
  })
  const stream = createEventStream(event)
  const send = (data: string) => {
    void stream.push(data).catch(() => stream.close())
  }
  const unsubscribe = usersHub.registerSSE(user.name, send)
  const heartbeat = setInterval(() => {
    send(JSON.stringify({ type: 'ping', timestamp: new Date().toISOString() }))
  }, 30_000)
  stream.onClosed(() => {
    clearInterval(heartbeat)
    unsubscribe()
  })
  send(JSON.stringify({
    type: 'connected',
    user: { name: user.name, roles: user.roles },
    timestamp: new Date().toISOString(),
    message: 'Connected to user changes stream'
  }))
  return stream.send()
})
