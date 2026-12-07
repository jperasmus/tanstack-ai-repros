import { createHarnessHost, defineHarness, logIdOf } from '@tanstack/ai-harness'
import {
  memoryLogState,
  memoryLogStore,
  memoryPersistence,
  type LogStore,
} from '@tanstack/ai-persistence'
import { fakeText } from '@tanstack/ai/testing'
import { describe, expect, it } from 'vitest'

/** `log` with some methods replaced. */
const withMethods = (log: LogStore, replaced: Partial<LogStore>): LogStore =>
  new Proxy(log, {
    get(target, key) {
      const own = Reflect.get(replaced, key)
      if (own !== undefined) return own
      const value = Reflect.get(target, key)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })

describe('an input id that another host already ran', () => {
  it('is not appended and run again by a host whose copy of the log is behind', async () => {
    const state = memoryLogState()
    const aLog = memoryLogStore({ state })
    let aReleased = () => {}
    const released = new Promise<void>((resolve) => {
      aReleased = resolve
    })
    const { metadata } = memoryPersistence().stores
    const hostA = createHarnessHost({
      persistence: {
        stores: {
          metadata,
          log: withMethods(aLog, {
            async releaseOwnership(claim) {
              await aLog.releaseOwnership(claim)
              aReleased()
            },
          }),
        },
      },
    })
    // Host B hears none of A's appends, as when a notification is late.
    const hostB = createHarnessHost({
      persistence: {
        stores: {
          metadata,
          log: withMethods(memoryLogStore({ state }), {
            subscribe: () => () => {},
          }),
        },
      },
    })
    const aModel = fakeText()
    aModel.setResponses([{ text: 'A answers.' }])
    const bModel = fakeText()
    bModel.setResponses([{ text: 'B answers.' }])
    const harnessOn = (adapter: typeof aModel) =>
      defineHarness({ name: 'stale', adapter })

    const onB = await hostB.open(harnessOn(bModel), { threadId: 't-1' })
    const onA = await hostA.open(harnessOn(aModel), { threadId: 't-1' })
    await onA.send('Hello.', { inputId: 'same' })
    await onA.settled({ inputId: 'same' })
    await released

    // B sends the same id. Its copy of the log does not have it yet.
    await Promise.resolve(onB.send('Hello.', { inputId: 'same' })).catch(
      () => {},
    )

    const inputs = (await aLog.read({ logId: logIdOf({ logId: 't-1' }) }))
      .map(({ record }) => record)
      .filter(
        (record) =>
          record.type === 'harness.input' && record.inputId === 'same',
      )
    // Expected: one record, and B's model is not called.
    // Actual: { inputs: 2, bModelCalls: 1 }.
    expect({
      inputs: inputs.length,
      bModelCalls: bModel.state.callCount,
    }).toEqual({ inputs: 1, bModelCalls: 0 })

    await hostB.close()
    await hostA.close()
  })
})
