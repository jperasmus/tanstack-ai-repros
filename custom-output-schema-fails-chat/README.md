# ai: chat() throws on a tool outputSchema with z.custom() before any model call

A tool whose `outputSchema` has a `z.custom()` field makes `chat()` reject with "Custom types cannot be represented in JSON Schema" before the model is called, even though the model never calls the tool. The same tool with a plain output schema answers, and the Anthropic adapter's request carries its input schema and not its output schema (controls).

Run it: `pnpm test custom-output-schema-fails-chat`

Issue: https://github.com/TanStack/ai/issues/2403
