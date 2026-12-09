import { EventType, toolDefinition } from '@tanstack/ai'
import { ChatClient, fetchServerSentEvents } from '@tanstack/ai-client'
import { createHarnessHost, defineHarness } from '@tanstack/ai-harness'
import { createHarnessHandler } from '@tanstack/ai-harness/server'
import { memoryPersistence } from '@tanstack/ai-persistence'
import { fakeText } from '@tanstack/ai/testing'
import type { FakeResponseStep } from '@tanstack/ai/testing'
import { expect } from 'vitest'
import { z } from 'zod'

const deploy = toolDefinition({
  name: 'deploy',
  description: 'Deploy. Needs approval.',
  needsApproval: true,
  inputSchema: z.object({ env: z.string() }),
}).server(async () => ({ ok: true }))

export const approval = [{ kind: 'server-tool-approval', status: 'pending' }]

/**
 * A stream transform that passes each `data:` event of an SSE body through
 * `rewrite`, and every other line as it is.
 */
export function eachEvent(
  rewrite: (event: Record<string, any>) => Record<string, any>,
) {
  let rest = ''
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()
  const line = (text: string) =>
    text.startsWith('data: ')
      ? `data: ${JSON.stringify(rewrite(JSON.parse(text.slice('data: '.length))))}`
      : text
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n')
      rest = lines.pop() ?? ''
      for (const text of lines) {
        controller.enqueue(encoder.encode(`${line(text)}\n`))
      }
    },
    flush(controller) {
      if (rest) controller.enqueue(encoder.encode(line(rest)))
    },
  })
}

/**
 * A ChatClient on `POST run` sends 'Hi.'. With `steer`, another tab steers
 * the turn while its first model call runs. With `through`, the client reads
 * the stream through that transform. Returns the runs of the stream as the
 * server sent it and the client's interrupts at the end.
 */
export async function run({
  steer,
  through,
}: {
  steer: boolean
  through?: () => TransformStream<Uint8Array, Uint8Array>
}) {
  let called!: () => void
  const modelCalled = new Promise<void>((resolve) => (called = resolve))
  let reply!: () => void
  const replied = new Promise<void>((resolve) => (reply = resolve))
  const ending: FakeResponseStep = {
    toolCalls: [{ name: 'deploy', input: { env: 'prod' } }],
  }
  const fake = fakeText()
  fake.setResponses(
    steer
      ? [
          async () => {
            called()
            await replied
            return { text: 'Hello.' }
          },
          // The steer runs after the first call and ends on an approval.
          ending,
        ]
      : [ending],
  )
  const host = createHarnessHost({ persistence: memoryPersistence() })
  const harness = defineHarness({
    name: 'repro',
    adapter: fake,
    tools: [deploy],
    busy: 'steer',
  })
  const handler = createHarnessHandler({
    host,
    harness,
    openAccess: { user: { id: 'user-1' } },
  })
  const bodies: Array<Promise<string>> = []
  const client = new ChatClient({
    threadId: 't-1',
    connection: fetchServerSentEvents('http://harness.test/run', {
      fetchClient: async (input, init) => {
        const response = await handler(new Request(input, init))
        if (!response.body) return response
        const [mine, theirs] = response.body.tee()
        bodies.push(new Response(mine).text())
        const body = through ? theirs.pipeThrough(through()) : theirs
        return new Response(body, response)
      },
    }),
  })

  const sending = client.sendMessage('Hi.')
  if (steer) {
    await modelCalled
    const receipt = await handler(
      new Request('http://harness.test/control', {
        method: 'POST',
        body: JSON.stringify({
          threadId: 't-1',
          input: { op: 'steer', message: 'Then deploy to prod.' },
        }),
      }),
    )
    expect(await receipt.json()).toMatchObject({ status: 'accepted' })
    reply()
  }
  await sending
  await host.close()

  const runs = (await Promise.all(bodies))
    .flatMap((body) => body.split('\n'))
    .filter((line) => line.startsWith('data: '))
    .map((line) => JSON.parse(line.slice('data: '.length)))
    .filter(
      (event) =>
        event.type === EventType.RUN_STARTED ||
        event.type === EventType.RUN_FINISHED,
    )
    .map((event) => ({
      type: event.type,
      runId: event.runId,
      ...(event.type === EventType.RUN_FINISHED
        ? {
            ends: event.outcome?.type ?? event.metadata?.tanstack?.finishReason,
          }
        : {}),
    }))
  return { runs, interrupts: client.getInterrupts() }
}
