import { toolDefinition } from '@tanstack/ai'
import { createHarnessHost, defineHarness } from '@tanstack/ai-harness'
import { memoryPersistence } from '@tanstack/ai-persistence'
import { fakeText } from '@tanstack/ai/testing'
import { expect, test } from 'vitest'
import { z } from 'zod'

const deploy = toolDefinition({
  name: 'deploy',
  description: 'Deploys. Needs approval.',
  needsApproval: true,
  inputSchema: z.object({}),
}).server(() => Promise.resolve({ ok: true }))

test('a resolve continues the stopped turn on the model of its overrides', async () => {
  const small = fakeText({ model: 'small' })
  small.setResponses([{ text: 'Answered by small.' }])
  const large = fakeText({ model: 'large' })
  large.setResponses([
    { toolCalls: [{ name: 'deploy', input: {} }] },
    { text: 'Answered by large.' },
  ])
  const host = createHarnessHost({ persistence: memoryPersistence() })
  const session = await host.open(
    defineHarness({
      name: 'deploys',
      adapter: small,
      models: { small, large },
      tools: [deploy],
    }),
    { threadId: 't1' },
  )

  // This turn runs on `large`, and stops for the approval.
  const turn = await session.send('Deploy.', { overrides: { model: 'large' } })
  const interruptId = turn.interrupts?.[0]?.id
  expect(interruptId).toBeDefined()
  expect(large.state.callCount).toBe(1)

  await session.resolve({
    resume: [{ interruptId: interruptId!, status: 'resolved', payload: true }],
    inputId: 'approve',
  })
  expect(await session.settled({ inputId: 'approve' })).toMatchObject({
    outcome: 'completed',
  })

  // Expected: large answers the rest of its turn.
  // Today: { large: 1, small: 1 }, the harness adapter answers.
  expect({
    large: large.state.callCount,
    small: small.state.callCount,
  }).toEqual({
    large: 2,
    small: 0,
  })
  await host.close()
})
