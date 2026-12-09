import { EventType } from '@tanstack/ai'
import { describe, expect, it } from 'vitest'

import { approval, eachEvent, run } from './steer'

/**
 * Ends each run that ends with no interrupt as a hand-off (`finishReason:
 * 'tool_calls'`), as a turn ends a model call that another call follows.
 */
const handOff = () =>
  eachEvent((event) =>
    event.type === EventType.RUN_FINISHED && !event.outcome
      ? {
          ...event,
          metadata: {
            ...event.metadata,
            tanstack: {
              ...event.metadata?.tanstack,
              finishReason: 'tool_calls',
            },
          },
        }
      : event,
  )

describe('a steer that runs after the last model call of a turn', () => {
  it('shows the approval of a turn without a steer (control)', async () => {
    const { interrupts } = await run({ steer: false })
    expect(interrupts).toMatchObject(approval)
  })

  it('shows the approval when the first run ends as a hand-off (control)', async () => {
    const { interrupts } = await run({ steer: true, through: handOff })
    expect(interrupts).toMatchObject(approval)
  })

  it('shows the approval the steered run ends on', async () => {
    const { runs, interrupts } = await run({ steer: true })
    // The server streams two runs under one run id: the first ends final
    // ('stop'), the second on the approval.
    const [{ runId }] = runs
    expect(runs).toEqual([
      { type: EventType.RUN_STARTED, runId },
      { type: EventType.RUN_FINISHED, runId, ends: 'stop' },
      { type: EventType.RUN_STARTED, runId },
      { type: EventType.RUN_FINISHED, runId, ends: 'interrupt' },
    ])
    // Today: []. The client takes the turn as answered at the final
    // RUN_FINISHED and drops the interrupt that follows.
    expect(interrupts).toMatchObject(approval)
  })
})
