# ai-harness: a turn that recovery settles never ends its run or its operation on the event feed

When recovery settles a stopped turn with `attempts_exhausted`, the `events` feed has its `RUN_STARTED` and `harness.operation.started` but never a `RUN_ERROR` or `harness.operation.finished`.

Run it: `pnpm test recovery-settle-leaves-run-open`

Issue: ISSUE_LINK
