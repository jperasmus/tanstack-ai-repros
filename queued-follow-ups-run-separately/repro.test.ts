import { createHarnessHost, defineHarness } from '@tanstack/ai-harness'
import { memoryPersistence } from '@tanstack/ai-persistence'
import { fakeText } from '@tanstack/ai/testing'
import { expect, test } from 'vitest'

type Mode = 'steer' | 'followUp'

interface Request {
  messages: ReadonlyArray<{ role: string; content: unknown }>
}

/** The user messages of a model call. */
const usersOf = (request: Request) =>
  request.messages
    .filter((message) => message.role === 'user')
    .map((message) => message.content)

/**
 * Sends 'One.', and while its model call runs, sends 'Two.' and 'Three.'
 * with `mode`. Gives the number of model calls, the operation each message
 * settled in, and the user messages of the last model call.
 */
async function run(mode: Mode, options: object = {}) {
  let called = () => {}
  const isCalled = new Promise<void>((resolve) => {
    called = resolve
  })
  let release = () => {}
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  const seen: Array<Array<unknown>> = []
  const adapter = fakeText()
  adapter.setResponses([
    async ({ request }) => {
      seen.push(usersOf(request))
      called()
      await released
      return { text: 'Answer to one.' }
    },
    ({ request }) => {
      seen.push(usersOf(request))
      return { text: 'Second answer.' }
    },
    ({ request }) => {
      seen.push(usersOf(request))
      return { text: 'Third answer.' }
    },
  ])
  const host = createHarnessHost({ persistence: memoryPersistence() })
  const session = await host.open(
    defineHarness({ name: 'repro', adapter, ...options }),
    { threadId: 't-1' },
  )

  const first = session.send('One.', { inputId: 'one' })
  await isCalled
  const two = session.send('Two.', { inputId: 'two', mode })
  const three = session.send('Three.', { inputId: 'three', mode })
  release()
  await Promise.all([first, two, three])
  const operations = await Promise.all(
    ['one', 'two', 'three'].map(
      async (inputId) => (await session.settled({ inputId })).operationId,
    ),
  )
  await host.close()
  return {
    calls: adapter.state.callCount,
    operations,
    lastUserMessages: seen.at(-1),
  }
}

test('(control) steers sent during a turn join it: one more model call answers both', async () => {
  const { calls, operations, lastUserMessages } = await run('steer')
  expect(calls).toBe(2)
  expect(new Set(operations).size).toBe(1)
  expect(lastUserMessages).toEqual(['One.', 'Two.', 'Three.'])
})

test('follow-ups queued during a turn run as one turn each, and no option runs them together', async () => {
  // The option this request asks for does not exist.
  defineHarness({
    name: 'repro',
    adapter: fakeText(),
    // @ts-expect-error defineHarness() has no option for queued follow-ups.
    followUps: 'together',
  })
  const { calls, operations } = await run('followUp', {
    followUps: 'together',
  })
  // Each follow-up is its own turn and its own model call: one answer each.
  expect(calls).toBe(3)
  expect(new Set(operations).size).toBe(3)
})
