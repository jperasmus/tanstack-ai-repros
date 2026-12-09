# ai-harness: createHarnessHandler answers a server fault as 400 with its internal error message

A log store that fails to connect makes `POST /control` answer `400` with the store's error message (a database address) in the body, where it should be a `500` with a generic body. `handleHarnessSocket` sends the same message in its `internal` error frame. With a working store the prompt is accepted, and a bad request is `400` with its message (controls).

Run it: `pnpm test handler-answers-server-fault-as-400`

Issue: https://github.com/TanStack/ai/issues/2399
