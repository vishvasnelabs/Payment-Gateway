# Vendored component: Hyperswitch Control Centre

This directory is a **vendored fork** of the Hyperswitch control centre. It is not
our code, and the rules below exist so we can tell the two apart at any moment.

| | |
|---|---|
| Upstream | `https://github.com/juspay/hyperswitch-control-center` |
| Commit | `aca980d3c207c459ed6b2b897f79fb76e8fbbdd5` |
| Tag | `2026.12.08.0` |
| Vendored on | 8 December 2026 |
| Licence | Apache-2.0 — `LICENSE` retained unmodified |
| Excluded from the fork | `.git`, `node_modules`, `dist`, `lib`, `playwright-tests`, `.github` |

## Why it is vendored rather than depended on

We need to change its branding, its build output and its API target. Those are not
configuration points it exposes completely, so a fork is honest about the work
involved. It is pinned by commit so an upstream change cannot arrive unannounced.

## Local modifications

Every change we make must be listed here, with the reason. This is the list that
makes an upstream upgrade a reviewable task instead of archaeology.

| # | File | Change | Reason |
|---|---|---|---|
| 1 | `src/server/Server.res` | `PORT` environment variable honoured, defaulting to the previous hardcoded value | run beside the operator instance on the same machine |
| 2 | `config/config.toml` | `api_url` points at the Nelabs BFF; `logo_url`, `favicon_url` set; `branding` enabled | the interface must speak to our backend, not the engine |
| 3 | `config/theme.json` | Nelabs primary colour and sidebar tokens; logo and favicon URLs | brand |
| 4 | `public/assets/nelabs-logo.svg`, `public/assets/nelabs-favicon.svg` | new files | brand |
| 5 | `public/hyperswitch/index.html` | document title | brand |
| 6 | `src/**/*.res` | user-visible "Hyperswitch" strings replaced with Nelabs wording | brand |

Regenerate `lib/` and `dist/` with `npm run re:build` and `npm run build:prod`; they
are build artefacts and are not committed.

## Licence and attribution obligations

Apache-2.0 permits modification and redistribution, provided the licence and any
`NOTICE` file are preserved and modified files carry a statement of change. Both
conditions are met: `LICENSE` is untouched, and modifications are enumerated above.

**Trademark is a separate matter.** The Apache-2.0 grant covers copyright, not
brand. The Hyperswitch name and logo must not appear in anything a merchant sees,
and our fork must not suggest endorsement by Juspay. A test asserts the string
does not appear in the built output.

## Upgrading

Follow the same discipline as the engine pin:

1. Fetch the new upstream commit into a scratch directory.
2. Re-apply the modifications listed above; if a change is no longer needed, say so
   in this file rather than silently dropping it.
3. Run the adapter contract tests — an upstream response-shape change should fail a
   test, not a screen.
4. Capture screenshots of the merchant build for comparison.
5. Update the commit and tag in this table, in one commit that touches nothing else.

## What is deliberately not here

- **No engine code.** The payment engine remains `~/hyperswitch`, pinned separately.
- **No merchant business logic.** Permissions, verification policy, UTR and copy
  live in the Nelabs platform. This application renders them; it does not own them.
- **Its test suite.** Upstream Playwright tests were excluded: they assert their
  backend's behaviour, and keeping them would imply a guarantee we cannot make.
