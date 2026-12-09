# ai-harness: a late-join steer streams a second run after a final RUN_FINISHED, so ChatClient drops the approval it ends on

A steer that waits out a turn's last model call runs as a second run after the first run's final `RUN_FINISHED`, so `ChatClient` on `POST run` drops the approval that run ends on. Without the steer it is listed (control), and so it is when the first run ends as a hand-off (control). `own-run-id.test.ts` shows that giving the second run its own run id does not bring it back.

Run it: `pnpm test steer-reuses-finished-run-id`

Issue: https://github.com/TanStack/ai/issues/2398
