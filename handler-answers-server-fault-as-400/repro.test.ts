import type { WebSocketLike } from '@tanstack/ai'
import { createHarnessHost, defineHarness } from '@tanstack/ai-harness'
import {
  createHarnessHandler,
  handleHarnessSocket,
} from '@tanstack/ai-harness/server'
import {
  memoryLogStore,
  memoryPersistence,
  type LogStore,
} from '@tanstack/ai-persistence'
import { fakeText } from '@tanstack/ai/testing'
import { describe, expect, it } from 'vitest'

const fault = 'connect ECONNREFUSED 10.0.0.5:5432'

/** A log store whose `read` rejects with `fault` when `broken`. */
function logStore(broken: boolean): LogStore {
  const log = memoryLogStore()
  if (!broken) return log
  return new Proxy(log, {
    get(target, key) {
      if (key === 'read') return () => Promise.reject(new Error(fault))
      const value = Reflect.get(target, key)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

function setup(broken: boolean) {
  const { metadata } = memoryPersistence().stores
  const host = createHarnessHost({
    persistence: { stores: { log: logStore(broken), metadata } },
  })
  const harness = defineHarness({ name: 'faults', adapter: fakeText() })
  return { host, harness }
}

/** `POST /control` with `input`. Returns the status and the body. */
async function control(broken: boolean, input: unknown) {
  const { host, harness } = setup(broken)
  const handler = createHarnessHandler({
    host,
    harness,
    openAccess: { user: { id: 'user-1' } },
  })
  const response = await handler(
    new Request('http://harness.test/control', {
      method: 'POST',
      body: JSON.stringify({ threadId: 't-1', input }),
    }),
  )
  const body = await response.text()
  await host.close()
  return { status: response.status, body }
}

const prompt = { op: 'prompt', inputId: 'i-1', message: 'Hi.' }

describe('createHarnessHandler and a server fault', () => {
  it('accepts a prompt when the store works (control)', async () => {
    const { status } = await control(false, prompt)
    expect(status).toBeLessThan(300)
  })

  it('answers a bad request with 400 and its message (control)', async () => {
    const { status, body } = await control(false, { op: 'nope' })
    expect(status).toBe(400)
    expect(JSON.parse(body)).toEqual({ error: expect.any(String) })
  })

  it('answers a failing log store with a 5xx and no internal message', async () => {
    const { status, body } = await control(true, prompt)
    // Today: { status: 400, leaks: true }, the body is
    // { "error": "connect ECONNREFUSED 10.0.0.5:5432" }.
    expect({ status, leaks: body.includes('10.0.0.5') }).toEqual({
      status: 500,
      leaks: false,
    })
  })
})

describe('handleHarnessSocket and a server fault', () => {
  it('keeps the internal message out of the error frame', async () => {
    const { host, harness } = setup(true)
    const sent: Array<Record<string, unknown>> = []
    let gotError!: () => void
    const errored = new Promise<void>((resolve) => (gotError = resolve))
    const listeners: Record<string, Array<(event?: any) => void>> = {}
    const socket: WebSocketLike = {
      send: (data) => {
        const frame = JSON.parse(data)
        sent.push(frame)
        if (frame.type === 'harness.error') gotError()
      },
      close: () => listeners.close?.forEach((listener) => listener()),
      addEventListener: (type: string, listener: (event?: any) => void) => {
        ;(listeners[type] ??= []).push(listener)
      },
    }
    handleHarnessSocket({
      host,
      harness,
      socket,
      request: new Request('http://harness.test/socket'),
      openAccess: { user: { id: 'user-1' } },
    })
    for (const listener of listeners.message ?? []) {
      listener({
        data: JSON.stringify({ type: 'harness.subscribe', threadId: 't-1' }),
      })
    }
    await errored
    const error = sent.find((frame) => frame.type === 'harness.error')
    // Today: { code: 'internal', message: 'connect ECONNREFUSED 10.0.0.5:5432' }.
    expect(error).toMatchObject({ code: 'internal' })
    expect(String(error?.message)).not.toContain('10.0.0.5')
    await host.close()
  })
})
