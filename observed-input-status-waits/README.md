# observed-input-status-waits

Feature request: [#2410](https://github.com/TanStack/ai/discussions/2410)

On a host that has not opened a thread, `host.observe(...).settled({ inputId })` is the only read of how an input ended, and it waits. With a signal that already aborted it does not wait, but it then gives the same answer for an input that still runs and for an id that was never sent.

A writer host has two inputs on one thread: `done` ended, and `running` waits on its model call. A second host observes the thread.

- **Control:** the observer gets the settlement of `done`, and the open session refuses `never-sent` at once.
- **Gap:** with a signal that already aborted, the observer's `settled` rejects with the abort reason for both `running` and `never-sent`.

Both tests pass today: they show the current behaviour, which the request asks to change. They also pass on `@tanstack/ai-harness` 0.8.0.

```sh
pnpm test observed-input-status-waits
```
