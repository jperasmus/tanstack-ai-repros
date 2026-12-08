# ai/ai-client: a subscribed ChatClient stays streaming after a run that pauses on an interrupt

A `ChatClient` that follows a run through `subscribe()` stays `streaming` after a run that pauses on a client tool, because of the `MESSAGES_SNAPSHOT` just before the `RUN_FINISHED`; without the snapshot it returns to `ready` (control).

`processor.test.ts` shows the cause one level down: `StreamProcessor` resets its run state on a snapshot mid-run, so a run that ends after a snapshot fires no `onStreamEnd` and loses its `finishReason`, `model` and `responseId`, the first of two overlapping runs ends the stream early, and tool call arguments streamed after the snapshot are lost. Each case has a control without the snapshot.

Run it: `pnpm test subscribed-client-stays-streaming-after-pause`

Issue: https://github.com/TanStack/ai/issues/2388
