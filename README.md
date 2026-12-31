# Nelabs Payment Orchestration Platform

Nelabs payment orchestration platform: TypeScript/Node services, console UI, Hyperswitch integration layer, storefront demo, architecture artifacts, implementation plans, test suite and reports.

## Folder contents

- `Code/platform — backend services, console/UI apps, shareable console source, migrations, contracts, infra, tests, runbooks and platform docs`
- `Code/storefront-demo-2026-12-22 — demo storefront integration`
- `Code/Nelabs-Start.command and build_stages.py — local startup/build helpers`
- `Documents — development plans, proposals, implementation-plan v2.2, incoming PDFs/DOCX and archive material`
- `Architecture — payment architecture source, diagrams, decks and build scripts`
- `Reports — platform verification reports, hyperswitch local-stack evidence and screenshots`
- `Assets — architecture/console screenshots`

## Sources consolidated

- `Desktop/Payment_Orchestration_Platform_2026-12`
- `Desktop/Hyperswitch_Local_Stack_2026-11`
- `Desktop/Nelabs-Start.command`
- `Downloads payment-plan documents and architecture screenshots`

## Not included (kept safely in the original location)

- `Code/platform/.env`, `.env.ci` and other runtime env files; `backups/` dumps and `.env.pre_startup_fix` copy; `.git`; node_modules; generated `lib`/`dist` build folders; `.run`, `.demo-state`, mail-outbox test state, logs and media recordings.
- The upstream `~/hyperswitch` checkout (third-party cargo source, 282 MB) was not copied; the platform treats it as an external runtime dependency.
- Duplicates and personal files; unchanged originals remain in place.

## GitHub upload notes

- This folder is a clean copy made on 2026-12-31; the original project files were not modified, moved, or deleted.
- Secrets, credentials, private keys, local databases, model weights, caches and large binary recordings are excluded.
- Existing nested `.git` directories were not copied. Initialise a fresh repository when you are ready to upload:

```bash
cd "this project folder"
git init
git add .
git commit -m "Initial public upload"
git remote add origin <your-repository-url>
git push -u origin main
```
