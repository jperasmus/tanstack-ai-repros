# transcription-no-per-call-fetch

Feature request: [#2440](https://github.com/TanStack/ai/discussions/2440)

`chat()` takes a `wrapFetch` per call, so one request can carry its own headers. `generateTranscription()` has no such option: headers live only on the adapter, which is shared by every call.

A local OpenAI-compatible server records the `Idempotency-Key` header of each request. A `wrapFetch` sets that header and counts its calls.

- **Control:** `chat({ ..., wrapFetch })` with the OpenAI chat completions adapter. The wrapper runs once, and the server gets `Idempotency-Key: chat-1`.
- **Gap:** `generateTranscription({ ..., wrapFetch })` with the OpenAI transcription adapter needs a `@ts-expect-error`. The wrapper never runs, and the server gets no header.

Both tests pass today: they show the current behaviour, which the request asks to change. They also pass on `@tanstack/ai` 1.13.1 with `@tanstack/ai-openai` 1.3.0. `pnpm exec tsc --noEmit` checks the `@ts-expect-error`.

```sh
pnpm test transcription-no-per-call-fetch
```
