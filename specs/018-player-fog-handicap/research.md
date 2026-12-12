# Research: Fog handicap for individual players

Decisions for [plan.md](plan.md). Each one gives the decision, why, and what else was considered. Spec 017's research ([017 research.md](../017-fog-of-war/research.md)) is the base: this feature reuses its fogged views and only changes who they apply to.

## R1. Where a handicapped player's information leaves the server

A sweep of the routes 017 filters (017 research R1), now asked per viewer (2026-12-12):

| Channel | Cached for everyone? | Handicapped player (self) | Another player | Visitor |
|---|---|---|---|---|
| `GET /auth/me` → `principal` | No (private) | New `fogHandicap`, so the welcome page can draw fog (R3) | Their own | - |
| `GET /me/games/:id` (board, counters, rank, embedded `game`) | No (private) | Effective fog applied (R3) | Their own view; their `rank` leaves thick-handicapped players out (R5) | - |
| `POST /me/games/:id/rebuild` → `score` | No | `null` under effective thick fog | As today | - |
| `GET /me/export` → `results[]` | No | Rows of open months under effective thick fog left out | As today | - |
| `GET /games/:id/leaderboard` | Yes (`leaderboardCache`, 60 s) | Thick handicap rows withheld for everyone (R4) | Same response | Same response |
| `GET /games/current`, `/games/:id`, `/games/:id/rules` (mask, rules hash) | Yes (`PUBLIC_CACHE`) | Unchanged (R3) | Unchanged | Unchanged |
| Team and shared-hit boards: `claimedBy`, `hitBy` naming the handicapped player | No (inside each player's `/me`) | Hidden by thick fog | Shown as today (FR-1808) | - |
| `/games/:id/players/:callsign`, `/summary`, `/certificates/:callsign`, `/fleet`, `/me/certificates` | - | Only after finalisation | Same | Same |
| `/activity/:square`, import responses | - | Unchanged (no results, no mask) | Same | Same |

**Decision**: the handicap acts in three places: the player's own `/me` routes (their view), `/auth/me` (so pages built from public data can draw fog for them, R3) and the leaderboard (everyone's view of a thick-handicapped row). Everything else is unchanged.

**Rationale**: the only per-player results anyone else ever sees during a month are leaderboard rows (and, in team and shared-hit months, board hits, which FR-1808 keeps). So withholding the leaderboard row is enough to make a thick handicap real outside those months (SC-1801).

## R2. Where the handicap is stored

**Decision**: migration `0007_fog_handicap.sql`:

- `players.fog_handicap TEXT CHECK (fog_handicap IN ('fog', 'thick'))`, `NULL` meaning none, and `players.fog_handicap_set_at INTEGER`. The current handicap, set by an organiser, lasting until removed (FR-1810).
- `game_results.fog_handicap TEXT`, written once, by the statement that finalises a month (R8). The handicap the player had when the month was finalised: it drives the final-standings badge, the certificate note and the clearing reveal after the player's current handicap has changed.

Rollback: forward-only like every migration. To undo, a later migration drops the three columns (SQLite 3.35+ `ALTER TABLE ... DROP COLUMN`, as D1 supports); no other data depends on them. Before rollback the feature must be switched off by removing every handicap (`player handicap <call> none`), which leaves every result unchanged because handicaps never change a result.

**Rationale**: a column on `players` needs no join on the hot paths that already read the players row (leaderboard, finalisation). A snapshot on `game_results` keeps completed months immutable (Constitution IV): removing a player's handicap later does not rewrite a finished month's badge.

**Alternatives**: a `player_handicaps` table with history rows. Rejected for now: the audit log already records every change with time and note, and "the handicap in force at finalisation" is all a month needs. A handicap inside `rules_json` per month: rejected, because rules are frozen at creation and covered by the hash, and a handicap must be settable during a month and must not change the hash (it changes no result).

## R3. Effective fog and where it applies

**Decision**:

```ts
handicapFog(g, handicap) = g.finalised_at === null ? handicap : null
effectiveFog(g, rules, handicap) = stronger(fogMode(g, rules), handicapFog(g, handicap))   // thick > fog > null
```

`effectiveFog` replaces `fogMode` in the three `/me` routes. In `GET /me/games/:id` the embedded `game` (a `GameDetail`) is built with the effective fog: `game.fog` is the effective strength, `game.rules.mask` is `null` and `game.rulesHash` is `null` when it is set. The board page already takes its mask and fog from that embedded `game` (`boardFog(data.game)`), so the 017 board renders a handicapped board with no new rendering path.

The public routes (`/games/current`, `/games/:id`, `/games/:id/rules`) stay as they are: they are cached for everyone, so they cannot differ per viewer, and the mask they carry is already public (spec FR-1807: the fog handicap is honour-based).

One page draws a board from that public data: the welcome page (`apps/web/src/pages/Welcome.tsx`) shows the current battlefield from `/games/current`. So that a signed-in handicapped player does not see the map and deployable squares there, `GET /auth/me` adds `principal.fogHandicap`, and the welcome page draws its board with the stronger of the month's fog and that handicap (no mask, no map), as their own board does. The `/auth/me` handler is radio-kit's; the Worker wraps it in `apps/worker/src/routes/auth.ts` and adds the field with one primary-key read when a principal is signed in. Signed-out visitors are unchanged.

**Rationale**: matches FR-1803 and FR-1811 (the handicap fog lifts at finalisation, like month fog). Reusing `fogPlayerState` means the handicapped board is exactly a 017 board, which 017's tests and leak checks already cover.

**Alternatives**: making the public game routes private when the viewer is handicapped (`Vary: Cookie`, or no cache). Rejected: it costs every visitor the cache for an honour-based gain, since the same mask is readable logged out and in the repository.

## R4. The leaderboard during a month

**Decision**: `leaderboardEntries` reads `p.fog_handicap` in its existing join (live months) or `r.fog_handicap` (finalised months). For a live month:

- Players with a `thick` handicap are taken out before ranking. Each becomes a withheld entry, built by 017's `fogLeaderboard` shape: callsign, contacts used, shots fired, `rank: null` and every result `null`.
- The others are ranked among themselves with `rankResults`, exactly as today.
- Order: ranked entries first, then withheld entries sorted by callsign.
- Every entry carries `handicap: 'fog' | 'thick' | null` for the badge.
- If the month is in thick fog itself, every entry is withheld as today (017), and the handicaps change nothing but the badges.

Finalised months rank everyone together from `final_rank`, which the finalise step computes over all players with no regard to handicaps (FR-1806, FR-1802).

**Rationale**: ranking the others without the withheld players means no gap (1, 3) and no position gives the hidden score away. `LeaderboardResponse.fogged` stays "the whole board is withheld" (017); per-row withholding is visible from `handicap` and the null fields.

**Cache note**: the leaderboard may be cached for 60 s. A handicap set mid-month may therefore show the player's score for up to a minute after it is set. Acceptable: those results were already visible before the handicap was set. The spec's edge case "set or removed during a month" says the leaderboard row follows within a minute.

## R5. Live ranks in `/me`

**Decision**: `GET /me/games/:id` already takes `rank` from `leaderboardEntries`, so an unhandicapped player's live rank automatically leaves thick-handicapped players out and matches the leaderboard. A thick-handicapped player gets `rank: null` from `fogPlayerState`.

**Spec note**: an unhandicapped player's live rank can therefore differ from a month with no handicaps (for example 1st instead of 2nd while the hidden player would be ahead). SC-1802 is reworded to allow for live ranks, as FR-1806 already requires.

## R6. Team and shared-hit months (FR-1808)

**Decision**: no change to how other players' boards are built: `claimedBy` and `hitBy` keep naming the handicapped player as today. The handicapped player's own board under thick fog is built by 017's `thickFogBoard`, which shows no one's hits, and the "too late" outcome shows as `fired` (017 R5). Their leaderboard row is still withheld (R4), as a courtesy (spec edge case).

**Rationale**: the clarified answer (spec Clarifications, Q1). The other players' game must not change.

## R7. Setting, changing and removing a handicap during a month

**Decision**: the handicap is read on each request, so a change applies to the next request. `/me` responses are private and not cached; the leaderboard follows within its cache time (R4). Nothing is recomputed: results do not depend on handicaps.

## R8. Finalisation, the clearing reveal and certificates

**Decision**:

- The finalise statement in `maybeFinalise` (`services/games.ts`) already copies `display_callsign` from `players`. It also copies `fog_handicap` in the same `UPDATE`, so the snapshot costs no extra statement.
- `PlayerGameState.handicap` (new): the player's current handicap while the month is open, the snapshot once it is finalised. The web's `boardFogLift` lifts the fog when the month had month fog **or** the player had a handicap, and the month's fog is no longer in force. The reveal line names the handicap: "Your fog handicap has cleared. Here is what you hit." / "Your thick fog handicap has cleared. Here is what really happened."
- `CertificateResponse.handicap` (new) from `game_results.fog_handicap`; the certificate shows "Played under a fog handicap" or "Played under a thick fog handicap". The stored `certificate_json` is unchanged.
- `LeaderboardEntry.handicap` and `PublicPlayerBoard.handicap` from the snapshot for finalised months.

**Rationale**: FR-1809 and FR-1811 with no change to the certificate record format (spec 016) and no extra query.

## R9. Organiser commands

**Decision**, in the `player` group of `scripts/admin.ts`:

- `player handicap <callsign> fog|thick|none [--note "..."]`: sets, changes or removes. Refuses an unknown or deleted callsign (`PLAYER_NOT_FOUND`) and any other value, with a hint. Audit events `player.handicap_set` (`{ playerId, from, to }`) and `player.handicap_removed`.
- `player list --handicapped`: callsign, strength, set at.
- `player show <callsign>`: a "Handicap" line.
- Deleting a player clears the handicap with the rest of the row's personal state; suspending keeps it (spec edge case).

## R10. Proving nothing leaks (SC-1801)

**Decision**: a Worker test `apps/worker/test/handicap.test.ts` prepares a normal month on a mask with blocked squares and a known fleet, with player A under a thick handicap, player B under a fog handicap and player C unhandicapped. It uploads contacts for all three that hit and miss, then calls every route in R1 as A, B, C and anonymously, and asserts:

- No response to anyone contains A's score, hits, machines destroyed, rank or achievements, and no response to A contains `hit`, `destroyed`, a score, a rank, `machineName`, the mask or a rules hash (from the `/me` routes).
- **Byte-identical check**: for two fleets that differ only in where the machines are, with A's contacts unchanged, A's own responses (`/me/games/:id`, rebuild, export) are byte-identical, and so are A's leaderboard entry and the list of withheld entries. The rest of the leaderboard is not compared: B's and C's scores and ranks rightly change with the fleet.
- C's leaderboard rank and the order of the ranked entries are the same as for the same month with A's contacts removed.
- B's `/me` board has no `blocked: true`, no mask and no rules hash, and B's results are as without a handicap.
- A team month and a shared-hit month: other players' boards still show A's hits (FR-1808); A's board shows none.
- With no handicaps set, every response is byte-identical to today (SC-1804).

An engine-level property test is not needed: no engine function changes. The equality of final results with and without handicaps (SC-1803) is a Worker test over random contacts and random handicap sets, comparing `game_results` after finalisation.

## R11. Versions and ADR

**Decision**: no `RULES_VERSION` or `ENGINE_VERSION` change: handicaps are not rules and change no result (Constitution IV). ADR-0028 records the decision, the honour-based limits and why ammunition and daily limits were rejected. The api-v1 change log gets an entry.

## R12. The game options page

**Decision**: handicaps are per player, not per month, so they get their own section on `/options`, "Player handicaps", below the month options: what each strength hides, that a fog handicap is honour-based, that in team and shared-hit months a thick fog handicap is partly honour-based, and how a handicap combines with the month options:

| Month option | Fog handicap | Thick fog handicap |
|---|---|---|
| Fog | No extra effect | Player in thick fog, others in fog |
| Thick fog | No extra effect | No extra effect |
| Hidden fleet | Map hidden for the player, fleet make-up for everyone | The player knows nothing until the end |
| Armour | Damage shown as usual | Damage hidden from the player |
| Team / shared | As usual | Player blind; their hits still shown to others |
| Upload deadline | Independent | Independent |

Scenario idea: "Give last month's winner a thick fog handicap: they fire blind while everyone else plays as usual."
