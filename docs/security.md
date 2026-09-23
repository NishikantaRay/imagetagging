# Security model

## Credentials at a glance

| Secret | Stored as | Where | Recoverable by operator? |
|---|---|---|---|
| User password | scrypt (N default, 64-byte output) with a 16-byte random salt per user | `users.json` | No |
| Session | HS256 JWT `{ sub, email }`, signed with `MASTER_KEY`, 7-day expiry | `ce_session` cookie: httpOnly, `sameSite=lax`, `Secure` in production | — |
| SDK key `hng_live_…` | SHA-256 hex hash, plus an 8-char display hint | `api-keys.json` | No. Shown once at creation |
| Provider key (BYOK) | AES-256-GCM (12-byte random IV + auth tag), plus a 4-char hint | `keys.json` | **Yes**, with `MASTER_KEY` |

## Design choices

- **Constant-time comparisons.** Password checks and SDK key lookups use
  `timingSafeEqual`. Login always runs the KDF, even when the email doesn't
  exist, so response time does not reveal which accounts exist. The error
  message is also the same for both cases.
- **Strict per-user scoping.** List, delete and use operations on BYOK and SDK
  keys filter by owner. A key id from another account returns `404`.
- **Keys never leave the server.** No endpoint returns a stored provider key
  or an SDK secret after creation, only hints.
- **Privilege separation.** An SDK key can tag and read the schema, but
  cannot list, create or revoke SDK keys (`403`). A leaked key therefore
  cannot mint more keys. It *can* still manage BYOK keys and edit the schema
  (both are `user`-level), so revoke leaked keys promptly.
- **Fail closed on decrypt.** If `keys.json` was tampered with or
  `MASTER_KEY` changed, `useKey()` returns nothing instead of guessing.
- **File permissions.** All stores are written `0600`.
- **Prefix check on BYOK.** The API rejects a pasted key whose prefix doesn't
  match the provider. This catches pasting the wrong key into the wrong field.

## Trust boundary

`MASTER_KEY` lives in the API process. Anyone with shell or env access to the
server can decrypt every user's provider keys. Encryption protects a leaked
`keys.json` (a backup, a disk image, a volume snapshot). **It does not protect
users from the operator.** Tell users this before they store keys, or use
`x-provider-key` per request so nothing is stored.

## Known gaps

These are acceptable for a local prototype and must be fixed before exposing
the API publicly:

1. **Without `MASTER_KEY`, env keys are open.** With `MASTER_KEY` set,
   anonymous callers can't spend the operator's env keys: they need to sign
   in, use `mock`, or bring `x-provider-key`. Without it, anyone who can reach
   the port can run paid inference. Don't expose a server with no
   `MASTER_KEY` and env keys set.
2. **Anonymous jobs share one owner.** Jobs are scoped to their creator, but
   all anonymous callers count as the same owner, so an anonymous job id works
   for any anonymous caller. The id (12 hex characters from a UUID) is hard to
   guess but is still a bearer secret.
3. **No rate limiting.** This applies to login (brute force), registration
   and tagging. The spec calls for per-key quotas (§4).
4. **No CSRF token.** The API relies on `sameSite=lax`. A cross-site page
   *can* send multipart posts to `/v1/tag` and `/v1/jobs` without a preflight,
   but the browser doesn't attach a lax cookie to them, so they run
   anonymously and never as the victim. Keep the cookie `lax` or
   stricter. Loosening it to `none` would need a CSRF token.
5. **`CORS_ORIGIN` unset reflects any origin, with credentials.** Always set
   it outside local development.
6. **Logout does not revoke the JWT.** A stolen cookie stays valid until it expires.
7. **No password reset or email verification.**
8. **Uploaded images are sent to third-party vendors** under the operator's or
   user's account. The spec's retention and privacy controls (§4) are not
   implemented. Anonymous and `save=false` images stay in memory only.
   **Signed-in runs write images to `IMAGES_DIR` in plain form** (not
   encrypted), where they stay until the user deletes the set. There is no
   automatic retention limit yet.
