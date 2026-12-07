import { EventType, toolDefinition } from '@tanstack/ai'
import { ChatClient, fetchServerSentEvents } from '@tanstack/ai-client'
import { createHarnessHost, defineHarness } from '@tanstack/ai-harness'
import { createHarnessHandler } from '@tanstack/ai-harness/server'
import { memoryPersistence } from '@tanstack/ai-persistence'
import { fakeText } from '@tanstack/ai/testing'
import type { FakeResponseStep } from '@tanstack/ai/testing'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

const deploy = toolDefinition({
  name: 'deploy',
  description: 'Deploy. Needs approval.',
  needsApproval: true,
  inputSchema: z.object({ env: z.string() }),
}).server(async () => ({ ok: true }))

/**
 * A ChatClient on `POST run` sends 'Hi.'. With `steer`, another tab steers
 * the turn while its first model call runs. Returns the run stream and the
 * client's interrupts at the end.
 */
async function run(steer: boolean) {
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
        return new Response(theirs, response)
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

  const events = (await Promise.all(bodies))
    .flatMap((body) => body.split('\n'))
    .filter((line) => line.startsWith('data: '))
    .map((line) => JSON.parse(line.slice('data: '.length)))
  return { events, interrupts: client.getInterrupts() }
}

describe('a steer that runs after the last model call of a turn', () => {
  it('shows the approval of a turn without a steer (control)', async () => {
    const { interrupts } = await run(false)
    expect(interrupts).toMatchObject([
      { kind: 'server-tool-approval', status: 'pending' },
    ])
  })

  it('shows the approval the steered run ends on', async () => {
    const { events, interrupts } = await run(true)
    // The server ends the turn on the approval.
    const runEnds = events.filter(
      (event) => event.type === EventType.RUN_FINISHED,
    )
    expect(runEnds.at(-1)).toMatchObject({ outcome: { type: 'interrupt' } })
    // Today the turn streams RUN_STARTED, RUN_FINISHED (finishReason 'stop'),
    // RUN_STARTED, RUN_FINISHED (interrupt), all under one run id. The client
    // takes the run id as finished after the first RUN_FINISHED, treats the
    // second as a replay, and drops its interrupt: it lists [].
    expect(interrupts).toMatchObject([
      { kind: 'server-tool-approval', status: 'pending' },
    ])
  })
})
