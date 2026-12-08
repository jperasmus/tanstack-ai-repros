import { EventType, StreamProcessor } from '@tanstack/ai'
import type { StreamChunk, UIMessage } from '@tanstack/ai'
import { describe, expect, it } from 'vitest'

// The same root cause, one level down: StreamProcessor resets its run state
// on a MESSAGES_SNAPSHOT that arrives while a run is in progress. Each case
// runs once without the snapshot (control) and once with it.

const at = 0
const runStarted = (runId: string): StreamChunk => ({
  type: EventType.RUN_STARTED,
  runId,
  threadId: 't-1',
  timestamp: at,
})
const runFinished = (
  runId: string,
  finishReason: 'stop' | 'tool_calls',
  identity: { model?: string; responseId?: string } = {},
): StreamChunk => ({
  type: EventType.RUN_FINISHED,
  runId,
  threadId: 't-1',
  timestamp: at,
  ...identity,
  metadata: { tanstack: { finishReason } },
})
const textStart = (messageId: string): StreamChunk => ({
  type: EventType.TEXT_MESSAGE_START,
  messageId,
  role: 'assistant',
  timestamp: at,
})
const text = (messageId: string, delta: string): StreamChunk => ({
  type: EventType.TEXT_MESSAGE_CONTENT,
  messageId,
  delta,
  timestamp: at,
})
const textEnd = (messageId: string): StreamChunk => ({
  type: EventType.TEXT_MESSAGE_END,
  messageId,
  timestamp: at,
})
const toolStart = (
  toolCallId: string,
  parentMessageId: string,
): StreamChunk => ({
  type: EventType.TOOL_CALL_START,
  toolCallId,
  toolCallName: 'search',
  parentMessageId,
  timestamp: at,
})
const toolArgs = (toolCallId: string, delta: string): StreamChunk => ({
  type: EventType.TOOL_CALL_ARGS,
  toolCallId,
  delta,
  timestamp: at,
})
const toolEnd = (toolCallId: string): StreamChunk => ({
  type: EventType.TOOL_CALL_END,
  toolCallId,
  timestamp: at,
})
const snapshot = (assistant: Record<string, unknown>): StreamChunk =>
  ({
    type: EventType.MESSAGES_SNAPSHOT,
    timestamp: at,
    messages: [{ id: 'u1', role: 'user', content: 'Hi' }, assistant],
  }) as StreamChunk

/** A processor that records the messages `onStreamEnd` fires for. */
function processor() {
  const streamEnds: Array<string> = []
  const it = new StreamProcessor({
    events: {
      onStreamEnd: (message: UIMessage) => streamEnds.push(message.id),
    },
  })
  return { it, streamEnds }
}

const message = (p: StreamProcessor, id: string) =>
  p.getMessages().find((m) => m.id === id)

const cases = [
  { name: '(control) without the snapshot', snap: false },
  { name: 'with the snapshot', snap: true },
]

describe('StreamProcessor, a snapshot before the RUN_FINISHED of a run', () => {
  it.each(cases)(
    'ends the stream and tags the message with the run: $name',
    ({ snap }) => {
      const p = processor()
      for (const chunk of [
        runStarted('r1'),
        textStart('m1'),
        text('m1', 'Hello'),
        textEnd('m1'),
        ...(snap
          ? [snapshot({ id: 'm1', role: 'assistant', content: 'Hello' })]
          : []),
        runFinished('r1', 'stop', { model: 'gpt-x', responseId: 'resp-1' }),
      ]) {
        p.it.processChunk(chunk)
      }
      // With the snapshot today: { streamEnds: [], tanstack: undefined }.
      expect({
        streamEnds: p.streamEnds,
        tanstack: message(p.it, 'm1')?.metadata?.tanstack,
      }).toEqual({
        streamEnds: ['m1'],
        tanstack: {
          finishReason: 'stop',
          model: 'gpt-x',
          responseId: 'resp-1',
        },
      })
    },
  )
})

describe('StreamProcessor, a snapshot while two runs overlap', () => {
  it.each(cases)(
    'is not done when the first run finishes and the second goes on: $name',
    ({ snap }) => {
      const p = processor()
      for (const chunk of [
        runStarted('r1'),
        runStarted('r2'),
        textStart('m2'),
        text('m2', 'Two'),
        ...(snap
          ? [snapshot({ id: 'm2', role: 'assistant', content: 'Two' })]
          : []),
        runFinished('r1', 'stop'),
      ]) {
        p.it.processChunk(chunk)
      }
      // With the snapshot today: true. r2 has not finished.
      expect(p.it.getState().done).toBe(false)
    },
  )
})

describe('StreamProcessor, a snapshot in the middle of a tool call', () => {
  it.each(cases)(
    'keeps the arguments streamed after the snapshot: $name',
    ({ snap }) => {
      const p = processor()
      for (const chunk of [
        runStarted('r1'),
        toolStart('tc1', 'm1'),
        toolArgs('tc1', '{"q":'),
        ...(snap
          ? [
              snapshot({
                id: 'm1',
                role: 'assistant',
                content: '',
                toolCalls: [
                  {
                    id: 'tc1',
                    type: 'function',
                    function: { name: 'search', arguments: '{"q":' },
                  },
                ],
              }),
            ]
          : []),
        toolArgs('tc1', '"x"}'),
        toolEnd('tc1'),
        runFinished('r1', 'tool_calls'),
      ]) {
        p.it.processChunk(chunk)
      }
      const call = message(p.it, 'm1')?.parts.find(
        (part) => part.type === 'tool-call',
      )
      // With the snapshot today: arguments '{"q":' and no input.
      expect(call).toMatchObject({
        arguments: '{"q":"x"}',
        input: { q: 'x' },
      })
    },
  )
})
