# Contributing to Mirror

Thank you for your interest in Mirror. Contributions of all sizes are welcome, from typo fixes to
new provider support.

## Getting started

To use Mirror, install it from the
[Chrome Web Store](https://chromewebstore.google.com/detail/mirror-by-reveal/ikmhilpbgkmojkoncnckioicglnbibfo)
or [Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/mirror-by-reveal/apnpkkhoalnnppfedeapkhkciembfpce).
The steps below are for working on it.

Requirements: Node.js 24 (see `.nvmrc`) and pnpm 10.

```bash
pnpm install
pnpm test          # unit tests
pnpm build         # production builds for Chrome and Edge
pnpm --filter @mirror/extension dev   # development build with live reload
```

Before opening a pull request, run the same checks as CI:

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm check:manifest && pnpm check:network
```

## Workflow

1. Open an issue first for anything beyond a small fix, so the approach can be agreed.
2. Create a branch from `main` (for example `fix/idle-threshold`).
3. Open a pull request against `main`. CI must pass before review.

## Developer Certificate of Origin

All commits must be signed off to certify that you wrote the change or have the right to submit it
under the project's licence ([DCO 1.1](https://developercertificate.org/)):

```bash
git commit -s -m "Describe the change"
```

## Coding standards

- TypeScript in strict mode. Formatting and linting are handled by [Biome](https://biomejs.dev/).
- Measurement, attribution and calculation logic lives in `packages/core`, has no browser
  dependencies and must be covered by tests.
- Keep changes focused. Unrelated refactoring belongs in a separate pull request.

## Privacy rules

Mirror's privacy guarantees are part of its design, so they apply to every contribution:

- Do not add browser permissions, host permissions or network requests without prior discussion in
  an issue. CI enforces the approved permission set and the content security policy, and rejects
  network code outside `apps/extension/lib/net/`.
- Never read tab titles, page text or form contents beyond what [docs/PRIVACY-MODEL.md](docs/PRIVACY-MODEL.md) describes.
- Never persist URLs, query strings, record identifiers or client names.
- Do not add analytics, telemetry or error-reporting services.

## Releasing

Released versions are built from `main` and published by a maintainer. Both stores review every
version before anyone receives it, so a release is not immediate.

1. Raise the version in `apps/extension/package.json`.
2. Add the version to [CHANGELOG.md](CHANGELOG.md). Date its heading when it reaches the stores.
3. Run the checks above, then build the packages:

```bash
node scripts/fetch-model.mjs
pnpm --filter @mirror/extension zip   # writes a package per browser to apps/extension/.output
```

4. Upload the Chrome package to the Chrome Web Store listing and the Edge package to the Microsoft
   Edge Add-ons listing, and submit both for review. Browsers then update people automatically.

Anything merged to `main` is public before it ships, so a security fix should go out as a release
promptly rather than waiting for other work.

## Code of conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md).
