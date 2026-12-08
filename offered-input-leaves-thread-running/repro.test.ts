import { createHarnessHost, defineHarness } from '@tanstack/ai-harness'
import type { HarnessHost } from '@tanstack/ai-harness'
import {
  memoryLogStore,
  memoryPersistence,
  type LogStore,
} from '@tanstack/ai-persistence'
import { fakeText } from '@tanstack/ai/testing'
import { describe, expect, it } from 'vitest'

/**
 * A log store whose notifications are held until `deliver()` when `late`,
 * and passed on at once otherwise.
 */
function notifications(log: LogStore, late: boolean) {
  const listeners = new Set<() => void>()
  let isLate = late
  const store: LogStore = new Proxy(log, {
    get(target, key) {
      if (key === 'subscribe') {
        return ({
          logId,
          listener,
        }: {
          logId: string
          listener: () => void
        }) => {
          listeners.add(listener)
          const stop = log.subscribe({
            logId,
            listener: () => {
              if (!isLate) listener()
            },
          })
          return () => {
            listeners.delete(listener)
            stop()
          }
        }
      }
      const value = Reflect.get(target, key)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  return {
    store,
    deliver() {
      if (!isLate) return
      isLate = false
      for (const listener of [...listeners]) listener()
    },
  }
}

/** The status that a new read of `host.events()` starts with for `threadId`. */
async function statusOf(host: HarnessHost, threadId: string) {
  for await (const event of host.events()) {
    if (event.type === 'status' && event.threadId === threadId) {
      return event.status
    }
  }
  return undefined
}

/** Let every queued task run. A zero delay: it waits for no time. */
async function drain() {
  for (let round = 0; round < 10; round++) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
  }
}

/**
 * Host B owns the log of `t-1` and runs a turn. Host A sends input `second`
 * while that turn runs, so A offers it to B, and B runs it. Then A's
 * notifications arrive, at once or (`late`) in one batch.
 */
async function offerWhileOwnerRuns(late: boolean) {
  const log = memoryLogStore()
  const { metadata } = memoryPersistence().stores
  const feed = notifications(log, late)
  let called = () => {}
  const isCalled = new Promise<void>((resolve) => {
    called = resolve
  })
  let release = () => {}
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  const ownerModel = fakeText()
  ownerModel.setResponses([
    async () => {
      called()
      await released
      return { text: 'First.' }
    },
    { text: 'Second.' },
  ])
  const owner = createHarnessHost({
    persistence: { stores: { log, metadata } },
  })
  const offering = createHarnessHost({
    persistence: { stores: { log: feed.store, metadata } },
  })
  const name = 'offered'

  const owned = await owner.open(defineHarness({ name, adapter: ownerModel }), {
    threadId: 't-1',
  })
  const first = owned.send('One.', { inputId: 'first' })
  await isCalled
  const offered = await offering.open(
    defineHarness({ name, adapter: fakeText() }),
    { threadId: 't-1' },
  )
  // The owner holds the log, so this input is offered to it.
  const second = offered.send('Two.', { inputId: 'second' })
  release()
  await first
  await owned.settled({ inputId: 'second' })
  feed.deliver()
  await second

  const activeOperations = offered.snapshot().activeOperations
  const status = await statusOf(offering, 't-1')
  await drain()
  const statusLater = await statusOf(offering, 't-1')

  await offering.close()
  await owner.close()
  return { activeOperations, status, statusLater }
}

describe('host status after an offered input ran on the owner', () => {
  it('reports the thread idle when notifications arrive on time (control)', async () => {
    expect(await offerWhileOwnerRuns(false)).toEqual({
      activeOperations: [],
      status: 'idle',
      statusLater: 'idle',
    })
  })

  it('reports the thread idle when one late notification brings the whole turn', async () => {
    // Today: { activeOperations: [], status: 'running', statusLater: 'running' }.
    expect(await offerWhileOwnerRuns(true)).toEqual({
      activeOperations: [],
      status: 'idle',
      statusLater: 'idle',
    })
  })
})
