# ai-harness: a late-join steer runs a second run under a run id that already finished, so ChatClient drops its interrupt

A steer that waits out the last model call runs under the run id that already finished, so `ChatClient` drops the approval that run ends on; without the steer it is listed (control).

Run it: `pnpm test steer-reuses-finished-run-id`

Issue: ISSUE_LINK
