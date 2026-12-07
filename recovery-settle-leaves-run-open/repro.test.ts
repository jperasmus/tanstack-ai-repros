import { EventType } from '@tanstack/ai'
import type { StreamChunk } from '@tanstack/ai'
import { createHarnessHost, defineHarness } from '@tanstack/ai-harness'
import { createHarnessHandler } from '@tanstack/ai-harness/server'
import { memoryPersistence } from '@tanstack/ai-persistence'
import { fakeText } from '@tanstack/ai/testing'
import { expect, test } from 'vitest'

interface Frame {
  cursor: string
  event: StreamChunk
}

/** The `events` route's frames from the start, up to and with `cursor`. */
async function framesUpTo(
  handler: (request: Request) => Promise<Response>,
  cursor: string,
) {
  const response = await handler(
    new Request('http://harness.test/events?threadId=t-1'),
  )
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  const frames: Array<Frame> = []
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

test('a turn that recovery gives up on ends its run and its operation', async () => {
  const persistence = memoryPersistence()
  const durability = { maxAttempts: 1 }

  // The first host streams part of an answer, then stops for a deploy.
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
  const firstHarness = defineHarness({
    name: 'repro',
    adapter: stopped,
    durability,
  })
  const firstHandler = createHarnessHandler({
    host: first,
    harness: firstHarness,
    openAccess: { user: { id: 'user-1' } },
  })
  const receipt = await firstHandler(
    new Request('http://harness.test/control', {
      method: 'POST',
      body: JSON.stringify({
        threadId: 't-1',
        input: { op: 'prompt', message: 'Go.', inputId: 'go' },
      }),
    }),
  )
  expect(await receipt.json()).toMatchObject({ status: 'accepted' })
  await streamed
  await first.close({ recoverable: true })

  // The next host finds the turn with no attempt left and settles it.
  const second = createHarnessHost({ persistence })
  const secondHarness = defineHarness({
    name: 'repro',
    adapter: fakeText(),
    durability,
  })
  const handler = createHarnessHandler({
    host: second,
    harness: secondHarness,
    openAccess: { user: { id: 'user-1' } },
  })
  await second.resumePending({ harnesses: [secondHarness] })
  const snapshot = await (
    await handler(new Request('http://harness.test/snapshot?threadId=t-1'))
  ).json()
  expect(snapshot).toMatchObject({ status: 'idle', activeOperations: [] })

  const events = await framesUpTo(handler, snapshot.cursor)
  const named = (name: string) =>
    events.filter(
      (event) => event.type === EventType.CUSTOM && event.name === name,
    )
  // The feed has the turn's start and its run start...
  expect(named('harness.operation.started')).toHaveLength(1)
  expect(events.map((event) => event.type)).toContain(EventType.RUN_STARTED)
  // ...and the input settles failed.
  expect(named('harness.input.settled')).toMatchObject([
    {
      value: {
        inputId: 'go',
        outcome: 'failed',
        error: { code: 'attempts_exhausted' },
      },
    },
  ])
  // Expected: the run and the operation end too, as they do when a turn
  // fails while it runs. Today the feed ends at harness.input.settled:
  // no RUN_ERROR and no harness.operation.finished.
  expect(events.map((event) => event.type)).toContain(EventType.RUN_ERROR)
  expect(named('harness.operation.finished')).toMatchObject([
    { value: { status: 'failed' } },
  ])
  await second.close()
})
