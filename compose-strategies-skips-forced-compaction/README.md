# ai-compaction: composeStrategies does nothing on the overflow retry, compactNext and background summaries

After a context overflow or `compactNext`, `evictOldest` alone compacts the next call, but the same strategy inside `composeStrategies` sends all 5 messages unchanged.

Run it: `pnpm test compose-strategies-skips-forced-compaction`

Issue: ISSUE_LINK
