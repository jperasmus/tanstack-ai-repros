import { toolDefinition } from '@tanstack/ai'
import { ChatClient, fetchServerSentEvents } from '@tanstack/ai-client'
import { createHarnessHost, defineHarness } from '@tanstack/ai-harness'
import { createHarnessHandler } from '@tanstack/ai-harness/server'
import { memoryPersistence } from '@tanstack/ai-persistence'
import { fakeText } from '@tanstack/ai/testing'
import { expect, test } from 'vitest'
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

test('a client tool answer the server refuses does not stay on the tool call as its output', async () => {
  const fake = fakeText()
  fake.setResponses([
    { toolCalls: [{ name: 'ask', input: { question: 'Which team?' } }] },
    { text: 'Filed.' },
  ])
  const host = createHarnessHost({ persistence: memoryPersistence() })
  const harness = defineHarness({
    name: 'repro',
    adapter: fake,
    tools: [askOnServer],
  })
  const handler = createHarnessHandler({
    host,
    harness,
    openAccess: { user: { id: 'user-1' } },
  })
  const listeners = new Set<() => void>()
  const client = new ChatClient({
    threadId: 't-1',
    connection: fetchServerSentEvents('http://harness.test/run', {
      fetchClient: (input, init) => handler(new Request(input, init)),
    }),
    tools: [askInBrowser.client()],
    onInterruptStateChange: () => listeners.forEach((listener) => listener()),
  })
  const when = (check: () => boolean) =>
    new Promise<void>((resolve) => {
      const listener = () => {
        if (!check()) return
        listeners.delete(listener)
        resolve()
      }
      listeners.add(listener)
      listener()
    })
  const askCall = () =>
    client
      .getMessages()
      .flatMap((message) => message.parts)
      .find((part) => part.type === 'tool-call')

  await client.sendMessage('File a task.')
  const call = askCall()
  if (call?.type !== 'tool-call') throw new Error('no tool call')
  await client.addToolResult({
    toolCallId: call.id,
    tool: 'ask',
    output: { answer: 'Somewhere else' },
  })
  await when(() =>
    client.getInterrupts().some((interrupt) => interrupt.status === 'error'),
  )

  // The server refused the answer: the model was not called again, and the
  // interrupt is still open and can be answered again.
  expect(fake.state.callCount).toBe(1)
  expect(client.getStatus()).toBe('error')
  expect(client.getInterrupts()).toMatchObject([
    { status: 'error', canResolve: true },
  ])
  // Expected: the call has no output again, as its open interrupt says.
  // Today it still holds the refused answer.
  expect(askCall()).not.toHaveProperty('output')
  await host.close()
})
