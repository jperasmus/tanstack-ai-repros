# ai-compaction: composeStrategies does nothing on the overflow retry, compactNext and background summaries

After a context overflow or `compactNext`, `evictOldest` alone compacts the next call, but the same strategy inside `composeStrategies` sends all 5 messages unchanged.

`more-paths.test.ts` shows the two other paths where `withCompaction` compacts under `maxTokens`: in a background summary the composed strategy prepares nothing, and with `countTokens: 'usage'` over `maxTokens` the call gets all 7 messages. `evictOldest` alone compacts on both.

Run it: `pnpm test compose-strategies-skips-forced-compaction`

Issue: https://github.com/TanStack/ai/issues/2390
