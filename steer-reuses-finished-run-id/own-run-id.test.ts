import { EventType } from '@tanstack/ai'
import { readInterruptBinding, withInterruptBinding } from '@tanstack/ai/client'
import type { Interrupt } from '@tanstack/ai/client'
import { describe, expect, it } from 'vitest'

import { eachEvent, run } from './steer'

/**
 * Gives a run that starts under a run id that already finished its own run
 * id, `<runId>:2`, with `parentRunId` set to the first, and binds the
 * interrupts it ends on to that id. Counts the runs it renamed.
 */
function ownRunIds() {
  const finished = new Set<string>()
  const renamed = new Map<string, string>()
  const transform = () =>
    eachEvent((event) => {
      const { runId } = event
      if (typeof runId !== 'string') return event
      if (event.type === EventType.RUN_STARTED && finished.has(runId)) {
        renamed.set(runId, `${runId}:2`)
        return { ...event, runId: `${runId}:2`, parentRunId: runId }
      }
      if (event.type === EventType.RUN_FINISHED) finished.add(runId)
      const own = renamed.get(runId)
      if (!own) return event
      if (event.outcome?.type !== 'interrupt') return { ...event, runId: own }
      const interrupts = event.outcome.interrupts.map(
        (interrupt: Interrupt) => {
          const binding = readInterruptBinding(interrupt)
          return binding?.interruptedRunId === runId
            ? withInterruptBinding(interrupt, {
                ...binding,
                interruptedRunId: own,
              })
            : interrupt
        },
      )
      return { ...event, runId: own, outcome: { ...event.outcome, interrupts } }
    })
  return { transform, renamed }
}

describe('a steered run with its own run id', () => {
  it('still loses its approval on POST run', async () => {
    const { transform, renamed } = ownRunIds()
    const { interrupts } = await run({ steer: true, through: transform })
    expect(renamed.size, 'the stream has a second run to rename').toBe(1)
    // A new run id, with parentRunId and the interrupt bound to it, does not
    // bring the approval back. Ending the first run as a hand-off does
    // (repro.test.ts).
    expect(interrupts).toEqual([])
  })
})
