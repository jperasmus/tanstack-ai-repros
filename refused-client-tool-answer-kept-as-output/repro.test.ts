import { toolDefinition } from '@tanstack/ai'
import { ChatClient, fetchServerSentEvents } from '@tanstack/ai-client'
import { createHarnessHost, defineHarness } from '@tanstack/ai-harness'
import { createHarnessHandler } from '@tanstack/ai-harness/server'
import { memoryPersistence } from '@tanstack/ai-persistence'
import { fakeText } from '@tanstack/ai/testing'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

const inputSchema = z.object({ question: z.string() })
// The server takes one of two answers (for example, a newer deploy)...
const askOnServer = toolDefinition({
  name: 'ask',
  description: 'Ask the user to pick a team.',
  inputSchema,
  outputSchema: z.object({ answer: z.enum(['Platform', 'Growth']) }),
})
// ...the browser bundle takes any string, so the server refuses the answer.
const askInBrowser = toolDefinition({
  name: 'ask',
  description: 'Ask the user to pick a team.',
  inputSchema,
  outputSchema: z.object({ answer: z.string() }),
})
const deploy = toolDefinition({
  name: 'deploy',
  description: 'Deploy. Needs approval.',
  needsApproval: true,
  inputSchema: z.object({}),
}).server(async () => ({ ok: true }))

/**
 * A ChatClient on `POST run` sends a message, and the model calls `tool`.
 * With `offline`, every request after the first fails, as when the network
 * drops. Returns the client, the fake model, and the tool-call part.
 */
async function callTool({
  tool,
  offline = false,
}: {
  tool: 'ask' | 'deploy'
  offline?: boolean
}) {
  const fake = fakeText()
  fake.setResponses([
    {
      toolCalls: [
        tool === 'ask'
          ? { name: 'ask', input: { question: 'Which team?' } }
          : { name: 'deploy', input: {} },
      ],
    },
    { text: 'Done.' },
  ])
  const host = createHarnessHost({ persistence: memoryPersistence() })
  const harness = defineHarness({
    name: 'repro',
    adapter: fake,
    tools: [askOnServer, deploy],
  })
  const handler = createHarnessHandler({
    host,
    harness,
    openAccess: { user: { id: 'user-1' } },
  })
  let requests = 0
  const listeners = new Set<() => void>()
  const client = new ChatClient({
    threadId: 't-1',
    connection: fetchServerSentEvents('http://harness.test/run', {
      fetchClient: async (input, init) => {
        requests += 1
        if (offline && requests > 1) throw new TypeError('fetch failed')
        return handler(new Request(input, init))
      },
    }),
    tools: [askInBrowser.client()],
    onInterruptStateChange: () => listeners.forEach((listener) => listener()),
  })
  const toolCall = () => {
    const part = client
      .getMessages()
      .flatMap((message) => message.parts)
      .find((item) => item.type === 'tool-call')
    if (part?.type !== 'tool-call') throw new Error('no tool call')
    return part
  }
  /** Resolves once the interrupt is open again after a failed answer. */
  const failed = () =>
    new Promise<void>((resolve) => {
      const listener = () => {
        const open = client.getInterrupts()
        if (!open.some((interrupt) => interrupt.status === 'error')) return
        listeners.delete(listener)
        resolve()
      }
      listeners.add(listener)
      listener()
    })

  await client.sendMessage('Go.')
  return { client, fake, host, toolCall, failed }
}

describe('a client tool answer the server does not take', () => {
  it('leaves the tool call with no output when the server refuses it', async () => {
    const { client, fake, host, toolCall, failed } = await callTool({
      tool: 'ask',
    })
    await client.addToolResult({
      toolCallId: toolCall().id,
      tool: 'ask',
      output: { answer: 'Somewhere else' },
    })
    await failed()

    // The model was not called again, and the interrupt is open again.
    expect(fake.state.callCount).toBe(1)
    expect(client.getInterrupts()).toMatchObject([
      { status: 'error', canResolve: true },
    ])
    // Today the part still has output: { answer: 'Somewhere else' }.
    expect(toolCall()).not.toHaveProperty('output')
    await host.close()
  })

  it('leaves the tool call with no output when the request fails', async () => {
    const { client, host, toolCall, failed } = await callTool({
      tool: 'ask',
      offline: true,
    })
    await client
      .addToolResult({
        toolCallId: toolCall().id,
        tool: 'ask',
        output: { answer: 'Platform' },
      })
      .catch(() => {})
    await failed()

    expect(client.getInterrupts()).toMatchObject([
      { status: 'error', canResolve: true },
    ])
    // Today the part still has output: { answer: 'Platform' }.
    expect(toolCall()).not.toHaveProperty('output')
    await host.close()
  })
})

describe('an approval whose request fails (control)', () => {
  it('puts the tool call back to approval-requested', async () => {
    const { client, host, toolCall, failed } = await callTool({
      tool: 'deploy',
      offline: true,
    })
    expect(toolCall().state).toBe('approval-requested')
    const states = new Set<string>()
    const stop = client.subscribeSnapshot(() => states.add(toolCall().state))
    client.resolveInterrupts(true)
    await failed()
    stop()

    // The approval showed as answered while it was sent, then went back.
    expect(states).toContain('approval-responded')

    expect(client.getInterrupts()).toMatchObject([
      { status: 'error', canResolve: true },
    ])
    expect(toolCall()).toMatchObject({ state: 'approval-requested' })
    await host.close()
  })
})
