# ADR-0032: Registering claims a player the organiser loaded

- **Status:** Accepted
- **Date:** 2027-01-01
- **Features:** [004](../../specs/004-player-identity-credentials-and-sessions/spec.md) FR-403, FR-421, [007](../../specs/007-organiser-operations-and-data-recovery/spec.md)

## Context
`game load` creates players without an access key. Registration refused their callsigns as taken, so
each member needed a recovery code issued by hand and redeemed within 72 hours. War Machines stores
no contact details, so it cannot send keys out.

## Decision
- Registering a callsign whose player is active and has **never had a credential of any kind** gives
  that player their first access key and a session. The player row, contacts and scores are kept.
- Used, revoked and expired credentials count as having had one, so a lost or revoked key never
  reopens a callsign. Issuing a recovery code also closes the claim.
- The origin check, rate limit, registration mode and Turnstile apply as for any registration.
- The claim is one transaction that fails as a whole if the player stopped being claimable.
- It is audited as `player.claimed`, apart from `player.register`.

## Alternatives
- **Recovery codes only**: safer, but every loaded member waits for the organiser. Still available.
- **A setting to turn claiming on**: the registration modes already limit who may register.

## Consequences
- The first person to register a loaded callsign gets it, as for any unregistered callsign, but here
  they also get the contacts already loaded. The organiser takes it back with a recovery code.
