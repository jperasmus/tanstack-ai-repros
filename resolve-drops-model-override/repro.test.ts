import { toolDefinition } from '@tanstack/ai'
import {
  createHarnessHost,
  defineHarness,
  definePlugin,
} from '@tanstack/ai-harness'
import type { TurnInfo } from '@tanstack/ai-harness'
import { memoryPersistence } from '@tanstack/ai-persistence'
import { fakeText } from '@tanstack/ai/testing'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

const deploy = toolDefinition({
  name: 'deploy',
  description: 'Deploys. Needs approval.',
  needsApproval: true,
  inputSchema: z.object({}),
}).server(() => Promise.resolve({ ok: true }))

/**
 * Sends 'Deploy.' with `overrides: { model: 'large' }`. `large` calls the
 * tool, the turn stops for the approval, and a resolve approves it. Returns
 * how often each model answered and the turns a plugin's `adapter()` saw.
 */
async function deployThenApprove() {
  const small = fakeText({ model: 'small' })
  small.setResponses([{ text: 'Answered by small.' }])
  const large = fakeText({ model: 'large' })
  large.setResponses([
    { toolCalls: [{ name: 'deploy', input: {} }] },
    { text: 'Answered by large.' },
  ])
  const seen: Array<TurnInfo> = []
  // Picks nothing: the harness picks as it would without the plugin.
  const watcher = definePlugin({
    name: 'repro/watcher',
    setup: () => ({
      adapter: (turn: TurnInfo) => {
        seen.push(turn)
        return undefined
      },
    }),
  })
  const host = createHarnessHost({ persistence: memoryPersistence() })
  const session = await host.open(
    defineHarness({
      name: 'deploys',
      adapter: small,
      models: { small, large },
      tools: [deploy],
      plugins: () => [watcher],
    }),
    { threadId: 't1' },
  )

  const turn = await session.send('Deploy.', {
    inputId: 'deploy',
    overrides: { model: 'large' },
  })
  const interruptId = turn.interrupts?.[0]?.id
  expect(interruptId).toBeDefined()
  // The stopped turn ran on `large`.
  expect(large.state.callCount).toBe(1)

  await session.resolve({
    resume: [{ interruptId: interruptId!, status: 'resolved', payload: true }],
    inputId: 'approve',
  })
  expect(await session.settled({ inputId: 'approve' })).toMatchObject({
    outcome: 'completed',
  })
  await host.close()
  return {
    calls: { large: large.state.callCount, small: small.state.callCount },
    seen,
  }
}

describe('a resolve of a turn sent with overrides.model', () => {
  it('continues the turn on that model', async () => {
    const { calls } = await deployThenApprove()
    // Today: { large: 1, small: 1 }, the harness adapter answers.
    expect(calls).toEqual({ large: 2, small: 0 })
  })

  it("gives a plugin's adapter() the overrides of the stopped turn", async () => {
    const { seen } = await deployThenApprove()
    // Today the resolve turn has no overrides: [..., { inputId: 'approve',
    // overrides: undefined }].
    expect(
      seen.map(({ inputId, overrides }) => ({ inputId, overrides })),
    ).toEqual([
      { inputId: 'deploy', overrides: { model: 'large' } },
      { inputId: 'approve', overrides: { model: 'large' } },
    ])
  })
})
