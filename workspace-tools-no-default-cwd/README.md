# workspace-tools-no-default-cwd

Feature request: [#2439](https://github.com/TanStack/ai/discussions/2439)

The working folder of `workspaceTools()` comes only from each thread's `cwd` setting. There is no default, so a harness that should start in a subfolder has to store the setting in every thread.

A monorepo has one `README.md` at the root and one in `packages/app`. The model reads the relative path `README.md`.

- **Control:** after `updateThreadSettings({ settings: { cwd: 'packages/app' } })`, the read returns the app's README, and the log keeps the setting with the user who made it.
- **Gap:** `workspaceTools({ root, cwd: 'packages/app' })` needs a `@ts-expect-error`, and the read returns the root README.

Both tests pass today: they show the current behaviour, which the request asks to change. They also pass on `@tanstack/ai-harness` 0.8.0. `pnpm exec tsc --noEmit` checks the `@ts-expect-error`.

```sh
pnpm test workspace-tools-no-default-cwd
```
