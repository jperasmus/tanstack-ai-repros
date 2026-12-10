# queued-follow-ups-run-separately

Feature request: [#2441](https://github.com/TanStack/ai/discussions/2441)

Follow-ups sent while a turn runs each run a turn of their own once it ends. There is no option to run the queued follow-ups together in the next turn.

The test sends `One.`, and while its model call runs, `Two.` and `Three.`.

- **Control:** sent with `mode: 'steer'`, both join the running turn. One more model call answers all three messages, and all three settle in one operation.
- **Gap:** sent with `mode: 'followUp'`, each runs its own turn: three model calls and three operations. `defineHarness({ followUps: 'together' })` needs a `@ts-expect-error`.

Both tests pass today: they show the current behaviour, which the request asks to change. They also pass on `@tanstack/ai-harness` 0.8.0. `pnpm exec tsc --noEmit` checks the `@ts-expect-error`.

```sh
pnpm test queued-follow-ups-run-separately
```
