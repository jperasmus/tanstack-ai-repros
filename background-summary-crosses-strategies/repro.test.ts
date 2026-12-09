import {
  MetadataCapability,
  chat,
  defineChatMiddleware,
  provideMetadata,
} from '@tanstack/ai'
import { summarizeOldest, withCompaction } from '@tanstack/ai-compaction'
import { fakeText } from '@tanstack/ai/testing'
import type { MetadataStore, ModelMessage, TextOptions } from '@tanstack/ai'
import type { CompactionInfo } from '@tanstack/ai-compaction'
import { expect, test, vi } from 'vitest'

const THREAD = 'thread-1'

/** A metadata store shared by every release, as a database is. */
function sharedStore() {
  const values = new Map<string, unknown>()
  const store: MetadataStore = {
    get: async (namespace, key) => values.get(`${namespace}:${key}`) ?? null,
    set: async (namespace, key, value) => {
      values.set(`${namespace}:${key}`, value)
    },
    delete: async (namespace, key) => {
      values.delete(`${namespace}:${key}`)
    },
  }
  return { store, keys: () => [...values.keys()] }
}

const withStore = (store: MetadataStore) =>
  defineChatMiddleware({
    name: 'shared-store',
    provides: [MetadataCapability],
    setup: (ctx) => {
      provideMetadata(ctx, store)
    },
  })

/**
 * The compaction of one release: it summarizes in the background past 150
 * tokens, with `summary` as its summary text. Every message counts 40 tokens.
 */
const release = (strategyKey: string, summary: string, onCompact?: (info: CompactionInfo) => void) =>
  withCompaction({
    maxTokens: 200,
    background: { atTokens: 150 },
    estimateTokens: () => 40,
    strategyKey,
    strategy: summarizeOldest({ summarize: async () => summary, keepRecentTokens: 50 }),
    ...(onCompact ? { onCompact } : {}),
  })

const history: Array<ModelMessage> = [
  { role: 'user', content: 'Plan the migration.' },
  { role: 'assistant', content: 'Here is the plan.' },
  { role: 'user', content: 'Add the tests.' },
  { role: 'assistant', content: 'Added.' },
]

/** One chat() run on THREAD. Gives the messages that the model got. */
async function run(
  middleware: Array<ReturnType<typeof withCompaction> | ReturnType<typeof withStore>>,
  messages: Array<ModelMessage>,
  model = 'model-a',
) {
  let seen: Array<unknown> = []
  const adapter = fakeText({ model })
  adapter.setResponses([
    ({ request }: { request: TextOptions }) => {
      seen = request.messages
      return { text: 'Ok.' }
    },
  ])
  await chat({ adapter, threadId: THREAD, messages, middleware, stream: false })
  return JSON.stringify(seen)
}

test('a background summary applies on the next run of the same strategy (control)', async () => {
  const { store, keys } = sharedStore()
  const v1 = release('summary-v1', 'SUMMARY BY V1')
  await run([withStore(store), v1], history)
  await vi.waitFor(() => expect(keys()).toContain(`@tanstack/ai-compaction:background:${THREAD}`))

  const seen = await run([withStore(store), v1], [...history, { role: 'user', content: 'Go on.' }])

  expect(seen).toContain('SUMMARY BY V1')
})

test('a background summary prepared for another model is dropped (control)', async () => {
  const { store, keys } = sharedStore()
  await run([withStore(store), release('summary-v1', 'SUMMARY BY V1')], history)
  await vi.waitFor(() => expect(keys()).toContain(`@tanstack/ai-compaction:background:${THREAD}`))

  const reported: Array<CompactionInfo> = []
  const seen = await run(
    [withStore(store), release('summary-v1', 'SUMMARY BY V1', (info) => reported.push(info))],
    [...history, { role: 'user', content: 'Go on.' }],
    'model-b',
  )

  expect(seen).not.toContain('SUMMARY BY V1')
  expect(reported).toMatchObject([{ reason: 'background', stale: true }])
})

test('a background summary that release 1 prepared is applied by release 2, whose strategyKey differs', async () => {
  const { store, keys } = sharedStore()
  await run([withStore(store), release('summary-v1', 'SUMMARY BY V1')], history)
  await vi.waitFor(() => expect(keys()).toContain(`@tanstack/ai-compaction:background:${THREAD}`))

  // A deploy: the next run is on release 2, with a new summary prompt and key.
  const reported: Array<CompactionInfo> = []
  const seen = await run(
    [withStore(store), release('summary-v2', 'SUMMARY BY V2', (info) => reported.push(info))],
    [...history, { role: 'user', content: 'Go on.' }],
  )

  expect(seen).toContain('SUMMARY BY V1')
  expect(seen).not.toContain('SUMMARY BY V2')
  // onCompact reports it as its own, and does not say which thread it is about.
  expect(reported).toMatchObject([{ reason: 'background' }])
  expect(reported[0]).not.toHaveProperty('threadId')
})
