# Accounts and environments

Binding for the server and the app, which is one React Native app for iPhone and Android. Change it here first, then in the code.

## Environments

| | Worker and D1 | Who uses it |
| --- | --- | --- |
| development | `expense-tracker-development` | work in progress, automatic tours; may be emptied at any time |
| staging | `expense-tracker-staging` | the release candidate, tried before production |
| production | `expense-tracker` | real history. Migrated and deployed only when the owner says so |

`environments.json` lists the address, app name and id suffix of each, and is the only list: the app's code
(`EXPO_PUBLIC_ENVIRONMENT`, default `production`) and CI read it. The address is built in. Nobody types a server address any more.
Apps of different environments install side by side (`com.personal.expensetracker`, `.staging`, `.dev`).

Secrets per environment: `PEPPER` (32 random bytes, set once; losing it locks every account). Production also has `TOKEN_HASH`.

## Password

Workers Free allows 10 ms of CPU per request; a hash worth having takes about ten times that. So the phone does the slow part and
the password itself never leaves it:

    email = trim, lower case. ASCII only, at most 254
    key   = base64url(PBKDF2-HMAC-SHA256(NFKC(password) as UTF-8, "expense-tracker|v1|" + email, 600 000 rounds, 32 bytes))

no padding, 43 characters. The server keeps `HMAC-SHA256(PEPPER, salt + "|key|" + key)` with a random salt per user, and compares in
constant time. The phone checks the length (10 to 128 characters) because the server cannot.

The tests check these, and so does each phone's native code:

    test.user@example.com | correct horse battery | 9jMHiACHwBBZ3ji0H9BYoeiNDs36IKC8q-Lvt-GcyNA
    a@b.co                | pässwörd ₹ 1234       | Ci2pDvchPXUc5X6ce8R35KrdatYKzmVsibBf13jC2eI

## Forgotten password

Nothing free sends email to everyone without a domain, so no email is ever sent and addresses are not verified: an address is only a
name to sign in with. Instead each account has one **recovery code**: 20 characters of Crockford base32, shown as
`XXXXX-XXXXX-XXXXX-XXXXX` after sign-up, once. It sets a new password, signs every phone out and is replaced by a new code. Input is
case-insensitive, ignores spaces and dashes, and reads O as 0 and I, L as 1. The server keeps only its HMAC (`salt + "|recovery|" + code`).

## API

JSON in and out, strict schemas (`src/schema.ts`), errors `{ "error": string }`. Existing routes keep their shapes (`src/contract.ts`).

| Route | Body | Answer |
| --- | --- | --- |
| `POST /auth/signup` | `{ email, key }` | 201 `{ token, email, recoveryCode }`; 409 address taken; 403 no room (MAX_USERS, 50) |
| `POST /auth/signin` | `{ email, key }` | 200 `{ token, email }`; 401 wrong, same words and same work for an unknown address |
| `POST /auth/reset` | `{ email, recoveryCode, key }` | 200 `{ token, email, recoveryCode }` (a new code); 401 |
| `POST /auth/signout` | none, signed in | 204, this phone's session only |
| `POST /auth/claim` | `{ accessKey }`, signed in | 204 history from before accounts is now this account's; 401 wrong key; 409 already claimed by another |
| `GET /auth/me` | none, signed in | 200 `{ email }`, or `{ email: null }` with the old access key |
| `DELETE /account` | `{ key }`, signed in | 204 the account, its sessions and everything in it; 401 wrong password |
| `GET /data`, `POST /imports`, `DELETE /imports/:id`, `PATCH /transactions`, `DELETE /data` | as before | as before, for this user only |

429 with `Retry-After` in seconds: more than 10 attempts a minute from one address (`AUTH_LIMIT`, nothing stored), or an account
after 10 wrong answers in a row (15 minutes, signed-in phones not affected).

## Sessions

`Authorization: Bearer <token>`: 32 random bytes, base64url. The database holds its SHA-256. 90 days from last use, renewed at most
once a day. An app that gets 401 on a data route forgets the token and shows sign-in, keeping what is on the phone; only signing in
as somebody else, or choosing to, clears that. Phone-only data belongs to one account and is never shown to another.

## Separation

Every table that holds history has `user_id`, and it is the first column of every primary key, foreign key and WHERE. Ids come from
phones, so an id guessed from another user simply names a row of one's own that does not exist: 404 or no change, never a hint.

## History from before accounts

- `0003_accounts.sql` copies the `_v2` rows into `_v3` tables under a placeholder user, and leaves `_v2` as a fallback.
- The old access key (`TOKEN_HASH`) keeps working as that user, so the iPhone app in use does not notice.
- The new iPhone app finds the old `connection` in the Keychain, asks for sign-up or sign-in, then sends the key to `/auth/claim`.
  The history moves to the account, and the old key from then on opens that account. Once `TOKEN_HASH` is deleted it opens nothing.
- Erasing data or the account of that user also erases the old tables' rows.

Stored about a person: email address, the two HMACs and their salt, time of sign-up. No names, phone numbers, IP addresses or devices.
