# refused-thread-answers-403

Feature request: [#2453](https://github.com/TanStack/ai/discussions/2453)

With host `access`, `createHarnessHandler` answers a thread the caller may not reach with 403, and a thread that does not exist with 404. Any signed-in user can tell from the status whether a thread id exists.

The test uses a host where only `owner` may reach a thread, and one thread `exists` that the owner wrote to.

- **Control:** the owner reads `exists` (200), and a stranger gets 404 for `missing`.
- **Gap:** a stranger gets 403 for `exists` and 404 for `missing`. `createHarnessHandler({ refusedThread: 'not_found' })` needs a `@ts-expect-error`.

Both tests pass today: they show the current behaviour, which the request asks to change. They also pass on `@tanstack/ai-harness` 0.8.0. `pnpm exec tsc --noEmit` checks the `@ts-expect-error`.

```sh
pnpm test refused-thread-answers-403
```
