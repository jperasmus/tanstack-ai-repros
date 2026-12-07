# ai: chat() throws on a tool outputSchema with z.custom() before any model call

A tool whose `outputSchema` has a `z.custom()` field makes `chat()` reject with "Custom types cannot be represented in JSON Schema" before the model is called, even though the model never calls the tool.

Run it: `pnpm test custom-output-schema-fails-chat`

Issue: ISSUE_LINK
