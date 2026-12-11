import { createHarnessHost, defineHarness } from "@tanstack/ai-harness";
import { createHarnessHandler } from "@tanstack/ai-harness/server";
import { memoryPersistence } from "@tanstack/ai-persistence";
import { fakeText } from "@tanstack/ai/testing";
import { expect, test } from "vitest";

const MEDIA = { secret: "repro-media-secret-of-at-least-32-bytes!" };

/**
 * A host where only `owner` may reach a thread, and one thread, `exists`,
 * that the owner wrote to. Gives a function that reads a thread's snapshot
 * as a user, and gives the answer's status.
 */
async function setup() {
  const adapter = fakeText();
  adapter.setResponses([{ text: "Hello." }]);
  const harness = defineHarness({ name: "repro", adapter });
  const host = createHarnessHost({
    persistence: memoryPersistence(),
    access: {
      getUser: ({ request }) => ({ id: request.headers.get("x-user") ?? "anon" }),
      rules: { isAllowed: ({ user }) => user.id === "owner" },
    },
  });
  const handler = createHarnessHandler({ host, harness, media: MEDIA });
  const owner = await host.open(harness, {
    threadId: "exists",
    user: { id: "owner" },
  });
  await owner.send("Hi.", { inputId: "i-1" });
  await owner.settled({ inputId: "i-1" });
  await owner.close();

  const statusOf = async (threadId: string, user: string) =>
    (
      await handler(
        new Request(`http://harness.test/snapshot?threadId=${threadId}`, {
          headers: { "x-user": user },
        }),
      )
    ).status;
  return { harness, host, statusOf };
}

test("(control) the owner reads the thread, and nobody reads a thread that does not exist", async () => {
  const { host, statusOf } = await setup();

  expect(await statusOf("exists", "owner")).toBe(200);
  expect(await statusOf("missing", "stranger")).toBe(404);
  await host.close();
});

test("a stranger gets 403 for a thread that exists, so the answer tells which threads exist", async () => {
  const { harness, host, statusOf } = await setup();

  expect({
    exists: await statusOf("exists", "stranger"),
    missing: await statusOf("missing", "stranger"),
  }).toEqual({ exists: 403, missing: 404 });

  // The option this request asks for does not exist.
  createHarnessHandler({
    host,
    harness,
    media: MEDIA,
    // @ts-expect-error createHarnessHandler() has no option to answer a refused thread as missing.
    refusedThread: "not_found",
  });
  await host.close();
});
