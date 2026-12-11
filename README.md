# TanStack AI bug reproductions

Minimal, deterministic reproductions of [TanStack AI](https://github.com/TanStack/ai) bugs, each linked to its upstream issue. They run against the pinned npm versions in `package.json`, with fake models: no network and no API keys.

Each test asserts the expected behaviour, so it fails today and passes once the bug is fixed upstream. A test named `(control)` shows the same setup without the trigger, and passes.

## Run

```sh
pnpm install
pnpm test                      # all
pnpm test <folder>             # one, for example: pnpm test resolve-drops-model-override
```

## Reproductions

| Folder | Issue title | Issue |
| --- | --- | --- |
| [stale-admission-runs-input-twice](./stale-admission-runs-input-twice) | ai-harness: a host whose copy of the log is behind runs an input id the log already has | [#2387](https://github.com/TanStack/ai/issues/2387) |
| [subscribed-client-stays-streaming-after-pause](./subscribed-client-stays-streaming-after-pause) | ai/ai-client: a subscribed ChatClient stays streaming after a run that pauses on an interrupt | [#2388](https://github.com/TanStack/ai/issues/2388) |
| [compose-strategies-skips-forced-compaction](./compose-strategies-skips-forced-compaction) | ai-compaction: composeStrategies does nothing on the overflow retry, compactNext and background summaries | [#2390](https://github.com/TanStack/ai/issues/2390) |
| [offered-input-leaves-thread-running](./offered-input-leaves-thread-running) | ai-harness: host.events() reports a thread running for good after an input it offered ran on the owner | [#2397](https://github.com/TanStack/ai/issues/2397) |
| [steer-reuses-finished-run-id](./steer-reuses-finished-run-id) | ai-harness: a late-join steer streams a second run after a final RUN_FINISHED, so ChatClient drops the approval it ends on | [#2398](https://github.com/TanStack/ai/issues/2398) |
| [handler-answers-server-fault-as-400](./handler-answers-server-fault-as-400) | ai-harness: createHarnessHandler answers a server fault as 400 with its internal error message | [#2399](https://github.com/TanStack/ai/issues/2399) |
| [resolve-drops-model-override](./resolve-drops-model-override) | ai-harness: a resolve continues the stopped turn without its overrides.model | [#2400](https://github.com/TanStack/ai/issues/2400) |
| [refused-client-tool-answer-kept-as-output](./refused-client-tool-answer-kept-as-output) | ai-client: a client tool answer that does not go through stays on the tool call as its output | [#2401](https://github.com/TanStack/ai/issues/2401) |
| [recovery-settle-leaves-run-open](./recovery-settle-leaves-run-open) | ai-harness: a turn that recovery settles never ends its run or its operation on the event feed | [#2402](https://github.com/TanStack/ai/issues/2402) |
| [custom-output-schema-fails-chat](./custom-output-schema-fails-chat) | ai: chat() throws on a tool outputSchema with z.custom() before any model call | [#2403](https://github.com/TanStack/ai/issues/2403) |

## Feature requests

Each test here shows today's behaviour and passes. The linked discussion asks to change it.

| Folder | Discussion title | Discussion |
| --- | --- | --- |
| [instructions-and-skills-read-the-host](./instructions-and-skills-read-the-host) | ai-harness/ai-skills: read project instructions and skills through the workspace of workspaceTools() | [#2407](https://github.com/TanStack/ai/discussions/2407) |
| [background-job-stopped-on-move](./background-job-stopped-on-move) | ai-harness: let a background job in a sandbox outlive its host by reattaching to it | [#2408](https://github.com/TanStack/ai/discussions/2408) |
| [background-summary-crosses-strategies](./background-summary-crosses-strategies) | ai-compaction: give prepared summaries, records and onCompact the strategy key and the thread | [#2409](https://github.com/TanStack/ai/discussions/2409) |
| [observed-input-status-waits](./observed-input-status-waits) | ai-harness: a non-waiting read of an input's status on an observed session | [#2410](https://github.com/TanStack/ai/discussions/2410) |
| [handler-streams-need-host-close](./handler-streams-need-host-close) | ai-harness: let a server end the handler's open event streams without host.close() | [#2452](https://github.com/TanStack/ai/discussions/2452) |
| [refused-thread-answers-403](./refused-thread-answers-403) | ai-harness: an option for createHarnessHandler to answer a refused thread as not found | [#2453](https://github.com/TanStack/ai/discussions/2453) |
| [queued-follow-ups-run-separately](./queued-follow-ups-run-separately) | ai-harness: an option to run the queued follow-ups together in the next turn | [#2441](https://github.com/TanStack/ai/discussions/2441) |
| [workspace-tools-no-default-cwd](./workspace-tools-no-default-cwd) | ai-harness: a default working folder for workspaceTools() | [#2439](https://github.com/TanStack/ai/discussions/2439) |
| [transcription-no-per-call-fetch](./transcription-no-per-call-fetch) | ai: a per-call wrapFetch for generateTranscription(), like chat() | [#2440](https://github.com/TanStack/ai/discussions/2440) |

## License

MIT
