import { chat, toolDefinition } from '@tanstack/ai'
import { createAnthropicChat } from '@tanstack/ai-anthropic'
import { fakeText } from '@tanstack/ai/testing'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

const inputSchema = z.object({ id: z.string().describe('INPUT_FIELD') })

// The output schema has a part JSON Schema cannot express.
const custom = toolDefinition({
  name: 'lookup',
  description: 'Looks up a record.',
  inputSchema,
  outputSchema: z.object({
    id: z.custom<`rec_${string}`>(
      (value) => typeof value === 'string' && value.startsWith('rec_'),
    ),
  }),
}).server(({ id }) => ({ id: `rec_${id}` as const }))

// The same tool with an output schema JSON Schema can express.
const plain = toolDefinition({
  name: 'lookup',
  description: 'Looks up a record.',
  inputSchema,
  outputSchema: z.object({ id: z.string().describe('OUTPUT_FIELD') }),
}).server(({ id }) => ({ id: `rec_${id}` }))

/**
 * An Anthropic adapter whose requests go to `requests`, and that answers
 * each with the text 'Hello.'.
 */
function anthropic() {
  const requests: Array<string> = []
  const events = [
    {
      type: 'message_start',
      message: {
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-sonnet-5',
        content: [],
        stop_reason: null,
        usage: { input_tokens: 1, output_tokens: 0 },
      },
    },
    {
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'text', text: '' },
    },
    {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text: 'Hello.' },
    },
    { type: 'content_block_stop', index: 0 },
    {
      type: 'message_delta',
      delta: { stop_reason: 'end_turn' },
      usage: { output_tokens: 1 },
    },
    { type: 'message_stop' },
  ]
  const fetch: typeof globalThis.fetch = async (input, init) => {
    requests.push(await new Request(input, init).text())
    return new Response(
      events
        .map(
          (event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`,
        )
        .join(''),
      { headers: { 'content-type': 'text/event-stream' } },
    )
  }
  const adapter = createAnthropicChat('claude-sonnet-5', 'test-key', { fetch })
  return { adapter, requests }
}

const ask = (
  adapter: Parameters<typeof chat>[0]['adapter'],
  tool: typeof plain | typeof custom,
) =>
  chat({
    adapter,
    messages: [{ role: 'user', content: 'Hi.' }],
    tools: [tool],
    stream: false,
    threadId: 'thread-1',
  })

describe('chat() with a tool the model does not call', () => {
  it('answers when the output schema converts (control)', async () => {
    const adapter = fakeText()
    adapter.setResponses([{ text: 'Hello.' }])
    expect(await ask(adapter, plain)).toMatchObject({ text: 'Hello.' })
  })

  it('answers when the output schema has z.custom()', async () => {
    const adapter = fakeText()
    adapter.setResponses([{ text: 'Hello.' }])
    // Today: rejects with "Custom types cannot be represented in JSON Schema"
    // before the adapter is called.
    expect(await ask(adapter, custom)).toMatchObject({ text: 'Hello.' })
    expect(adapter.state.callCount).toBe(1)
  })
})

describe('the Anthropic adapter', () => {
  it('sends the input schema of a tool and not its output schema (control)', async () => {
    const { adapter, requests } = anthropic()
    expect(await ask(adapter, plain)).toMatchObject({ text: 'Hello.' })
    expect(requests).toHaveLength(1)
    expect(requests[0]).toContain('INPUT_FIELD')
    expect(requests[0]).not.toContain('OUTPUT_FIELD')
  })

  it('sends the request when the output schema has z.custom()', async () => {
    const { adapter, requests } = anthropic()
    // Today: rejects as above, and requests is [].
    expect(await ask(adapter, custom)).toMatchObject({ text: 'Hello.' })
    expect(requests).toHaveLength(1)
  })
})
