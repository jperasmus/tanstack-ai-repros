# ai-harness: host.events() reports a thread running for good after an input it offered ran on the owner

A host that offered an input to the owning host reports the thread `running` in `host.events()` after the input settled, although its snapshot has no active operation. With the notifications on time it reports `idle` (control).

Run it: `pnpm test offered-input-leaves-thread-running`

Issue: https://github.com/TanStack/ai/issues/2397
