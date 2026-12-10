# Free-tier budget

War Machines runs on Cloudflare's Workers Free plan (Constitution I). This page records the limits
it is designed for and measurements of the heavier steps. It was missing from the repository
until spec 014 and is still incomplete: see "Still to do" below.

## Limits

These are the values in [OPERATIONS.md section 6.4](OPERATIONS.md#64-reviewing-free-tier-quotas).
They have **not** been re-verified for this page; check them against Cloudflare's pricing and
limits pages before each release, and record the date and source here when you do.

| Resource | Free limit |
|---|---|
| Worker requests | 100,000 / day |
| Worker CPU | 10 ms / invocation |
| D1 rows read | 5 million / day |
| D1 rows written | 100,000 / day |
| D1 storage | 500 MB / database, 5 GB / account |
| Cron triggers | 5 / account (War Machines uses 1) |

## Measurements

### Month in numbers at finalisation (spec 014, ADR-0023)

The finalise step adds up each ranked player's stored shot record with `summariseMonth`; no
contact is replayed. `npm run bench:summary` times the CPU part (parsing every stored record,
building the summary and serialising it) on synthetic months with 250 counting contacts per
player. D1 reads and writes are I/O and do not count towards CPU time.

Measured 2026-12-07 on a development PC (Node 26, the same V8 engine as Workers), median of 25
runs:

| Players | Time |
|---|---|
| 25 | 0.34 ms |
| 50 | 0.62 ms |
| 100 | 1.07 ms |
| 250 | 2.68 ms |

The script fails above 4 ms at 250 players, leaving room within the 10 ms limit for the rest of
the finalising request. Workers hardware can be slower than a development PC; re-run before
releases that change the summary.

### Certificates (spec 016, ADR-0026)

**At finalisation.** The same finalise batch also builds every ranked player's certificate record
with `certificateRecord` and stores them all with one `UPDATE` statement, not one per player, so
the D1 query count does not grow with the number of players. `npm run bench:summary` now times
the summary and the certificate records together. Measured 2026-12-10 on a development PC:
250 players finalise in 3.18 ms, inside the same 4 ms budget. Runs vary by about half a
millisecond, so keep an eye on the margin if either step grows.

**Per view.** `GET /games/:id/certificates/:callsign` costs about the same as the final standings:
resolve the battle, one standings query, one `certificate_json` read and the stored summary, with
no replay. Responses for public leaderboards are cached (`public, max-age=3600`). The only
exception is a battle finalised before spec 016: the first view of each certificate replays that
one player's kept contacts once, as the public board route does, and stores the record.
`GET /me/certificates` is one query. Drawing the certificate, the PNG and the PDF all happen in
the browser, so downloads cost the Worker nothing.

## Still to do

Spec 008 (FR-829) also asks for verification dates and source links for every limit, a
25/50/100/250-player capacity estimate covering requests and D1 rows per day, and any optional
non-free costs. Those have not been written yet.
