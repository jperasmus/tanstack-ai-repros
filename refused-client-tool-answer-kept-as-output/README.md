# ai-client: a refused client tool answer stays on the tool call as its output

After the server refuses a client tool answer, the interrupt is open again (`error`, `canResolve: true`), but the tool-call part still holds the refused answer as its `output`.

Run it: `pnpm test refused-client-tool-answer-kept-as-output`

Issue: ISSUE_LINK
