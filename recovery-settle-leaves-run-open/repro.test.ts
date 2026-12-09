import { EventType } from '@tanstack/ai'
import type { StreamChunk } from '@tanstack/ai'
import { createHarnessHost, defineHarness } from '@tanstack/ai-harness'
import { createHarnessHandler } from '@tanstack/ai-harness/server'
import { memoryPersistence } from '@tanstack/ai-persistence'
import { fakeText } from '@tanstack/ai/testing'

import { describe, expect, it } from 'vitest'

type Handler = (request: Request) => Promise<Response>

/** The `events` route's events from the start, up to and with `cursor`. */
async function eventsUpTo(handler: Handler, cursor: string) {
  const response = await handler(
    new Request('http://harness.test/events?threadId=t-1'),
  )
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  const frames: Array<{ cursor: string; event: StreamChunk }> = []
  let buffer = ''
  while (frames.at(-1)?.cursor !== cursor) {
    const read = await reader.read()
    if (read.done) break
    buffer += decoder.decode(read.value, { stream: true })
    let end = buffer.indexOf('\n\n')
    while (end !== -1) {
      const data = buffer
        .slice(0, end)
        .split('\n')
        .find((line) => line.startsWith('data: '))
      buffer = buffer.slice(end + 2)
      if (data !== undefined) {
        const frame = JSON.parse(data.slice('data: '.length))
        if ('event' in frame) frames.push(frame)
      }
      end = buffer.indexOf('\n\n')
    }
  }
  await reader.cancel()
  return frames.map((frame) => frame.event)
}

/**
 * The lifecycle of the turn in the feed up to the snapshot's cursor: its
 * runs, its operations, and its input's settle, in order.
 */
async function lifecycle(handler: Handler) {
  const snapshot = await (
    await handler(new Request('http://harness.test/snapshot?threadId=t-1'))
  ).json()
  const events = await eventsUpTo(handler, snapshot.cursor)
  const steps = events.flatMap((event): Array<string> => {
    if (event.type === EventType.RUN_STARTED) return ['RUN_STARTED']
    if (event.type === EventType.RUN_ERROR) return ['RUN_ERROR']
    if (event.type === EventType.RUN_FINISHED) {
      return [`RUN_FINISHED ${event.outcome?.type ?? 'final'}`]
    }
    if (event.type !== EventType.CUSTOM) return []
    const value = event.value as Record<string, any>
    if (event.name === 'harness.operation.started') {
      return ['operation.started']
    }
    if (event.name === 'harness.operation.resumed') {
      return ['operation.resumed']
    }
    if (event.name === 'harness.operation.finished') {
      return [`operation.finished ${value.status}`]
    }
    if (event.name === 'harness.input.settled') {
      return [
        `input.settled ${value.outcome}${value.error?.code ? ` ${value.error.code}` : ''}`,
      ]
    }
    return []
  })
  return { status: snapshot.status, steps }
}

function serve(
  host: ReturnType<typeof createHarnessHost>,
  adapter: ReturnType<typeof fakeText>,
  maxAttempts: number,
) {
  const harness = defineHarness({
    name: 'repro',
    adapter,
    durability: { maxAttempts },
  })
  const handler = createHarnessHandler({
    host,
    harness,
    openAccess: { user: { id: 'user-1' } },
  })
  /** Resolves once input `go` settled. */
  const settled = async () => {
    const session = await host.open(harness, { threadId: 't-1' })
    await session.settled({ inputId: 'go' })
  }
  return { harness, handler, settled }
}

async function prompt(handler: Handler) {
  const receipt = await handler(
    new Request('http://harness.test/control', {
      method: 'POST',
      body: JSON.stringify({
        threadId: 't-1',
        input: { op: 'prompt', message: 'Go.', inputId: 'go' },
      }),
    }),
  )
  expect(await receipt.json()).toMatchObject({ status: 'accepted' })
}

/**
 * The first host streams part of an answer and stops, as for a deploy. The
 * next host recovers the turn: with `maxAttempts: 1` it has no attempt left
 * and recovery settles it, with `maxAttempts: 2` recovery runs it again.
 */
async function stopThenRecover(maxAttempts: number) {
  const persistence = memoryPersistence()
  let markStreamed!: () => void
  const streamed = new Promise<void>((resolve) => (markStreamed = resolve))
  const stopped = fakeText()
  const stream = stopped.chatStream.bind(stopped)
  stopped.chatStream = async function* (options) {
    for await (const chunk of stream(options)) {
      yield chunk
      if (chunk.type === EventType.TEXT_MESSAGE_CONTENT) {
        markStreamed()
        const signal = options.request?.signal
        await new Promise((resolve) =>
          signal?.addEventListener('abort', resolve, { once: true }),
        )
        return
      }
    }
  }
  stopped.setResponses([{ text: 'Here is the start' }])
  const first = createHarnessHost({ persistence })
  await prompt(serve(first, stopped, maxAttempts).handler)
  await streamed
  await first.close({ recoverable: true })

  const second = createHarnessHost({ persistence })
  const recovered = fakeText()
  recovered.setResponses([{ text: 'Here is the rest.' }])
  const { harness, handler, settled } = serve(second, recovered, maxAttempts)
  await second.resumePending({ harnesses: [harness] })
  await settled()
  const result = await lifecycle(handler)
  await second.close()
  return result
}

describe('the event feed of a turn a host stopped in', () => {
  it('tells the feed which operation continues the turn when recovery runs it again (control)', async () => {
    const { status, steps } = await stopThenRecover(2)
    expect(status).toBe('idle')
    // The first host's run ends in no event of its own, but the feed says a
    // new operation continues it.
    expect(steps).toEqual([
      'operation.started',
      'RUN_STARTED',
      'operation.resumed',
      'operation.started',
      'RUN_STARTED',
      'RUN_FINISHED final',
      'input.settled completed',
      'operation.finished completed',
    ])
  })

  it('ends the run and the operation when recovery settles the turn', async () => {
    const { status, steps } = await stopThenRecover(1)
    expect(status).toBe('idle')
    // Today: ['operation.started', 'RUN_STARTED',
    //   'input.settled failed attempts_exhausted'].
    expect(steps).toEqual([
      'operation.started',
      'RUN_STARTED',
      'RUN_ERROR',
      'input.settled failed attempts_exhausted',
      'operation.finished failed',
    ])
  })
})

describe('the event feed of a turn that fails while it runs (control)', () => {
  it('ends the run and the operation', async () => {
    const host = createHarnessHost({ persistence: memoryPersistence() })
    const failing = fakeText()
    failing.setResponses([
      async () => {
        throw new Error('The model is down.')
      },
    ])
    const { handler, settled } = serve(host, failing, 1)
    await prompt(handler)
    await settled()
    const { status, steps } = await lifecycle(handler)
    expect(status).toBe('idle')
    expect(steps).toEqual([
      'operation.started',
      'RUN_ERROR',
      'input.settled failed',
      'operation.finished failed',
    ])
    await host.close()
  })
})
