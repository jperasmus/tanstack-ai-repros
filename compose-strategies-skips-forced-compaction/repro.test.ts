import { CONTEXT_OVERFLOW_CODE, EventType, chat } from '@tanstack/ai'
import type { ModelMessage, TextOptions } from '@tanstack/ai'
import {
  clearToolResults,
  composeStrategies,
  evictOldest,
  withCompaction,
} from '@tanstack/ai-compaction'
import type { CompactionStrategy } from '@tanstack/ai-compaction'
import { fakeText } from '@tanstack/ai/testing'
import { describe, expect, it } from 'vitest'

// Four messages of ~100 estimated tokens each: ~400 in total, under maxTokens.
const history = (): Array<ModelMessage> => [
  { role: 'user', content: 'a'.repeat(400) },
  { role: 'assistant', content: 'b'.repeat(400) },
  { role: 'user', content: 'c'.repeat(400) },
  { role: 'assistant', content: 'd'.repeat(400) },
  { role: 'user', content: 'next question' },
]

// A fake model that records the messages of each call. When `overflowFirst`
// is set, its first call fails with a context overflow (the provider counts
// more tokens than the estimate does).
function recordingModel(overflowFirst: boolean) {
  const fake = fakeText()
  fake.setResponses([{ text: 'ok' }])
  const seen: Array<Array<ModelMessage>> = []
  const adapter = Object.assign(Object.create(fake), {
    async *chatStream(options: TextOptions) {
      seen.push(options.messages)
      if (overflowFirst && seen.length === 1) {
        yield {
          type: EventType.RUN_ERROR,
          message: 'prompt is too long',
          code: CONTEXT_OVERFLOW_CODE,
          timestamp: Date.now(),
        }
        return
      }
      yield* fake.chatStream(options)
    },
  }) as typeof fake
  return { adapter, seen }
}

const composed = () =>
  composeStrategies(clearToolResults(), evictOldest({ keepRecentTokens: 50 }))
const single = () => evictOldest({ keepRecentTokens: 50 })

async function afterOverflow(strategy: CompactionStrategy) {
  const { adapter, seen } = recordingModel(true)
  await chat({
    adapter,
    threadId: 'thread-1',
    messages: history(),
    stream: false,
    middleware: [withCompaction({ maxTokens: 1_000, strategy })],
  })
  expect(seen).toHaveLength(2)
  return seen[1]!
}

async function afterCompactNext(strategy: CompactionStrategy) {
  const { adapter, seen } = recordingModel(false)
  const compaction = withCompaction({ maxTokens: 1_000, strategy })
  compaction.compactNext('thread-1')
  await chat({
    adapter,
    threadId: 'thread-1',
    messages: history(),
    stream: false,
    middleware: [compaction],
  })
  return seen[0]!
}

describe('composeStrategies when withCompaction already decided to compact', () => {
  it('a single strategy compacts the retry after a context overflow', async () => {
    expect((await afterOverflow(single())).length).toBeLessThan(5)
  })

  it('the same strategy inside composeStrategies compacts the retry too', async () => {
    // Today: the retry gets the same 5 messages.
    expect((await afterOverflow(composed())).length).toBeLessThan(5)
  })

  it('a single strategy compacts after compactNext', async () => {
    expect((await afterCompactNext(single())).length).toBeLessThan(5)
  })

  it('the same strategy inside composeStrategies compacts after compactNext too', async () => {
    // Today: 5 messages, unchanged.
    expect((await afterCompactNext(composed())).length).toBeLessThan(5)
  })
})
