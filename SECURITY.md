# Security policy

## Supported versions

The supported version is the current release, 1.2.0, in the Chrome Web Store and Microsoft Edge
Add-ons. Security fixes are applied to the `main` branch and go into the next release, which
browsers install automatically. Earlier versions are not supported.

## Reporting a vulnerability

Please report vulnerabilities privately. Do not open a public issue.

- Use GitHub's [private vulnerability reporting](https://github.com/revealos/reveal-mirror/security/advisories/new), or
- email [hello@revealos.com](mailto:hello@revealos.com) with "Security" in the subject line.

Please include a description of the issue, steps to reproduce and the potential impact.
**Please do not include client data, credentials or confidential financial records** in any report.

We aim to acknowledge reports within three working days and will keep you informed of progress
towards a fix. We will credit reporters who wish to be named once a fix is released.

## Scope

In scope:

- The browser extension and its handling of permissions, locally stored data, exports and deletion.
- Anything that causes Mirror to collect, retain or transmit more information than
  [docs/PRIVACY-MODEL.md](docs/PRIVACY-MODEL.md) describes.
- The build and release pipeline in this repository.

Out of scope:

- Vulnerabilities in the accounting applications Mirror observes. Please report those to the vendor.
- Issues that require an already compromised device or browser profile.
