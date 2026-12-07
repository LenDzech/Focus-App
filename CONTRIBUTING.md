# Contributing

Thanks for your interest in Focus.

1. Fork the repository and create a branch from `main`.
2. `npm install`, then make your change.
3. Run `npm test && npm run typecheck`. For changes to the interface, also run the checks listed in the README under **Development › Checks**.
4. Open a pull request that explains what changed and why.

Guidelines:
- Keep user data local. A change must not send data off the device without an explicit, per-use consent step.
- Activity numbers describe what was recorded and never claim to measure productivity.
- Rules that both apps share belong in `packages/core`, with tests.
- Keep every control usable by keyboard and screen reader, with text contrast at WCAG AA in all appearance options.
