# ADR-0015: Recent on-air activity per square from PSKReporter

- **Status:** Accepted
- **Date:** 2026-11-27
- **Features:** [005](../../specs/005-game-board-and-member-experience/spec.md)

## Context
Players asked where they might find someone to work in a given board square. PSKReporter
(pskreporter.info) publishes reception reports from many digital-mode stations and offers a public
query interface. Its developer page (pskreporter.info/pskdev.html, read 2026-11-27) documents a
`modify=grid` option that, tested, returns reports where either station's locator is in the given
square; it asks automated users to query sparingly ("no more often than once every five minutes"),
to add an `appcontact` email so the maintainer can get in touch, and reserves the right to block
heavy users. It states no licence, attribution requirement or position on server-side apps that
serve many users ("The data can be displayed in any way that the end software developer desires").
The site's Content Security Policy only allows the browser to call our own origin.

## Decision
- The Worker serves `GET /api/v1/activity/<square>` for squares on the current board only, so it is
  never a general proxy. It queries PSKReporter for the last hour of reception reports involving
  the square (`callsign=<square>&modify=grid&flowStartSeconds=-3600&rronly=1&rptlimit=500`, plus
  `appcontact` when the club sets one) and returns how many distinct stations were heard
  **transmitting from** the square and the most recently heard few (callsign, band, mode, time).
- Upstream is queried only when a player opens a square, and each result is shared by every player
  through a D1 table (`activity_cache`, one row per square, overwritten) for 15 minutes. If
  PSKReporter is unreachable, a result up to an hour old is served and marked stale; otherwise the
  panel says activity is unavailable. Worst case is one query per square per 15 minutes; a club
  normally makes far fewer.
- Nothing about players is sent upstream. Only the square, and the optional club contact address,
  leave the installation.
- Settings: `activity.pskreporter` (default `true`) switches the feature off;
  `pskreporter.contact` (default unset) is the `appcontact` email. The product owner chose to switch
  it on straight away and to leave the contact unset for now.
- The panel credits PSKReporter, links to it, and states that being heard says nothing about the
  hidden fleet.
- The panel always links to PSKReporter's own live map filtered to the square
  (`pskmap.html?preset&callsign=<square>&what=grid&txrx=tx&timerange=900`; the map limits grid
  searches to 15 minutes). When activity can't be fetched (for example during a back-off), that link
  is the main content, so players can still look; their browser queries PSKReporter directly.

## Alternatives
- **Link to PSKReporter only.** No load on their service, but players asked for activity in the page.
- **Browser queries PSKReporter directly.** Would need a CSP exception and one query per player.
- **Periodic background refresh of all squares.** Constant upstream load whether or not anyone
  looks; the Free plan also allows only a few scheduled triggers per account.

## Consequences
- The feature depends on an external, volunteer-run service with no stated terms; if PSKReporter
  objects or rate-limits us, switch it off with `activity.pskreporter false` or set a contact.
- Displayed callsigns are public reception reports, not club data; the cache holds only the
  aggregated summary and is overwritten every refresh.
- Clubs should consider setting `pskreporter.contact` and telling the maintainer about the usage.
- **Observed 2026-11-27:** from the live Worker, PSKReporter answered `HTTP 429 Too Many Requests`
  to the first queries, while the same query from a home connection worked. Workers make outbound
  requests from Cloudflare's shared addresses, which PSKReporter appears to rate-limit as one
  client. The Worker therefore backs off for everyone after a 429 or 503 (at least 10 minutes, or
  `Retry-After` if longer, at most 6 hours, stored in the shared cache) instead of retrying on every
  page view. Working around the limit is not an option; the fix is an agreement with the maintainer
  (set `pskreporter.contact` and ask), or switching the feature off.
