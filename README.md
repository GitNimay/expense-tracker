# Expense tracker

iPhone and Android app, with an account for each person (`docs/accounts.md`). Statements are read on the phone; the server stores only dates, amounts, debit/credit,
categories, banks and statement periods, and for signing in an email address and a scrambled form of the password.

- `src/app`, `src/ui` screens (design rules in `DESIGN.md`)
- `src/statement`, `modules/pdf-text` reading, redacting and categorising statements
- `src/contract.ts` everything that may leave the phone
- `worker` Cloudflare Worker and D1 database

## Commands

    npm test                                  all tests, on made-up statements
    npm run typecheck
    npm run worker:deploy:staging             migrate and publish a server (also :development, :production)
    npm run demo -- staging                   make a throwaway account with invented history

Database changes: add a file to `worker/migrations`; deploying applies it.

## Release both apps

GitHub > Actions > Release > Run workflow, with a version higher than the last. It checks everything, builds the iPhone and the
Android app from the same commit, opens the Android app in an emulator, and only then publishes one release `v1.2.0` with
`ExpenseTracker-1.2.0.ipa`, `ExpenseTracker-1.2.0.apk` and their checksums. `staging` makes a pre-release `v1.2.0-staging` that
talks to the staging server and installs next to the real app. If something fails nothing is published: run it again.

Every push builds too, only what it changed: staging apps from `main`, development apps from other branches. They are artifacts
of the run (Actions > CI), kept 7 days. Run workflow there builds both for any environment.

A new native library, `app.json` or `modules/*/ios` changes the compiled half of the iPhone app. A push then says that it made no
`.ipa`; Release, or Run workflow under CI, compiles it on a Mac once, which takes longer.

Actions > Tour takes pictures of every screen on both phones, light and dark.

## Install

**iPhone**, free: on a PC, install the `.ipa` with Sideloadly and a free Apple ID. Repeat within 7 days to keep it opening.
Install over the old copy: deleting the app also deletes merchant and account names.

**Android**: open the release on the phone, download the `.apk` and open it. Allow the browser to install apps the first time.
Later versions install over the old copy.

## The Android signing key

It is in `Documents\Expense Tracker signing key` on the owner's PC, and in the repository secrets `ANDROID_KEYSTORE_BASE64` and
`ANDROID_KEYSTORE_PASSWORD`, which cannot be read back. **Keep a copy of that folder somewhere else.** Without the key the app
can only be removed and installed again, never updated. `android.yml` refuses to build with another key.

## Server

Actions > Server > Run workflow applies database changes and publishes the Worker. For production also type `production`, from
`main`, and approve it. Needs a Cloudflare API token (dash.cloudflare.com/profile/api-tokens, template *Edit Cloudflare Workers*, plus
*D1: Edit*), once for each of GitHub > Settings > Environments > development, staging, production, as the secret `CLOUDFLARE_API_TOKEN`.
