import { EventType, chat, toolDefinition } from '@tanstack/ai'
import type { StreamChunk } from '@tanstack/ai'
import { ChatClient } from '@tanstack/ai-client'
import { fakeText } from '@tanstack/ai/testing'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

// A client tool: chat() pauses the run until the browser answers it.
const ask = toolDefinition({
  name: 'ask',
  description: 'Ask the user.',
  inputSchema: z.object({ question: z.string() }),
  outputSchema: z.object({ answer: z.string() }),
})

/**
 * A run that pauses on the client tool, as chat() streams it. Today its last
 * two chunks are a MESSAGES_SNAPSHOT and the RUN_FINISHED that pauses it.
 */
async function pausedRun() {
  const fake = fakeText()
  fake.setResponses([
    {
      text: 'One question first.',
      toolCalls: [{ name: 'ask', input: { question: 'Which team?' } }],
    },
  ])
  const chunks: Array<StreamChunk> = []
  for await (const chunk of chat({
    adapter: fake,
    threadId: 't-1',
    messages: [{ role: 'user', content: 'File a task.' }],
    tools: [ask],
  })) {
    chunks.push(chunk)
  }
  return chunks
}

/**
 * The status of a client that did not send the run and follows it through
 * `subscribe` (another tab), once it has read the whole run.
 */
async function statusOfWatcher(chunks: ReadonlyArray<StreamChunk>) {
  let paused!: () => void
  const isPaused = new Promise<void>((resolve) => (paused = resolve))
  const client = new ChatClient({
    threadId: 't-1',
    connection: {
      async *subscribe(signal) {
        yield* chunks
        await new Promise<void>((resolve) =>
          signal?.addEventListener('abort', () => resolve()),
        )
      },
      send: () => Promise.resolve(),
    },
    // The paused call is listed once the client reads the last RUN_FINISHED.
    onInterruptStateChange: (state) => {
      if (state.interrupts.length > 0) paused()
    },
  })
  client.subscribe()
  await isPaused
  const status = client.getStatus()
  client.dispose()
  return status
}

describe('a watching ChatClient after a run that pauses on a client tool', () => {
  it('returns to ready without the snapshot (control)', async () => {
    const chunks = (await pausedRun()).filter(
      (chunk) => chunk.type !== EventType.MESSAGES_SNAPSHOT,
    )
    expect(await statusOfWatcher(chunks)).toBe('ready')
  })

  it('returns to ready with the snapshot', async () => {
    // Today: 'streaming'. The snapshot resets the processor's stream state,
    // so the RUN_FINISHED after it finds no message to end, and onStreamEnd
    // never fires.
    expect(await statusOfWatcher(await pausedRun())).toBe('ready')
  })
})
