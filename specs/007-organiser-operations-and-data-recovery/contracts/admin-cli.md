# Contract: `npm run admin` command reference

```text
npm run admin -- <command> [subcommand] [args] [--env local|remote] [--json] [--confirm <value>] [--yes]
```

## Global options

| Option | Default | Meaning |
|---|---|---|
| `--env local\|remote` (shorthands `--local`, `--remote`) | `local` | `local` → `wrangler.dev.jsonc` + `.wrangler/state` (or `--persist-to`); `remote` → `wrangler.jsonc` + `--remote` |
| `--persist-to <dir>` | — | local only; alternative local D1 state directory (used by tests) |
| `--json` | off | emit one JSON document on stdout: `{ "ok": bool, "command": "...", "target": {...}, "data": ..., "error"?: {"code","message"} }` |
| `--confirm <value>` | — | non-interactive confirmation; MUST equal the requested target identifier |
| `--yes` | off | accept non-destructive prompts (never satisfies a destructive confirmation) |
| `--note <text>` | — | free-text ≤ 200 chars stored in audit `details_json.note` |

Every run first prints (stderr, or `target` in JSON): `Target: <installationId> / <databaseName> / <env>`.
Remote target resolution: `.wm/installation.json` (`databaseName`) + `wrangler.jsonc`; missing → exit 2
with "run `npm run setup` first".

## Exit statuses

| Code | Meaning |
|---|---|
| 0 | success / no differences |
| 1 | verification found differences (replay-verify, finalise pre-check, restore verification, dispute mismatch) |
| 2 | usage or validation error (`INVALID_ARGUMENT`, `INVALID_CALLSIGN`, `INVALID_GAME_ID`, `INVALID_SETTING`) |
| 3 | refused by safety precondition (`CONFIRMATION_REQUIRED`, `GAME_STARTED`, `GAME_HAS_QSOS`, `GAME_COMPLETED`, `SUBMISSION_WINDOW_OPEN`, `PLAYER_NOT_FOUND`, `PLAYER_DELETED`, `PLAYER_SUSPENDED`, `ALIAS_CONFLICT`, `FLEET_PLACEMENT_IMPOSSIBLE`) |
| 4 | Wrangler/D1 failure (`D1_UNREACHABLE`, `NOT_AUTHENTICATED`, `WRANGLER_FAILED`) |

## Commands

Callsign arguments are normalised to upper-case base callsigns (`packages/shared` `baseCallsign()`).
Game ids match `^\d{4}-(0[1-9]|1[0-2])$`.

### Status
| Command | Output |
|---|---|
| `status` | target; players `{active,suspended,deleted}`; games `{scheduled,active,closed,completed}`; qsos; activeSessions; currentGame `{id,state,submissionClosesAt}`; registrationMode; leaderboardVisibility; pendingMigrations[]; newestLocalBackup `{file,ageHours}` \| null |

### Players
| Command | Effect | Class |
|---|---|---|
| `player list [--status active\|suspended\|deleted] [--search <text>] [--limit N=200]` | rows: id, callsign, status, createdAt, lastSeenAt, qsoCount, aliases[] | R |
| `player suspend <CALL> [--note]` | `status='suspended'`, `suspended_at=now`; live sessions revoked (`revoked_reason='suspended'`); audit `player.suspended {sessionsRevoked}` | M |
| `player unsuspend <CALL>` (alias `player reinstate`) | `status='active'`, `suspended_at=NULL`; audit `player.reinstated` | M |
| `player delete <CALL> [--organiser-initiated]` (confirm = `<CALL>`) | requires recorded deletion request unless `--organiser-initiated`; 004 `deletePlayerStatements` (research R10); prints anonymised id; audit `player.deleted` (player_id only) | D |

### Aliases
| Command | Effect | Class |
|---|---|---|
| `alias add <PLAYER_CALL> <ALIAS>` | refuse `ALIAS_CONFLICT` if base(ALIAS) equals any player callsign or approved alias, or equals base(PLAYER_CALL); else insert/approve | M |
| `alias revoke <ALIAS>` | approval → revoked; QSOs untouched | M |

### Registration & visibility
| Command | Effect | Class |
|---|---|---|
| `allowlist add <CALL>...` | insert-or-ignore each (max 100 per call) | M |
| `allowlist remove <CALL>...` | delete each | M |
| `allowlist list` | sorted callsigns | R |
| `registration mode <open\|allowlist\|closed>` | setting `registration_mode` | M |
| `leaderboard visibility <public\|members>` | setting `leaderboard_visibility` | M |

### Recovery & sessions
| Command | Effect | Class |
|---|---|---|
| `recovery issue <CALL>` | research R9; prints `Recovery code (shown once): WR-…` and `expires <ISO>`; refuses unknown/deleted/suspended | M |
| `sessions revoke <CALL>` | revoke all live sessions (`revoked_reason='logout_all'`, the closest value allowed by 004's CHECK); audit `sessions.revoked {count}`; prints count | M |

### Games
| Command | Effect | Class |
|---|---|---|
| `game list [--limit N=24]` | id, state, startsAt, endsAt, submissionClosesAt, participants, finalisedAt | R |
| `game inspect <ID> [--reveal]` | state, times, rulesHash, engineVersion, fleetCommitment, participants, qsoCount, fleetRevealed; `--reveal` (confirm = `<ID>`, audit `game.fleet_reveal`) prints machine cells for a non-revealed game; seed never printed | R / D |
| `game prepare [ID]` | default next UTC month; fleet created locally (`generateSeed`, `generateFleet`, `fleetCommitment`) from current `default_rules`/`active_region`/`active_mask`; race-safe insert (ARCHITECTURE §4); "already exists" is success with no change | M |
| `game regenerate <ID>` (confirm = `<ID>`) | `canRegenerateFleet` (002): only `now < starts_at` and `COUNT(qsos WHERE game_id)=0`; new 128-bit seed, machines replaced, new commitment (single batch guarded by the same conditions in SQL) | D |
| `game finalise <ID>` (confirm = `<ID>`) | requires `now ≥ submission_closes_at`; runs replay-verify (exit 1 + abort on differences); computes ranks with engine; sets `final_rank`, `finalised_at`, `fleet_revealed` per rules; already finalised → success, no change | D |
| `game rebuild <ID>` | refuses completed; snapshot time T; fetch QSOs; compute per player; chunked guarded upsert (`recalculated_at <= T`); prints `{players, updated, skippedConcurrent}` | M |
| `game replay-verify <ID> \| --all` | per game: `{verified, differences[], notReplayable[]}`; difference = `{player, field, stored, recomputed}`; completed games also compare `final_rank` and `fleetCommitment` | R |

### Investigation & audit
| Command | Effect | Class |
|---|---|---|
| `dispute <CALL> <ID> [--format table\|csv\|json] [--out <file>] [--reveal]` | rows per data-model §6; `--out` path must be outside the repository or under gitignored `data/private/` (refuses otherwise to avoid committing personal data) | R |
| `audit list [--since <ISO>] [--event <prefix>] [--player <CALL>] [--limit N=100]` | newest first; shows `at, actor, event, player (callsign resolved at display time), details` | R |

### Settings & retention
| Command | Effect | Class |
|---|---|---|
| `settings get [KEY]` | all settings or one, as JSON | R |
| `settings set <KEY> <VALUE>` | VALUE parsed as JSON, else taken as a JSON string (so `members` is the same as `"members"`); validated by the typed settings schema in `apps/worker/src/auth/settings.ts` (004) and, for `default_rules`/`active_region`/`active_mask`, `validateRules()` + `checkFleetFeasible()`; writes `settings.value_json`; audit `settings.changed {key, previousHash, newHash}` | M |
| `retention apply [--apply]` | without `--apply`: dry-run counts per category (data-model §5); with `--apply` (confirm = database name): delete + audit `retention.applied {counts}`; non-null `qsoRetentionMonths` skipped with warning | D |

Known setting keys (schema owned by 004 data-model `settings`): `club_name`, `registration_mode`,
`leaderboard_visibility`, `default_rules`, `active_region`, `active_mask`, `retention`,
`privacy_contact`. (The public Turnstile site key is a Worker variable set by 008, not a setting.)
