# Contributing

Keep changes small, typed and verifiable. Preserve the separation between renderer presentation, preload contracts, main-process authority and agent execution.

Before submitting a change, run:

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

Never commit real credentials, databases, logs, build output or signing material. Any new tool must declare its capability scope and risk level.
