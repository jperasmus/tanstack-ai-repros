# instructions-and-skills-read-the-host

Feature request: [#2407](https://github.com/TanStack/ai/discussions/2407)

`projectInstructions()` and `skills()` read the host's file system, not the workspace that `workspaceTools()` works in. With a backend that keeps the workspace somewhere else, as a sandbox does, the file tools see the checkout, but the model gets no instructions and no skills.

- **Control:** `workspaceTools({ root: dir })` on this machine. The first model request has the text of `AGENTS.md` and the description of the skill.
- **Gap:** the same checkout behind a backend that serves it at `/workspace`. The model's `read_file('/workspace/AGENTS.md')` returns the file, but the first request has neither the instructions nor the skill, because both plugins look at `/workspace` on the host.

Both tests pass today: they show the current behaviour, which the request asks to change. They also pass on `@tanstack/ai-harness` 0.8.0 with `@tanstack/ai-skills` 1.0.7.

```sh
pnpm test instructions-and-skills-read-the-host
```
