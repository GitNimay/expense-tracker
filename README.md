# Expense tracker

Personal iPhone app. Statements are read on the phone; the server stores only dates, amounts, debit/credit,
categories, banks and statement periods.

- `src/app`, `src/ui` screens (design rules in `DESIGN.md`)
- `src/statement`, `modules/pdf-text` reading, redacting and categorising statements
- `src/contract.ts` everything that may leave the phone
- `worker` Cloudflare Worker and D1 database

## Commands

    npm test                                  all tests, on made-up statements
    npm run typecheck
    npm run worker:deploy                     publish the server
    npm run pair -- https://<worker address>  show the QR code that connects a phone (disconnects any earlier one)

Database changes: add a file to `worker/migrations`, then
`npx wrangler d1 migrations apply expense-tracker --remote -c worker/wrangler.jsonc`.

## Install on an iPhone for free

1. Push to `main`, then download the `ipa` artifact of GitHub > Actions > iOS app. It is there in about two minutes.
   After a change to a native library, `app.json` or `modules/`, press Run workflow there instead: that compiles on a Mac first.
2. Install it from Windows with Sideloadly and a free Apple ID. Repeat within 7 days to keep it opening.
   Install over the old copy: deleting the app also deletes merchant and account names.
3. Run `npm run pair` and scan the code with the iPhone Camera.
