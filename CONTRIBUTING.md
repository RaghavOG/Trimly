# Contributing

Thanks for your interest in Trimly!

## Getting started

1. Install dependencies: `pnpm install`
2. Create any needed local configuration (see `.env`)
3. Start a service for development: `pnpm -r dev`

## Submitting changes

- Keep changes small and focused.
- Add or update tests for behavior changes.
- Ensure formatting is applied (Prettier) and typechecks pass.

## Development workflow

- Pre-commit hook runs `pnpm lint-staged`
- Type checks can be run with: `pnpm typecheck`

