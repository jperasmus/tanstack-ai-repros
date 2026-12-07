# ai/ai-client: a subscribed ChatClient stays streaming after a run that pauses on an interrupt

A `ChatClient` that follows a run through `subscribe()` stays `streaming` after a run that pauses on a client tool, because of the `MESSAGES_SNAPSHOT` just before the `RUN_FINISHED`; without the snapshot it returns to `ready` (control).

Run it: `pnpm test subscribed-client-stays-streaming-after-pause`

Issue: ISSUE_LINK
