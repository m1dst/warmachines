# War Machines — Architecture

**Status:** Living document — must match the implementation. Last reviewed 2026-11-27.
**Inputs:** [`WAR_MACHINES_SPEC.md`](../WAR_MACHINES_SPEC.md), [constitution](../.specify/memory/constitution.md),
feature specs in [`specs/`](../specs/), decisions in [`docs/decisions/`](decisions/).

## 1. System overview

```mermaid
flowchart LR
  subgraph browser["Browser: React SPA"]
    parser["ADIF parser, in the page<br/>preview and batching"]
    board["SVG tactical and map board"]
  end
  subgraph cf["Cloudflare: the club's own account, Free plan"]
    assets["Static Assets<br/>SPA, _headers, CSP"]
    subgraph worker["One Worker"]
      api["API router<br/>/api/v1/*, runs first"]
      cron["Cron trigger<br/>daily lifecycle"]
      engine["game-engine<br/>pure TypeScript, shared"]
    end
    d1[("D1 (SQLite)<br/>sole persistence")]
  end
  organiser["Organiser workstation<br/>npm run setup, deploy, admin,<br/>backup, restore, doctor, simulate"]
  psk["PSKReporter<br/>on-air activity per square"]
  turnstile["Cloudflare Turnstile<br/>optional bot check"]
  analytics["Cloudflare Web Analytics<br/>optional visitor statistics"]

  browser -- "HTTPS: pages and assets" --> assets
  browser -- "HTTPS: /api/v1/* JSON" --> api
  browser -. "page views, if a token is set" .-> analytics
  api --> engine
  cron --> engine
  api --> d1
  cron --> d1
  api -. "on demand, shared 15-minute cache" .-> psk
  api -. "registration and recovery, if configured" .-> turnstile
  organiser -- "Wrangler: deploy, d1 execute; local engine for rebuilds" --> cf
```

* Static asset requests are served by Workers Static Assets **without invoking the Worker**
  (free, unlimited). Only `/api/*` runs the Worker (`run_worker_first: ["/api/*"]`); unknown
  paths fall back to `index.html` (`not_found_handling: "single-page-application"`).
* Organisers look after accounts at `/organiser` on the website (spec 020, ADR-0034). The first one is
  made from the command line by whoever controls the club's Cloudflare account, so there is no public
  way in. Games, fleets, settings and data stay on the command line (`npm run admin`).

## 2. Repository layout

| Path | Contents |
|---|---|
| `packages/shared` | Types, API contracts, error codes, validators; re-exports radio-kit's callsign/band/mode/time/locator rules |
| `packages/game-engine` | Pure engine: Maidenhead, region, mask, fleet placement, QSO selection, scoring, ranking, replay (PRNG from radio-kit) |
| `apps/worker` | Cloudflare Worker: router, auth, imports, lifecycle, D1 repositories, cron (plumbing from radio-kit) |
| `apps/web` | React + Vite SPA: views, SVG board, upload flow |
| `migrations/` | Forward-only numbered D1 SQL migrations |
| `config/` | Committed defaults: rules presets, regions, eligibility masks (+ review metadata) |
| `scripts/` | setup, dev, deploy, admin, backup, restore, doctor, simulate, mask/geo generation |
| `tests/` | integration (Workers runtime + D1), e2e (Playwright), fixtures (synthetic ADIF/CSV) |
| `data/private/` | **gitignored** — authorised real logs for local analysis only |

Workspace packages export TypeScript source (`"main": "src/index.ts"`); Vite, Wrangler (esbuild),
Vitest and `tsx` compile it directly — no package build step.

**Shared foundations from radio-kit** (spec 011-adopt-radio-kit; ADR-0020). War Machines depends
on `@sdarc/radio-kit` (a sibling folder until the kit is released) instead of carrying its own
copies:

| Kit part | Used for |
|---|---|
| `adif`, `ham` | ADIF parsing; callsign, band, mode, time and locator rules; QSO normalisation and fingerprints |
| `random` | the seeded PRNG behind fleet placement |
| `http`, `auth`, `imports` | the Worker's router, errors and headers; access keys, sessions, recovery and rate limits under War Machines' identity (`apps/worker/src/identity.ts`); the upload batch protocol |
| `web` | the API client, remembered key, key dialog and upload sender (unstyled; War Machines styles them) |
| `ops` | D1 access for the tools, backup and restore (`WMBAK2`), the Wrangler runner and Cloudflare helpers, config rendering, versions, smoke waiting, and the migration, portability and rollback-note checks |

The game engine, board, scoring, game lifecycle, smoke checks and organiser confirmations stay War
Machines'.

## 3. Game model (engine)

### 3.1 Region and Maidenhead mapping

```ts
interface RegionDefinition { id: string; name: string; west: number; north: number; cols: number; rows: number }
// Each cell = one 4-character Maidenhead square: 2° longitude × 1° latitude.
```

Default `central-europe-v1`: west 2°E, north 53°N, 10 × 10 ⇒ 2°E–22°E, 43°N–53°N.
Validation: integer `west`/`north`; `(west + 180) % 2 === 0`; `1 ≤ cols,rows ≤ 26`;
`west + 2·cols ≤ 180`; `north − rows ≥ −90`; `north ≤ 90`.

Locator → cell: validate the full 4/6/8-character locator (`[A-R]{2}[0-9]{2}([A-X]{2}([0-9]{2})?)?`,
case-insensitive), take the first four characters, compute the lower-left corner
`lon = 20·F1 − 180 + 2·D1`, `lat = 10·F2 − 90 + D2`, then `col = (lon − west)/2`,
`row = north − lat − 1`; the locator is on-board iff `0 ≤ col < cols` and `0 ≤ row < rows`.
Cells are labelled column letter A… (west→east) + row number 1… (north→south), e.g. `JO20 → B3`.

### 3.2 Eligibility mask

`EligibilityMask { id, regionId, version, cells: string /* rows×cols of '1'|'0', row-major from NW */, method, generatedAt, notes: Record<cellLabel, string> }`.
Generated by `npm run mask:generate` from Natural Earth land polygons (public domain): a cell is
eligible when its sampled land fraction ≥ 0.5; historical FT8 activity (distinct stations that
worked the square) is reported as review evidence but never makes a sea-majority cell eligible
on its own. Manual overrides (with reasons) live in `config/masks/<id>.overrides.json`.
Fleet generation fails with `FLEET_PLACEMENT_IMPOSSIBLE` if no legal layout exists.

### 3.3 Rules snapshot (immutable per game)

```jsonc
{
  "rulesVersion": "1.0.0", "engineVersion": "1.0.0",
  "qsoAllowance": 250,                       // earliest N eligible FT8 QSOs (UTC order)
  "fleet": [ {"type":"tank","name":"Tank","length":2}, {"type":"artillery","name":"Artillery Battery","length":2},
             {"type":"fighter","name":"Fighter Squadron","length":3}, {"type":"missile","name":"Missile Launcher","length":3},
             {"type":"command","name":"Command Vehicle","length":4} ],
  "scoring": { "hitPoints": 1, "destroyBonus": 5 },
  "placement": { "noTouch": false },
  "submissionGraceDays": 3,                  // imports for a month accepted until month end + grace
  "revealFleetOnCompletion": true,
  "region": { ... }, "mask": { ... }
}
```
Rules are validated by `validateRules()`; a rules hash (SHA-256 of canonical JSON) is stored.

Optional fields added later (absent means the original behaviour, so older snapshots replay unchanged):

| Field | Since | Meaning |
|---|---|---|
| `modes` | 1.1.0 | `"all"` or a list of modes that count (absent: FT8 only, ADR-0014); with mode groups, the groups' members as they were when the rules were written (up to 200, ADR-0029) |
| `modeChoice` | 1.7.0 | the organiser's choice when the month counts a mode group, e.g. `["phone", "FT8"]`; wording only, `modes` decides (ADR-0029) |
| `locatorRequired` | 1.1.0 | contacts without a valid locator are ignored instead of using allowance |
| `hitMode` | 1.2.0 / 1.4.0 | `individual` (default), `shared` (first come, first served, ADR-0016) or `team` (ADR-0021) |
| `bands` | 1.3.0 | `"all"` (default) or a list of bands that count |
| `armour` | 1.4.0 | hits each machine square needs, 1–5 (default 1, ADR-0021) |
| `hideFleet` | 1.4.0 | the fleet's make-up stays secret until the month is finalised (ADR-0021) |
| `uploadWithinHours` | 1.5.0 | contacts count only if uploaded within this many hours of the QSO (ADR-0022) |
| `fog` | 1.6.0 | `"fog"`: the mask and map are hidden until the month is finalised; `"thick"`: the results too (ADR-0027) |

### 3.4 QSO eligibility (consumes allowance)

A normalised QSO is an **eligible FT8 contact** for game *G* when: `qso_at ∈ [G.start, G.end)`
(UTC); normalised mode is FT8 (`MODE=FT8`, or legacy `MODE=MFSK` + `SUBMODE=FT8`; FT4 and
everything else rejected); worked callsign valid; band valid (ADIF `BAND`, else derived from
`FREQ`); station identity matches the player (below). Locator validity is **not** required.

**Station identity:** station = `STATION_CALLSIGN`, else `OPERATOR`, else *assumed* (trust-based
fallback, flagged `station_source='assumed'`). Matching compares *base callsigns* (prefix/suffix
designators such as `EA8/`, `/P`, `/M`, `/QRP` removed) against the player's callsign and
approved aliases. If `STATION_CALLSIGN` names another station (a club or contest call) but
`OPERATOR` matches, the QSO is credited to the player as operator (`station_source='operator'`,
ADR-0018).

### 3.5 Ordering, allowance, shots, scoring

* Sort eligible QSOs by `(qso_at, worked_callsign, band, fingerprint)` — stable total order.
* Consume the first `qsoAllowance`. For each consumed QSO in order: no/invalid locator ⇒
  `missing_locator`; off-board ⇒ `out_of_board`; cell already shot ⇒ `duplicate_square`;
  otherwise a **shot**: miss, or hit (+`hitPoints`). When a hit completes a machine ⇒ destroyed
  (+`destroyBonus`, once).
* Ineligible (mask-blocked) on-board cells can still be shot (always misses) — the mask only
  constrains placement. *(Clarification C-3.)*
* **Armour** (`armour` > 1, ADR-0021): a machine square is knocked out after `armour` hits, and a
  machine is destroyed when all its squares are. In individual months a later contact in a damaged
  square is another hit if it is with a station not yet used on that square; otherwise it stays a
  `duplicate_square`. Every hit scores `hitPoints`.
* **Shared and team months** are computed for the whole month (`computeSharedHits`): each player's
  earliest consumed contact with a machine square is a candidate hit; each square takes the earliest
  candidates by `(qso_at, fingerprint, player id)`, one in shared months and up to `armour` (from
  different players) in team months. Other contacts with a full square are `taken`. Shared: the
  destroy bonus goes to the hit that completed the machine. Team: every player with a hit on a
  destroyed machine gets the bonus, counted on their own last hit on it.
* **Upload deadline** (`uploadWithinHours`, ADR-0022): before the allowance cap, contacts whose
  `received_at` (first receipt by the server, kept on re-upload) is more than the deadline after
  `qso_at` are ignored and counted as `lateUploads`. `received_at` NULL (organiser `game load`)
  is exempt.
* **Hidden fleet** (`hideFleet`): until finalisation, public rules carry an empty `fleet`,
  `rulesHash` is sent as null (it could be used to test guesses of the fleet), and boards list only
  destroyed machines. The fleet commitment still binds the fleet.
* **Fogged views** (`fog`, ADR-0027): nothing in the engine's results changes. While a month is
  fogged (`fogMode` in `services/games.ts`: `rules.fog` until `finalised_at` is set) the Worker
  fogs its output only, with the pure functions in `game-engine/src/fog.ts`, applied in
  `services/fog.ts`. Public rules carry `mask: null`, `rulesHash` is null and every cell has
  `blocked: false` (`/games/current`, `/games/:id`, `/games/:id/rules`, `/me/games/:id`); the web
  does not load the map. Thick fog also turns the player's shot squares into `fired`, sends the
  six hit-dependent counters as null (`/me/games/:id`, `/me/games/:id/rebuild`), reduces the
  leaderboard to callsign, shots fired (`on_board_contacts`) and contacts used with `fogged: true`,
  and leaves the month out of `/me/export`. Standings, certificates and finalisation use the true
  numbers.
* **Effective fog** (fog handicaps, spec 018, ADR-0028): a player's `players.fog_handicap` (`fog` or
  `thick`) fogs that player's own views as if the month were in that fog. `effectiveFog(g, rules,
  handicap)` in `services/fog.ts` is the stronger of the month's fog and the handicap until
  `finalised_at` is set, and is used by `/me/games/:id` (its `game` detail is built with that fog
  through `toDetail(..., fogOverride)`), the rebuild, `/me/export` and `/auth/me`
  (`principal.fogHandicap` and `fogHandicapSince`, which also drive the dismissible handicap
  banner under the header). In a live month `leaderboardEntries` leaves thick-handicapped players
  out of the ranking and gives them `rank: null`; `fogLeaderboard` sends their rows with every
  result withheld (`withheldEntry`), after the ranked rows. Public game routes are unchanged (the
  plain fog handicap is honour-based). Finalisation copies each player's handicap into
  `game_results.fog_handicap`, which finalised months report from then on.
* Results: score, hits, machinesDestroyed, uniqueShots, consumed, eligibleTotal, remaining,
  counters, `qsosToFinalScore` (1-based index of the last score-changing consumed QSO),
  `lastScoringAt`, achievements (`first_destroyed`, `three_destroyed`, `fleet_destroyed`).
* Ranking: score ↓, machinesDestroyed ↓, hits ↓, qsosToFinalScore ↑, lastScoringAt ↑;
  players with identical keys share a rank (competition ranking 1,1,3). Zero-score players
  compare equal on the last two keys.

### 3.6 Fleet placement

Deterministic PRNG (xoshiro128** seeded via cyrb128 hash of `seed|rulesHash|maskId`). Machines
placed longest-first; legal placements enumerated in canonical order and chosen by PRNG; full
backtracking guarantees a layout is found iff one exists. Same inputs ⇒ same layout on every
platform. Seeds: 128-bit from `crypto.getRandomValues`, never exposed before reveal. A public
`fleetCommitment = SHA-256(seed + canonical layout)` is published at game creation so players
can verify after the reveal that the layout was not changed.

## 4. Game lifecycle

Games are keyed by UTC month: `id = "YYYY-MM"`, `starts_at = first day 00:00Z`,
`ends_at = next month 00:00Z`, `submission_closes_at = ends_at + graceDays`. A game replaced
part-way through the month (spec 015, ADR-0025) ends at the replacement moment; its replacement is
`YYYY-MM` plus a letter `b`..`i` (`games.replaces_game_id` links them) and runs from that moment to
the month end. Everything goes by the stored window, never by the id: the current game is the
unfinalised game whose `[starts_at, ends_at)` holds now (else the month's first game, created on
demand), and each uploaded contact goes to the open game whose window holds its time.
Effective state: `scheduled` (now < start) → `active` → `closed` (after end, still accepting that
month's imports during grace) → `completed` (finalised; immutable).

* **Creation** is idempotent and race-safe: `INSERT OR IGNORE` the game row (deterministic id),
  then insert machines `WHERE games.fleet_seed = :mySeed` in the same D1 batch (transaction), so
  only the winning creator's fleet is stored. Triggered by the daily cron, on first access
  (`/games/current`, imports), or by `npm run admin -- game prepare`.
* **Regeneration** (admin) only while `now < starts_at` and no QSOs reference the game.
* **Replacement** (admin `game replace`): one guarded D1 batch shortens the running game's window
  to now, recomputes and finalises it, and creates the replacement with a new fleet; it changes
  nothing if contacts for the old game arrived while it was being prepared.
* **Finalisation** (cron or lazily on access after `submission_closes_at`): compute final ranks
  from the `game_results` projection, set `final_rank`, `finalised_at`, reveal fleet if the rules
  say so. Cheap (no replay) because results are recomputed at every import.
* **Certificates** (spec 016, [ADR-0026](decisions/0026-battle-certificates.md)): the finalise
  batch (Worker `summaryStatements` and admin `game finalise`) runs one `UPDATE` that stores each
  ranked player's certificate record in `game_results.certificate_json`, built by the pure engine
  function `certificateRecord(shots, fleet)`, before the statement that clears `shots_json`. The
  record holds hit and missed squares, destroyed machines with times and the best shot; never a
  worked station. Battles finalised earlier build it once on first view from the kept contacts
  (or have no details if retention removed them). `GET /games/:id/certificates/:callsign` reads
  the standings row, the record and the month summary with no replay; for an unrevealed fleet it
  sends no board and no square. The certificate number is
  `WM-<battle id>-<8 Crockford base32 chars of SHA-256(installationId:gameId:playerId)>`,
  lengthened to 12 on a clash. Everything visual happens in the browser (§9).
* **Rebuild**: `POST /me/games/:id/rebuild` (one player, in Worker) and
  `npm run admin -- game rebuild <id>` (all players, computed locally with the same engine).

## 5. Data model (D1)

See `migrations/0001_initial.sql` (authoritative) and
[`specs/004-player-identity-credentials-and-sessions/data-model.md`](../specs/004-player-identity-credentials-and-sessions/data-model.md).

| Table | Purpose / key constraints |
|---|---|
| `players` | `callsign` UNIQUE (base callsign, uppercase); `status` active/suspended/deleted; `fog_handicap` fog/thick/NULL and `fog_handicap_set_at` (spec 018, migration 0007) |
| `player_aliases` | `callsign` UNIQUE; approved/revoked; organiser-managed |
| `credentials` | `kind` access_key/recovery_code; `verifier`; `revoked_at`, `used_at`, `expires_at`; partial unique index: one live access key per player |
| `sessions` | `token_hash` UNIQUE; `expires_at`, `revoked_at`, `last_seen_at` |
| `organisers` | who holds the organiser role: `player_id`, `granted_at`, `granted_by` (spec 020, migration 0008) |
| `registration_allowlist` | callsigns permitted when registration mode = allowlist |
| `games` | id `YYYY-MM`; times; `rules_json`, `rules_hash`, `engine_version`, `fleet_seed` (secret), `fleet_commitment`, `finalised_at`, `fleet_revealed` |
| `machines` | `game_id`, `ordinal`, type, name, length, `cells_json` (secret until reveal) |
| `qsos` | `UNIQUE(player_id, fingerprint)`; `game_id`; station/worked callsign; `qso_at`; band; mode; locator; `station_source`; `first_import_id`, `last_import_id`; `received_at` (first receipt, NULL for organiser loads; ADR-0022) |
| `imports` / `import_batches` | idempotent batch protocol; `UNIQUE(player_id, client_token)`; PK `(import_id, batch_index)` |
| `game_results` | rebuildable projection per (game, player) incl. `final_rank`; `certificate_json` frozen at finalisation (spec 016, migration 0006); `fog_handicap` snapshot at finalisation (spec 018, migration 0007) |
| `settings` | typed JSON club settings (club name, registration mode, leaderboard visibility, default rules, region, mask, retention) |
| `rate_limits` | fixed-window counters keyed by hashed bucket |
| `audit_log` | organiser and security-relevant events (no secrets) |

**Fingerprint:** `STATIONBASE|WORKED|YYYYMMDDTHHMMSS|BAND|MODE`. Exact same-second duplicates of
the same worked station on the same band collapse to one contact (conservative). Bulk inserts
use one statement with a single JSON parameter (`INSERT … SELECT … FROM json_each(?)`) to respect
the 100-bound-parameter limit; each import batch is one `db.batch()` transaction.

## 6. Identity and security

* **Registration (first claim):** callsign + optional Turnstile → server generates access key
  `WM-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XX` (26 Crockford base32 chars = 130 bits) → returned **once**;
  verifier = `sha256:` + SHA-256(`war-machines/access-key/v1\0` + normalised key) (ADR-0004:
  high-entropy keys do not need a slow KDF, which would also break the 10 ms CPU budget).
  Atomic claim via `players.callsign` UNIQUE inside a batch. Registration modes:
  `open` | `allowlist` | `closed`. Registering a callsign the organiser loaded (`game load`) that
  has never had a credential attaches the key to that player (`apps/worker/src/auth/claim.ts`, ADR-0032).
* **Sessions:** 256-bit random token in cookie `__Host-wm_session` (`Secure; HttpOnly;
  SameSite=Lax; Path=/`), stored as SHA-256 hash; 30-day absolute expiry; `last_seen_at`
  updated at most hourly; logout, logout-all, revocation on key rotation/recovery/suspension.
* **CSRF:** state-changing requests require `Content-Type: application/json` **and** an `Origin`
  equal to the Worker origin (or an explicitly configured dev origin). Combined with
  `SameSite=Lax` cookies.
* **Recovery:** organiser issues a code on the website or with `npm run admin -- recovery issue <CALL>` → one-time 130-bit
  recovery code (72 h, hashed in D1), all sessions revoked; member redeems at `/recover` →
  new access key shown once, old key revoked. QSOs and scores untouched. Deleting a credential
  never deletes the player row, so the callsign is never reopened.
* **Organiser area** (spec 020, ADR-0034): `routes/organiser.ts` holds only the guard, input checks and
  answers. To anyone but an active organiser, everything below `/api/v1/organiser` answers as an unknown
  address. The rules are in `accounts/` and shared with `scripts/admin.ts`: `actions.ts` (changes, each
  one batch with its audit entry first), `organisers.ts` (the role), `queries.ts` and `history.ts` (what
  organisers may read). Adding an organiser, recovery codes and deletion need the organiser's own key.
  These handlers never read the fleet, a seed, shots or contacts, nor results of unfinished months.
* **Rate limits:** D1 fixed windows on hashed IP (salt secret `IP_HASH_SALT`) and callsign:
  login failures, registration, recovery, import batches, rebuilds (10 an hour per player).
* **Headers:** CSP `default-src 'self'` (no inline script), `frame-ancestors 'none'`,
  HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` — from `_headers` for
  assets and from the Worker for API responses.
* **Logging:** structured JSON (`requestId`, route, status, duration, error code); never keys,
  cookies, tokens, verifiers, or raw ADIF.

## 7. Imports

1. Browser parses the ADIF (radio-kit's `adif`), normalises records with radio-kit's `ham` rules,
   and keeps only FT8 QSOs whose UTC month is an *open* game (current month, or previous month
   within grace). It previews counts: records, FT8 this month, locator coverage, potential
   shots, errors.
2. To bound payloads, the client sends at most `qsoAllowance` earliest eligible QSOs per month
   per upload (the union of per-upload earliest-N sets always contains the global earliest N).
3. Batches of ≤ 500 compact records (`POST /api/v1/imports`, ≤ 256 KB) with a client
   `importToken` (UUID), `batchIndex`, `batchCount`, and `mode` (always `merge`).
   The server re-validates every record, inserts idempotently, records the batch, recomputes the
   player's results for affected games, and returns counters. Retries are safe.
4. Uploads only add (ADR-0024): `replace` uploads are refused, and a re-sent contact never
   changes a valid stored locator (a missing or invalid one may be filled). A shot, once its
   result is seen, stays. Organisers correct logs with `admin qso remove`.

## 8. API (`/api/v1`)

Contracts live in `packages/shared/src/api.ts` and
[`specs/006-leaderboards-history-and-game-lifecycle/contracts/`](../specs/006-leaderboards-history-and-game-lifecycle/contracts/).
Errors: `{ "error": { "code": "UPPER_SNAKE", "message": "...", "details"?: {} }, "requestId": "…" }`.

| Method | Route | Auth |
|---|---|---|
| GET | `/config`, `/health`, `/version` | public |
| GET | `/games/current`, `/games/history`, `/games/:id`, `/games/:id/rules` | public |
| GET | `/games/:id/leaderboard` | public or member (setting) |
| GET | `/games/:id/fleet` | public, completed + revealed games only |
| GET | `/games/:id/players/:callsign` | a ranked player's board (squares hit and missed, no contact details); completed + revealed games only, same visibility as the leaderboard |
| GET | `/games/:id/certificates/:callsign` | a ranked player's certificate; finalised games only, same visibility as the leaderboard |
| POST | `/auth/register`, `/auth/login`, `/auth/recover` | public, rate-limited |
| POST | `/auth/logout` (`{all?: boolean}`) | session |
| POST | `/auth/rotate-key` (`{currentAccessKey}`) | session and the current key, rate-limited |
| GET | `/auth/me` | optional session |
| POST/GET | `/imports`, `/imports/:id`, `/me/imports` | session |
| GET | `/me/games/:id`, `/me/qsos`, `/me/certificates` | session |
| POST | `/me/games/:id/rebuild` | session, rate-limited |
| GET/POST | `/me/export`, `/me/deletion-request` | session |

## 9. Frontend

React 19 + Vite SPA with a tiny history router (no router dependency). Views: Welcome, Join
(register + first upload), Sign in, Recover, Upload, My Board, Leaderboard, History (+ revealed
board), Profile, Help/Rules. The board is an SVG component with two layers: tactical grid and an
equirectangular geographic layer rendered from bundled Natural Earth coastline/country data
(ADR-0010) — in plate carrée the 2°×1° Maidenhead grid is exactly rectangular. Cell states have
distinct shapes + text labels + colour. Config values on Help pages come from the active game's
rules snapshot.

The certificate page (`/certificates/:gameId/:callsign`, spec 016) is a lazy chunk. One layout
function (`lib/certificate/layout.ts`, using font metrics generated by `npm run fonts:metrics`
from the bundled Saira Semi Condensed fonts) feeds an inline SVG for the screen
(`render-svg.tsx`). For downloads the same SVG is drawn to a canvas: PNG at 3508 x 2480 with a
300 dpi `pHYs` chunk (`export.ts`), and a hand-written PDF 1.4 writer (`pdf.ts`) that places a
JPEG of the page under an invisible Helvetica text layer, so the text can be selected and
searched. The QR code comes from a hand-written encoder (`qr.ts`; byte mode, level M, versions
1 to 10), so there is no new runtime dependency (ADR-0009). The fleet check is shared with the
history page (`lib/fleet-check.ts`). A print stylesheet gives A4 landscape.

## 10. Deployment

* `wrangler.jsonc.example` (committed template) → `wrangler.jsonc` (generated, gitignored) by
  `scripts/lib/wrangler-config.ts`, filling worker name, D1 id (looked up by name), vars.
* `.wm/installation.json` — non-secret manifest (installation id, account id, worker URL, DB
  name/id, club name, created/updated times). `.wm/` is gitignored.
* `npm run setup` (interactive only for login and club choices; `--yes` + flags for automation),
  `npm run deploy` (non-interactive; used by CI), `npm run doctor`, `backup`, `restore`, `admin`.
* GitHub Actions: `ci.yml` (PR + main: lint, typecheck, unit, Workers integration, build,
  migration validation, e2e, secret scan) and `deploy.yml` (main, only when the
  `CLOUDFLARE_API_TOKEN` secret and `WM_INSTALLATION_ID` variable exist).

## 11. Free-tier budget

See [`FREE_TIER_BUDGET.md`](FREE_TIER_BUDGET.md) for verified limits and the 25/50/100/250-player
capacity estimate.
