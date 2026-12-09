# ai-harness: a resolve continues the stopped turn without its overrides.model

A turn sent with `overrides: { model: 'large' }` stops for an approval, and `session.resolve()` finishes it on the harness default model instead of `large`. A plugin's `adapter()` sees the stopped turn's overrides, but `undefined` on the resolve turn.

Run it: `pnpm test resolve-drops-model-override`

Issue: https://github.com/TanStack/ai/issues/2400
