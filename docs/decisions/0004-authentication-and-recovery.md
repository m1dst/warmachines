# ADR-0004: Callsign + access key, cookie sessions, organiser-approved recovery

- **Status:** Accepted; "there are no admin endpoints" is superseded by [ADR-0034](0034-organiser-area.md)
- **Date:** 2026-11-27
- **Features:** [004-player-identity-credentials-and-sessions](../../specs/004-player-identity-credentials-and-sessions/spec.md), [007](../../specs/007-organiser-operations-and-data-recovery/spec.md)

## Context
Members must register with only a callsign at first upload, without email, paid identity
services or third-party login. Accounts must be protected, and recovery must not reopen
callsigns. The Worker has 10 ms CPU per request.

## Decision
- The server generates a 130-bit access key (26 Crockford base32 characters, formatted
  `WM-XXXX-…`) and shows it once. The stored verifier is `sha256:` + SHA-256 over a
  domain-separation prefix and the normalised key.
- No slow KDF and no pepper. Offline guessing of a 130-bit uniformly random key is infeasible. A
  slow KDF (PBKDF2, scrypt) would exceed the CPU budget, and a pepper would make restoring backups
  into a new environment fragile.
- Sessions use a 256-bit random token in the `__Host-wm_session` cookie (`Secure; HttpOnly;
  SameSite=Lax`), stored as SHA-256. Sessions expire 30 days after creation. Players can log out
  or log out everywhere; sessions are revoked on key rotation, recovery and suspension.
- CSRF: state-changing requests need a JSON content type and an `Origin` equal to the Worker
  origin.
- Recovery: the organiser CLI issues a one-time recovery code valid for 72 h (stored hashed) and
  revokes the player's sessions; the member exchanges the code for a new key. The player row is
  never deleted, so a callsign is never reopened. Organiser authority = access to the club's
  Cloudflare account; there are no admin endpoints. (Superseded in part by
  [ADR-0034](0034-organiser-area.md): organisers can also work on the website.)
- Registration is open first-claim by default, with allowlist and closed modes and optional
  Turnstile. Players the organiser loaded, who have never had a credential, can be claimed the same
  way ([ADR-0032](0032-claim-loaded-players.md)).

## Alternatives
- **Email magic links**: needs an email provider (cost, deliverability, personal data).
- **Passkeys / WebAuthn**: excellent, but complex for a trial; can be added later.
- **QRZ / LoTW verification**: explicit non-goal; external dependency.
- **Admin web UI for recovery**: a privileged public surface with a bootstrap problem.

## Consequences
- A member who loses their key and cannot reach the organiser has no access (by design).
- Callsign squatting is possible in open mode; mitigated by allowlist/closed modes and organiser
  suspension.
