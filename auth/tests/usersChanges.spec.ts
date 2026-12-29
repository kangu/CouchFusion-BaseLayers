import { afterEach, describe, expect, it, vi } from 'vitest'
import usersChanges from '../server/plugins/usersChanges'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function startFollower(fetchFeed: typeof fetch) {
  vi.stubGlobal('useRuntimeConfig', () => ({ couchUrl: 'http://localhost:5984', couchAdminAuth: 'test' }))
  vi.stubGlobal('fetch', fetchFeed)
  let close!: () => Promise<void>
  usersChanges({ hooks: { hook: (name, handler) => {
    if (name === 'close') close = handler
  } } })
  return close
}

describe('user changes follower shutdown', () => {
  it('cancels the locked body when aborting fetch does not interrupt the read', async () => {
    const cancel = vi.fn()
    const body = new ReadableStream<Uint8Array>({ cancel })
    // Model an already connected continuous feed independent of the fetch signal.
    const fetchFeed = vi.fn(async () => new Response(body))
    const close = startFollower(fetchFeed)
    await vi.waitFor(() => expect(body.locked).toBe(true))
    await close()
    expect(cancel).toHaveBeenCalledOnce()
    expect(body.locked).toBe(false)
    expect(fetchFeed).toHaveBeenCalledOnce()
  }, 1500)

  it('aborts an in-flight connection before it has a reader', async () => {
    let signal: AbortSignal | undefined
    const close = startFollower((_url, init) => new Promise((_resolve, reject) => {
      signal = init?.signal ?? undefined
      signal?.addEventListener('abort', () => reject(signal?.reason))
    }))
    await close()
    expect(signal?.aborted).toBe(true)
  })

  it('discards a response that arrives as shutdown starts', async () => {
    const cancel = vi.fn()
    const body = new ReadableStream<Uint8Array>({ cancel })
    const close = startFollower(async () => new Response(body))
    await close()
    expect(cancel).toHaveBeenCalledOnce()
    expect(body.locked).toBe(false)
  })

  it('clears a scheduled reconnect when the feed has ended', async () => {
    vi.useFakeTimers()
    const fetchFeed = vi.fn(async () => new Response(''))
    const close = startFollower(fetchFeed)
    await vi.advanceTimersByTimeAsync(1)
    await close()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(fetchFeed).toHaveBeenCalledOnce()
  })
})
