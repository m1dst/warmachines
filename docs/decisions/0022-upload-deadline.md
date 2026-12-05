# ADR-0022: Upload deadline as a per-month rule

- **Status:** Accepted
- **Date:** 2026-12-05
- **Features:** [013](../../specs/013-upload-deadline/spec.md), [003](../../specs/003-adif-parsing-and-chronological-imports/spec.md)

## Context
The product owner wants months where a contact counts only if it is uploaded within 24 hours, so
the board reflects what is happening now and players upload as they go. It must stay optional.

## Decision
- New optional rule `uploadWithinHours` (whole hours, 1–720; absent: no deadline), rules version
  1.5.0. Organisers set it per month with `game prepare <YYYY-MM> --upload-within 24`.
- **Receipt time.** New column `qsos.received_at` (migration 0003): when the server first received
  the contact from the player. The import upsert never changes it, so re-uploads and corrections
  that resend a contact keep its original receipt. Existing rows are backfilled from `created_at`.
- **Late contacts are ignored entirely**: no shot and no allowance used, decided before the
  allowance cap (like contacts without a locator), so a late upload can never push on-time
  contacts out. A contact counts when `received_at − qso_at ≤ uploadWithinHours × 3600`. The
  board's "Too late to count" counter shows how many were ignored.
- **Organiser loads are exempt.** `game load` leaves `received_at` NULL (and clears it on contacts
  it loads that a member had uploaded late). NULL means the deadline does not apply.
- **Browser cap.** The client sends each month's earliest contacts up to the allowance. In a
  deadline month it also sends the earliest contacts made within the deadline, which are the only
  new ones that can count, so old contacts cannot crowd them out; the earliest overall are still
  sent so a correction keeps contacts that were received on time before. The preview warns about
  contacts in the file that are already past the deadline.
- Results stay replayable from stored data (Principle III): the receipt time is stored, not
  re-derived.

## Alternatives
- **Late contacts use allowance but fire nothing.** Harsher: a late upload of early contacts would
  push later on-time contacts out of the allowance. Rejected.
- **Deadline fixed at 24 hours.** Simpler, but organisers asked to tune it (e.g. 6 h or 72 h).
- **Organiser loads follow the deadline.** Fairer in principle, but the product owner chose to
  exempt them so organisers can help members who cannot upload themselves.

## Consequences
- A server outage during a deadline month can make contacts late through no fault of the player;
  organisers can load affected logs (exempt) to put that right.
- Receipt time uses the server clock; the browser's preview warning uses the player's clock and is
  only advisory.
