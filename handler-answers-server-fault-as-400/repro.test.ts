import { createHarnessHost, defineHarness } from '@tanstack/ai-harness'
import { createHarnessHandler } from '@tanstack/ai-harness/server'
import { memoryLogStore, memoryPersistence } from '@tanstack/ai-persistence'
import { fakeText } from '@tanstack/ai/testing'
import { describe, expect, it } from 'vitest'

describe('createHarnessHandler and a server fault', () => {
  it('answers a failing log store with a 5xx and no internal message', async () => {
    const { metadata } = memoryPersistence().stores
    const base = memoryLogStore()
    const log = new Proxy(base, {
      get(target, key) {
        if (key === 'read') {
          return () =>
            Promise.reject(new Error('connect ECONNREFUSED 10.0.0.5:5432'))
        }
        const value = Reflect.get(target, key)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    const harness = defineHarness({ name: 'faults', adapter: fakeText() })
    const host = createHarnessHost({
      persistence: { stores: { log, metadata } },
    })
    const handler = createHarnessHandler({
      host,
      harness,
      openAccess: { user: { id: 'user-1' } },
      media: { secret: 'repro-media-secret-of-at-least-32-bytes!' },
    })

    const response = await handler(
      new Request('http://harness.test/control', {
        method: 'POST',
        body: JSON.stringify({
          threadId: 't-1',
          input: { op: 'prompt', inputId: 'i-1', message: 'Hi.' },
        }),
      }),
    )
    const body = await response.text()

    // Expected: a 5xx, and the message stays on the server.
    // Today: { status: 400, leaks: true }.
    expect({
      status: response.status,
      leaks: body.includes('10.0.0.5'),
    }).toEqual({
      status: 500,
      leaks: false,
    })
    await host.close()
  })
})
