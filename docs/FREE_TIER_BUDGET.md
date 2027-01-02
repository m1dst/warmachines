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

### Organiser area (spec 020, ADR-0034)

Measured 2027-01-02 by `apps/worker/test/organiser-accounts.test.ts` (block "cost"), which fails above
20 queries or 7,000 rows for any page. The test club has 250 accounts, a year of finished months with
everyone in them, 20 uploads and 20 audit entries per member, and opens an account with 1,000 contacts.

| Page | Queries | D1 rows read |
|---|---|---|
| Dashboard | 10 | 1,706 |
| Accounts, one page of 25 | 5 | 1,600 |
| Accounts, search or label | 5 | up to 1,770 |
| One account | 9 | 4,860 |
| Organisers | 4 | 507 |

Ten of each in a day read about 105,000 rows, 2.1% of the free 5,000,000. Normal use, about ten page
views on a busy day, stays near 30,000 (0.6%). An account's cost grows by one row for each stored
contact. Deleting a member writes several rows for each contact, the same as from the command line.

The same work found that reading a month's rule changes went through every audit entry since the month
began, on every public page that shows the month. It now uses an index from migration 0008, so
it reads only the organisers' own entries for that month instead of about 5,000 rows in the test club.

## Still to do

Spec 008 (FR-829) also asks for verification dates and source links for every limit, a
25/50/100/250-player capacity estimate covering requests and D1 rows per day, and any optional
non-free costs. Those have not been written yet.
