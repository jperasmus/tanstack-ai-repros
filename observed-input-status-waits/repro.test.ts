import { createHarnessHost, defineHarness } from '@tanstack/ai-harness'
import { memoryPersistence } from '@tanstack/ai-persistence'
import { fakeText } from '@tanstack/ai/testing'
import { expect, test } from 'vitest'

/**
 * A thread on a writer host with two inputs: `done` ended, and `running`
 * waits on its model call until `finish()`. A reader host, which has not
 * opened the thread, observes it.
 */
async function setup() {
  let finish = () => {}
  const answered = new Promise<void>((resolve) => {
    finish = resolve
  })
  let started = () => {}
  const isRunning = new Promise<void>((resolve) => {
    started = resolve
  })
  const adapter = fakeText()
  adapter.setResponses([
    { text: 'Hello.' },
    async () => {
      started()
      await answered
      return { text: 'Done at last.' }
    },
  ])
  const harness = defineHarness({ name: 'repro', adapter })
  const persistence = memoryPersistence()
  const writer = createHarnessHost({ persistence })
  const session = await writer.open(harness, { threadId: 't-1' })
  await session.send('Hi.', { inputId: 'done' })
  await session.settled({ inputId: 'done' })
  void session.send('Build it.', { inputId: 'running' })
  await isRunning

  const reader = createHarnessHost({ persistence })
  const view = await reader.observe(harness, { threadId: 't-1' })
  const close = async () => {
    finish()
    await session.settled({ inputId: 'running' })
    await session.close()
    await reader.close()
    await writer.close()
  }
  return { session, view, close }
}

/** Asks `view.settled` without waiting: with a signal that already aborted. */
async function askNow(
  view: Awaited<ReturnType<typeof setup>>['view'],
  inputId: string,
) {
  const stop = new AbortController()
  const reason = new Error('Do not wait.')
  stop.abort(reason)
  return view.settled({ inputId, signal: stop.signal }).then(
    (settlement) => ({ settlement }),
    (error: unknown) => ({ error: error === reason ? 'the abort reason' : error }),
  )
}

test('an observed thread gives the settlement of an input that ended, and an open session refuses an unknown id at once (control)', async () => {
  const { session, view, close } = await setup()

  await expect(view.settled({ inputId: 'done' })).resolves.toMatchObject({
    outcome: 'completed',
  })
  await expect(session.settled({ inputId: 'never-sent' })).rejects.toThrow(
    /knows no chat input/,
  )
  await close()
})

test('an observed thread answers a running input and an unknown id the same way, so a caller cannot tell them apart', async () => {
  const { view, close } = await setup()

  const running = await askNow(view, 'running')
  const unknown = await askNow(view, 'never-sent')

  expect(running).toEqual({ error: 'the abort reason' })
  expect(unknown).toEqual({ error: 'the abort reason' })
  await close()
})
