# ADR-0030: Optional Cloudflare Web Analytics, and a privacy page built from settings

- **Status:** Accepted
- **Date:** 2026-12-28
- **Features:** [005](../../specs/005-game-board-and-member-experience/spec.md) FR-538, [004](../../specs/004-player-identity-credentials-and-sessions/spec.md) FR-434

## Context
Organisers want to know whether the site is used and how fast it loads. The privacy notice was one
paragraph on the rules page and did not state how long contacts are kept, which FR-434 requires.
Constitution I allows no further Cloudflare product as a requirement, II no club-specific value in
the repository, and VI the minimum of personal data.

## Decision
- **Off by default, on by token.** The setting `analytics.cloudflareToken` holds the club's site
  token. `GET /config` passes it on (it is public by design) and the page then loads Cloudflare's
  beacon once. Without a token nothing is loaded. `null` switches it off.
- **Content Security Policy** allows exactly the beacon script
  (`https://static.cloudflareinsights.com/beacon.min.js`) and its report address
  (`https://cloudflareinsights.com/cdn-cgi/rum`).
- **Privacy page.** `/privacy` replaces the paragraph on the rules page. It reads the club's name,
  website, leaderboard visibility and retention from `/config`, and names analytics, Turnstile and
  PSKReporter only when they are in use, so the notice follows the settings.

## Alternatives
- **Cloudflare's automatic injection.** No code, but the page cannot tell whether it is on, so the
  notice could be wrong, and it is switched outside the audited settings.
- **A build-time or CI variable.** Needs a deploy to change, and is outside the settings audit log.
- **Counting visits in the Worker.** Page loads do not reach the Worker, and it would use D1 writes.

## Consequences
- The beacon (checked in version 2026.10.1) uses no cookies or browser storage. It sends page
  addresses, and board and certificate addresses contain a callsign; the page says so.
- Visitors with content blockers are not counted.
- Cloudflare can change its script at any time; re-check the notice if it does.

Rollback: set the token to `null`; reverting the change loses no data.
