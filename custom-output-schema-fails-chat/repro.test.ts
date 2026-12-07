import { chat, toolDefinition } from '@tanstack/ai'
import { fakeText } from '@tanstack/ai/testing'
import { expect, test } from 'vitest'
import { z } from 'zod'

// The tool's output schema has a part JSON Schema cannot express.
const lookup = toolDefinition({
  name: 'lookup',
  description: 'Looks up a record.',
  inputSchema: z.object({ id: z.string() }),
  outputSchema: z.object({
    id: z.custom<`rec_${string}`>(
      (value) => typeof value === 'string' && value.startsWith('rec_'),
    ),
  }),
}).server(({ id }) => ({ id: `rec_${id}` as const }))

test('a tool output schema with z.custom() does not fail a chat() that never calls the tool', async () => {
  const adapter = fakeText()
  adapter.setResponses([{ text: 'Hello.' }])

  // Today: rejects with "Custom types cannot be represented in JSON Schema"
  // before the adapter is called.
  const text = await chat({
    adapter,
    messages: [{ role: 'user', content: 'Hi.' }],
    tools: [lookup],
    stream: false,
    threadId: 'thread-1',
  })

  expect(text).toBe('Hello.')
  expect(adapter.state.callCount).toBe(1)
})
