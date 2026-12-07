import { createHarnessHost, defineHarness } from '@tanstack/ai-harness'
import {
  memoryLogStore,
  memoryPersistence,
  type LogStore,
} from '@tanstack/ai-persistence'
import { fakeText } from '@tanstack/ai/testing'
import { describe, expect, it } from 'vitest'

/** A log store whose notifications are held until `deliver()`. */
function lateNotifications(log: LogStore) {
  const listeners = new Set<() => void>()
  let isLate = true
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
      isLate = false
      for (const listener of [...listeners]) listener()
    },
  }
}

describe('host status after an offered input ran on the owner', () => {
  it('reports the thread idle once the owner settled the offered input', async () => {
    const log = memoryLogStore()
    const { metadata } = memoryPersistence().stores
    const late = lateNotifications(log)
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
      persistence: { stores: { log: late.store, metadata } },
    })
    const name = 'offered'

    const owned = await owner.open(
      defineHarness({ name, adapter: ownerModel }),
      {
        threadId: 't-1',
      },
    )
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
    // One late notification brings the owner's whole turn to this host.
    late.deliver()
    await second
    expect(offered.snapshot().activeOperations).toEqual([])

    // A new read of the host's events starts with the status of each open
    // session.
    let status: string | undefined
    for await (const event of offering.events()) {
      if (event.type !== 'status' || event.threadId !== 't-1') continue
      status = event.status
      break
    }
    // Expected: 'idle'. Today: 'running', and it never changes.
    expect(status).toBe('idle')

    await offering.close()
    await owner.close()
  })
})
