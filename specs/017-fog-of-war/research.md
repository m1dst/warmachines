# Research: Fog and thick fog

Decisions for [plan.md](plan.md). Each one gives the decision, why, and what else was considered.

## R1. Where the hidden information leaves the server today

A sweep of every Worker route and of the web app's data use (2026-12-11):

| Channel | What it carries | Fog | Thick fog |
|---|---|---|---|
| `GameDetail.rules.mask` (`/games/current`, `/games/:id`, `/games/:id/rules`, and inside `/me/games/:id`) | The mask | Withhold | Withhold |
| `GameDetail.rulesHash` | A hash over the rules, so over the mask | Withhold | Withhold |
| `BoardCell.blocked` (`/me/games/:id`) | The mask, square by square | `false` everywhere | `false` everywhere |
| Live heatmap: the browser subscribes to squares where `!cell.blocked` | The mask | Follows `blocked` | Follows `blocked` |
| Square details "Deployment" row, legend "Blocked (sea)" | The mask | Not drawn | Not drawn |
| Map (`apps/web/src/geo/<region>.json`, loaded lazily per region) | Land and sea | Not loaded | Not loaded |
| `BoardCell.state`, `machine*`, `claimed*`, `hitBy`, `damage` | Hits, positions | As today | Collapsed to `fired` |
| `PlayerCounters.hits`, `machinesDestroyed`, `score`, `takenSquares`, `uniqueShots`, `duplicateSquareContacts` | Hits (see R5) | As today | `null` |
| `PlayerGameState.destroyed`, `fleetStatus[].destroyed`, `achievements`, `qsosToFinalScore`, `lastScoringAt`, `rank`, `bestContact`, `fleetDestroyedAt` | Hits | As today | Withheld (see data model) |
| `/games/:id/leaderboard` entries | Scores, ranks, hits | As today | Callsign and shots fired only (R6) |
| `/me/games/:id/rebuild` → `score` | Score | As today | `null` |
| `/me/export` → `results[]` for the game | Score, hits | As today | Row left out until the fog clears |
| `/activity/:square` | PSKReporter activity for any on-board square | Unchanged (no mask use; checked) | Unchanged |
| `/games/:id/players/:callsign`, `/summary`, `/certificates/:callsign`, `/fleet` | Everything | Already only after finalisation | Same |
| Import responses (`/imports`) | Counts of records only | Unchanged | Unchanged |

**Decision**: fog is applied in the Worker in exactly these places, and nowhere else. A Worker test walks all of them (R9).

## R2. Rules field and versions

**Decision**: `GameRules.fog?: 'fog' | 'thick'`, absent meaning no fog. `validateRules` rejects any other value. `RULES_VERSION` goes to `1.6.0`, and `ENGINE_VERSION` is unchanged, because no result changes for any input (Constitution IV, the same pattern as `hideFleet` in 1.4.0).

**Rationale**: one field covers both strengths and cannot hold a contradictory pair. It is frozen in the snapshot and covered by the rules hash like every other option.

**Alternatives**: two booleans (`fog`, `thickFog`), rejected because "thick but not fog" means nothing. A number 0 to 2, rejected because it is not readable in `game.defaultRules` JSON.

## R3. When the fog is in force

**Decision**: `fogMode(g, rules) = g.finalised_at === null ? (rules.fog ?? null) : null`, beside `fleetSecret` in `services/games.ts`. Every route reads the game through `maybeFinalise`, so the fog clears on the first request after the month finalises itself.

**Rationale**: matches hidden fleet (ADR-0021) and FR-1707. Contacts keep arriving in the grace window, and uploads only add (ADR-0024), but a player who could see the board before choosing which logged contacts to send would gain.

**Cache note**: `/games/:id` and the leaderboard may be cached for up to `PUBLIC_CACHE` and 60 s after finalising. A cached fogged response only delays the clearing. It never shows fogged data early, so no change is needed.

## R4. How the mask is withheld

**Decision**: a public rules type `PublicGameRules = Omit<GameRules, 'mask'> & { mask: EligibilityMask | null }`. `GameDetail.rules` becomes `PublicGameRules`, and `publicRules(g)` sets `mask: null` while fogged (and `fleet: []` while the fleet is secret, as today). The web treats `mask === null` as "unknown": `emptyCells` and the board give every square `blocked: false`.

**Rationale**: the honest signal is "not sent". `null` makes every web use of the mask fail to typecheck until it handles fog, so no use can be forgotten.

**Alternatives**: an all-deployable stand-in mask. Rejected because it would be a false statement that any later code could trust, and it fails hash checks. Dropping the field with `delete` and an optional type: same effect, but `null` makes "withheld" explicit in the JSON.

## R5. Which counts leak hits (thick fog)

Read from `packages/game-engine/src/scoring.ts`:

- `uniqueShots` leaves out contacts with outcome `taken` (a machine square already claimed by others in shared and team months), so a contact that does not raise it was on a machine.
- `duplicateSquareContacts` leaves out a second contact on a hit square with a new station in armoured months (`rehit`), so a contact that does not raise it was on a hit square.
- `takenSquares` counts contacts on machine squares.
- `onBoardContacts`, `eligibleQsos`, `consumedQsos`, `remainingAllowance`, `missingLocator`, `outOfBoard` and `lateUploads` are all decided before any machine is looked up, so they do not depend on hits.

**Decision**: in thick fog, `hits`, `machinesDestroyed`, `score`, `takenSquares`, `uniqueShots` and `duplicateSquareContacts` are sent as `null`, and the other counters as today. The spec's edge case on counters is tightened to match: repeat squares are withheld too.

## R6. "Shots fired" in thick fog

**Decision**: on the board, the squares shown as `fired` are every cell of an outcome with a cell (`shot_hit`, `shot_miss`, `duplicate_square`, `taken`). Each fired cell carries the player's own first contact on it (`shotAt`, `shotBy`). On the leaderboard, "shots fired" is `on_board_contacts`, which is already stored in `game_results`. The entries are sorted by callsign, with no rank.

**Rationale**: both are decided before any machine is looked up (R5), and `on_board_contacts` needs no migration and no replay (Constitution I). Every contact that lands on the board is a shot, even one on a square already fired at.

**Alternatives**: a new `fired_squares` column (distinct squares) would need migration 0007 and a backfill, for a number that is barely different. Sorting by shots fired leaks nothing but suggests a ranking the month does not have yet.

## R7. Where the fogging code lives

**Decision**: pure functions in a new `packages/game-engine/src/fog.ts`: `unmaskBoard`, `thickFogBoard` and `thickFogCounters` (signatures in [data-model.md](data-model.md)). The decision about when fog is in force (R3) and the per-route filtering stay in the Worker (`services/fog.ts`), which calls them.

**Rationale**: the engine already builds the board (`playerBoard`). Fogging it is a pure function of the same inputs, so it can be tested in isolation, including the property test that fogged output is a function of the hit-independent inputs only (SC-1702). The engine still knows nothing of time or finalisation (Constitution III).

## R8. The fog's look

**Decision**: CSS only, in `styles.css`, with no new asset and nothing inline (CSP `style-src 'self'`).

- A `board--fog` or `board--thick-fog` class on the board. A fog layer sits above the grid's background and below the cell symbols, so symbols and labels keep their contrast. Two `::before`/`::after` layers of soft `radial-gradient` mist in the gunmetal tokens drift slowly in opposite directions (`@keyframes fog-drift`, `transform: translate3d` only, 16 to 28 s each way, so visibly moving but still cheap to draw; first planned at 60 to 90 s, sped up on 2026-12-12 because that drift could not be seen). `pointer-events: none` leaves every cell button usable.
- Thick fog: denser, more opaque layers, plus a third, slower layer.
- Labels (column letters, row numbers) are outside the grid and are never covered. Square names in the cells' accessible names are unchanged.
- `prefers-reduced-motion: reduce`: no animation. The layers become one still veil.
- Clearing (FR-1710): a `board--fog-clearing` class runs `fog-lift` (layers drift outwards and fade, about 1.5 s), then the board's existing replay (FR-535) runs. A `localStorage` key `wm.fogCleared.<gameId>` makes it run once per browser, beside the existing seen-board state.
- A line above the board names the strength and the date it clears ("Thick fog: results are hidden until the month is finalised on 3 Jan"), so nothing depends on the motion (Constitution VIII).

**Contrast**: new token pairs (`--fog`, `--fog-thick` against the cell symbols and the status line) are added to `contrast.test.ts`.

**Alternatives**: `filter: blur()` on the board. Rejected: it blurs the symbols and labels the spec keeps readable, it is costly on phones, and it suggests that something is under the blur.

## R9. Proving nothing leaks

**Decision**: a Worker test (`apps/worker/test/fog.test.ts`) prepares a month on a mask with blocked squares and a known fleet, uploads contacts that hit, miss, land on blocked squares, repeat, and (in team months) arrive too late. Then it calls every route in R1 as the player, as another player and anonymously, and asserts that:

- no response contains the mask's `cells` string, a `blocked: true`, a `rulesHash`, or any cell index of the fleet beyond the player's own fired squares;
- in thick fog, no response contains `hit`, `destroyed`, a score, a rank or `machineName`, and the fogged output for two fleets that differ only in where the machines are is byte-identical.

The last check is the strongest: if the answer is the same whatever the fleet, it cannot reveal the fleet.

An engine property test (`fog.test.ts`): for random contacts and two random fleets, `thickFogBoard` and `thickFogCounters` give equal output. For each strength, the unfogged results equal those of the same month without fog (SC-1703).

## R10. Organiser commands

**Decision**: `game prepare` and `game replace` accept `--fog` (means `'fog'`) and `--fog thick`. Any other value is refused with a hint (`--fog takes no value or "thick"; put the game first, e.g. game prepare 2027-01 --fog`), as `--hide-fleet` does for its value. `game.defaultRules` accepts `"fog": "fog" | "thick"`. `game inspect` and the prepare summary line say "fog" or "thick fog, results hidden until finalised".

## R11. Option combinations (for the game options page)

| With | Fog | Thick fog |
|---|---|---|
| Hidden fleet | Map, mask and fleet make-up secret; hits still found | Nothing known until the end: the hardest month |
| Armour | Damage shown as `1/2` as usual | Damage hidden; a square shows only "fired" |
| Team / shared | Others' hits shown as usual | Others' shots hidden; "too late" shows as "fired" |
| Upload deadline | Independent | Independent: players must still upload in time without knowing whether it helps |
| All-deployable mask (land 0%) | Hiding the mask means nothing; fog only hides the map | As fog, plus results |

Scenario idea for the options page: "A blind month: thick fog plus a hidden fleet. Nobody knows what they hit or what they are hunting until the results are final."
