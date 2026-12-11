# handler-streams-need-host-close

Feature request: [#2452](https://github.com/TanStack/ai/discussions/2452)

The SSE streams of `createHarnessHandler` end only when the client cancels the body or when `host.close()` stops them. They do not follow the request's signal, and the handler takes no signal of its own, so a server cannot end its open streams while it keeps the host running.

The test opens `GET events` and reads its first frame.

- **Control:** `host.close()` ends the stream.
- **Gap:** aborting the request's signal leaves the stream open. `createHarnessHandler({ signal })` needs a `@ts-expect-error`.

Both tests pass today: they show the current behaviour, which the request asks to change. They also pass on `@tanstack/ai-harness` 0.8.0. `pnpm exec tsc --noEmit` checks the `@ts-expect-error`.

```sh
pnpm test handler-streams-need-host-close
```
