import { createHarnessHost, defineHarness } from "@tanstack/ai-harness";
import { createHarnessHandler } from "@tanstack/ai-harness/server";
import { memoryPersistence } from "@tanstack/ai-persistence";
import { fakeText } from "@tanstack/ai/testing";
import { expect, test } from "vitest";

const MEDIA = { secret: "repro-media-secret-of-at-least-32-bytes!" };

/**
 * Opens `GET events` for thread t-1 and reads its first frame. Gives the
 * request's abort controller, the reader, and whether the stream has ended.
 */
async function openEvents(handler: (request: Request) => Promise<Response>) {
  const abort = new AbortController();
  const response = await handler(
    new Request("http://harness.test/events?threadId=t-1", {
      signal: abort.signal,
    }),
  );
  const reader = response.body!.getReader();
  await reader.read();
  let isEnded = false;
  // Reads the rest of the stream: whatever frames come, until it ends.
  const ended = (async () => {
    for (;;) {
      const { done } = await reader.read();
      if (done) break;
    }
    isEnded = true;
  })().catch(() => {});
  return { abort, reader, ended, isEnded: () => isEnded };
}

/** Lets the stream react to what just happened: one macrotask. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

function setup() {
  const harness = defineHarness({ name: "repro", adapter: fakeText() });
  const host = createHarnessHost({ persistence: memoryPersistence() });
  const handler = createHarnessHandler({
    host,
    harness,
    openAccess: { user: { id: "user-1" } },
    media: MEDIA,
  });
  return { harness, host, handler };
}

test("(control) host.close() ends an open events stream", async () => {
  const { host, handler } = setup();
  const events = await openEvents(handler);

  await host.close();
  await events.ended;

  expect(events.isEnded()).toBe(true);
});

test("aborting the request signal leaves the events stream open, and the handler takes no signal of its own", async () => {
  const { harness, host, handler } = setup();
  const events = await openEvents(handler);

  events.abort.abort();
  await settle();
  // The stream is still open: only cancelling the body or host.close()
  // ends it.
  expect(events.isEnded()).toBe(false);

  // The option this request asks for does not exist.
  createHarnessHandler({
    host,
    harness,
    openAccess: { user: { id: "user-1" } },
    media: MEDIA,
    // @ts-expect-error createHarnessHandler() takes no signal to end its streams.
    signal: new AbortController().signal,
  });

  await events.reader.cancel();
  await host.close();
});
