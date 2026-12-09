# background-job-stopped-on-move

Feature request: [#2408](https://github.com/TanStack/ai/discussions/2408)

A `bash` background job cannot outlive its host, even when it runs in a sandbox that does. The test uses a fake sandbox whose processes run until they exit or are killed, bound with `workspace.bind` and `reattach`.

- **Control:** the model starts `npm test` in the background, and it exits on the same host. The log gets `Background job bash-1 ended.` with its exit code.
- **Host move:** the same job, then `host.close()`, as in a rolling deploy. The close kills the process in the sandbox, and the next host notes `Background job bash-1 stopped when the host restarted.`

Both tests pass today: they show the current behaviour, which the request asks to change. They also pass on `@tanstack/ai-harness` 0.8.0.

```sh
pnpm test background-job-stopped-on-move
```
