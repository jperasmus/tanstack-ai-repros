# background-summary-crosses-strategies

Feature request: [#2409](https://github.com/TanStack/ai/discussions/2409)

A summary that `withCompaction` prepares in the background is stored per thread with only its model. Another `withCompaction` with a different `strategyKey` on the same thread and store applies it as its own, and `onCompact` cannot say which thread it is about.

Each "release" in the test is a `withCompaction` with `background`, its own `strategyKey`, and a summarizer that returns a fixed text, over one shared metadata store.

- **Control, same strategy:** release 1 prepares a summary, and its next run applies it.
- **Control, other model:** the next run on another model drops it and reports `stale: true`.
- **Other strategy:** release 2 (`summary-v2`) applies the summary of release 1 (`summary-v1`), reports it in `onCompact` as its own, and the info has no `threadId`.

All tests pass today: they show the current behaviour, which the request asks to change. They also pass on `@tanstack/ai` 1.13.0 with `@tanstack/ai-compaction` 1.1.0.

```sh
pnpm test background-summary-crosses-strategies
```
