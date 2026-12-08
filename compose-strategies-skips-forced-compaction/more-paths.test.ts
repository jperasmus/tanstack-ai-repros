import { EventType, chat } from '@tanstack/ai'
import type { ModelMessage, StreamChunk, TextOptions } from '@tanstack/ai'
import {
  clearToolResults,
  composeStrategies,
  evictOldest,
  withCompaction,
} from '@tanstack/ai-compaction'
import type { CompactionStrategy } from '@tanstack/ai-compaction'
import { fakeText } from '@tanstack/ai/testing'
import { describe, expect, it } from 'vitest'

// The two other paths where withCompaction compacts while the estimate is
// under maxTokens: a background summary, and countTokens: 'usage'.

// Four messages of ~100 estimated tokens each: ~400 in total, under maxTokens.
const history = (): Array<ModelMessage> => [
  { role: 'user', content: 'a'.repeat(400) },
  { role: 'assistant', content: 'b'.repeat(400) },
  { role: 'user', content: 'c'.repeat(400) },
  { role: 'assistant', content: 'd'.repeat(400) },
  { role: 'user', content: 'next question' },
]

const composed = () =>
  composeStrategies(clearToolResults(), evictOldest({ keepRecentTokens: 50 }))
const single = () => evictOldest({ keepRecentTokens: 50 })

/**
 * A fake model that records the messages of each call, and reports
 * `promptTokens` as its usage when set: the provider counts more tokens than
 * the estimate (code, JSON, logs).
 */
function recordingModel(promptTokens?: number) {
  const fake = fakeText()
  fake.setResponses([{ text: 'first answer' }, { text: 'second answer' }])
  const seen: Array<Array<ModelMessage>> = []
  const adapter = Object.assign(Object.create(fake), {
    async *chatStream(options: TextOptions) {
      seen.push(options.messages)
      for await (const chunk of fake.chatStream(
        options,
      ) as AsyncIterable<StreamChunk>) {
        if (
          promptTokens !== undefined &&
          chunk.type === EventType.RUN_FINISHED
        ) {
          yield {
            ...chunk,
            usage: {
              promptTokens,
              completionTokens: 2,
              totalTokens: promptTokens + 2,
            },
          }
        } else {
          yield chunk
        }
      }
    },
  }) as typeof fake
  return { adapter, seen }
}

/** `strategy`, and a promise of what its first call returned. */
function watched(strategy: CompactionStrategy) {
  let returned!: (value: Array<ModelMessage> | null) => void
  const result = new Promise<Array<ModelMessage> | null>(
    (resolve) => (returned = resolve),
  )
  const wrapped: CompactionStrategy = async (messages, ctx) => {
    const next = await strategy(messages, ctx)
    returned(next ?? null)
    return next
  }
  return { wrapped, result }
}

/**
 * The background job starts at a call over `atTokens` (300) and not over
 * `maxTokens` (1000), and runs the strategy apart from the call. Resolves to
 * what the strategy prepared: `null` prepares nothing.
 */
async function backgroundResult(strategy: CompactionStrategy) {
  const { adapter } = recordingModel()
  const { wrapped, result } = watched(strategy)
  await chat({
    adapter,
    threadId: 'thread-1',
    messages: history(),
    stream: false,
    middleware: [
      withCompaction({
        maxTokens: 1_000,
        background: { atTokens: 300 },
        strategy: wrapped,
      }),
    ],
  })
  return result
}

/**
 * Two runs on one thread with `countTokens: 'usage'`. The provider reports
 * 3000 prompt tokens for the first call, over `maxTokens` (1000), while the
 * estimate is ~400. Resolves to the messages of the second run's model call.
 */
async function secondCallUnderUsage(strategy: CompactionStrategy) {
  const { adapter, seen } = recordingModel(3_000)
  const compaction = withCompaction({
    maxTokens: 1_000,
    countTokens: 'usage',
    strategy,
  })
  await chat({
    adapter,
    threadId: 'thread-1',
    messages: history(),
    stream: false,
    middleware: [compaction],
  })
  await chat({
    adapter,
    threadId: 'thread-1',
    messages: [
      ...history(),
      { role: 'assistant', content: 'first answer' },
      { role: 'user', content: 'and one more' },
    ],
    stream: false,
    middleware: [compaction],
  })
  expect(seen).toHaveLength(2)
  return seen[1]!
}

describe('composeStrategies in a background summary', () => {
  it('a single strategy prepares a summary', async () => {
    expect(await backgroundResult(single())).not.toBeNull()
  })

  it('the same strategy inside composeStrategies prepares one too', async () => {
    // Fails on main: composeStrategies returns null, so nothing is stored.
    expect(await backgroundResult(composed())).not.toBeNull()
  })
})

describe('composeStrategies with countTokens: usage', () => {
  it('a single strategy compacts when the usage is over maxTokens', async () => {
    expect((await secondCallUnderUsage(single())).length).toBeLessThan(7)
  })

  it('the same strategy inside composeStrategies compacts too', async () => {
    // Fails on main: the call gets all 7 messages.
    expect((await secondCallUnderUsage(composed())).length).toBeLessThan(7)
  })
})
