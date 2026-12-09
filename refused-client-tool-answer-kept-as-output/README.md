# ai-client: a client tool answer that does not go through stays on the tool call as its output

After the server refuses a client tool answer, or its request fails, the interrupt is open again (`error`, `canResolve: true`), but the tool-call part still holds the answer as its `output`. An approval whose request fails goes back to `approval-requested` (control).

Run it: `pnpm test refused-client-tool-answer-kept-as-output`

Issue: https://github.com/TanStack/ai/issues/2401
