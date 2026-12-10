import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { chat, generateTranscription } from '@tanstack/ai'
import type { FetchWrapper } from '@tanstack/ai'
import {
  createOpenaiChatCompletions,
  createOpenaiTranscription,
} from '@tanstack/ai-openai'
import { afterAll, beforeAll, expect, test } from 'vitest'

/**
 * An OpenAI-compatible server. It records the path and the
 * `Idempotency-Key` header of each request, and answers a chat completion
 * with "ok" and a transcription with "hello".
 */
const seen: Array<{ path: string; key: string | undefined }> = []
const server = createServer(async (req, res) => {
  for await (const _ of req) {
    // Read the whole body before answering.
  }
  const key = req.headers['idempotency-key']
  seen.push({
    path: req.url ?? '',
    key: typeof key === 'string' ? key : undefined,
  })
  if (req.url?.endsWith('/chat/completions')) {
    const chunk = (delta: object, finish: string | null) =>
      `data: ${JSON.stringify({
        id: 'c1',
        object: 'chat.completion.chunk',
        created: 1,
        model: 'gpt-4o-mini',
        choices: [{ index: 0, delta, finish_reason: finish }],
      })}\n\n`
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end(
      chunk({ role: 'assistant', content: 'ok' }, null) +
        chunk({}, 'stop') +
        'data: [DONE]\n\n',
    )
    return
  }
  res.writeHead(200, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ text: 'hello' }))
})

let baseURL = ''
beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`
})
afterAll(() => {
  server.close()
})

/** Adds an `Idempotency-Key` header to the request, and counts the calls. */
function withKey(key: string) {
  const calls = { count: 0 }
  const wrapFetch: FetchWrapper = (next) => (input, init) => {
    calls.count += 1
    const headers = new Headers(init?.headers)
    headers.set('Idempotency-Key', key)
    return next(input, { ...init, headers })
  }
  return { wrapFetch, calls }
}

test('(control) chat() takes a wrapFetch per call, and the request carries its header', async () => {
  seen.length = 0
  const { wrapFetch, calls } = withKey('chat-1')
  const { text } = await chat({
    adapter: createOpenaiChatCompletions('gpt-4o-mini', 'sk-test', {
      baseURL,
    }),
    messages: [{ role: 'user', content: 'hi' }],
    threadId: 'repro',
    stream: false,
    wrapFetch,
  })
  expect(text).toBe('ok')
  expect(calls.count).toBe(1)
  expect(seen).toEqual([{ path: '/v1/chat/completions', key: 'chat-1' }])
})

test('generateTranscription() has no per-call wrapFetch: the wrapper never runs and the header never arrives', async () => {
  seen.length = 0
  const { wrapFetch, calls } = withKey('upload-1')
  const result = await generateTranscription({
    adapter: createOpenaiTranscription('whisper-1', 'sk-test', { baseURL }),
    audio: new Blob([Uint8Array.from([1, 2, 3])], { type: 'audio/webm' }),
    threadId: 'repro',
    // @ts-expect-error generateTranscription() takes no wrapFetch.
    wrapFetch,
  })
  expect(result.text).toBe('hello')
  expect(calls.count).toBe(0)
  expect(seen).toEqual([{ path: '/v1/audio/transcriptions', key: undefined }])
})
