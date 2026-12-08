# ai-harness: a host whose copy of the log is behind runs an input id the log already has

Two hosts share one log; host B, which has not heard of input `same` yet, appends it a second time and calls its model, where it should answer `duplicate`.

Run it: `pnpm test stale-admission-runs-input-twice`

Issue: https://github.com/TanStack/ai/issues/2387
