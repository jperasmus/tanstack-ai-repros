# ai-harness: a turn that recovery settles never ends its run or its operation on the event feed

When recovery settles a stopped turn with `attempts_exhausted`, the `events` feed has its `RUN_STARTED` and `harness.operation.started` but never a `RUN_ERROR` or `harness.operation.finished`. A turn that fails while it runs ends both, and a turn that recovery runs again gets `harness.operation.resumed` (controls).

Run it: `pnpm test recovery-settle-leaves-run-open`

Issue: https://github.com/TanStack/ai/issues/2402
