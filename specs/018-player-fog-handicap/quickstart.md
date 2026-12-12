# Quickstart: Fog handicap

How to see a fog handicap working and check it. Contracts: [api-changes.md](contracts/api-changes.md), [admin-cli.md](contracts/admin-cli.md), [ui-handicap.md](contracts/ui-handicap.md).

## Set up locally

```sh
npm run dev                                                    # Worker + web on the local D1 (applies migration 0007)
npm run admin -- game prepare 2027-01 --region central-europe-v1
# Register three players in the browser (A, B, C), then:
npm run admin -- player handicap A thick --note "testing"
npm run admin -- player handicap B fog
npm run admin -- player list --handicapped                     # A thick, B fog
```

Use a region whose mask has blocked squares, so the mask carries something to hide.

## Check by hand

1. Upload an ADIF for each player with contacts on deployable squares, blocked squares and a known machine square (`game inspect --show-fleet` as organiser).
2. **A (thick)**: the board has thick fog and the handicap status line. Fired squares show "Fired", and score, hits and rank say "Hidden in the fog".
3. **B (fog)**: fog and no map on B's board, hits and misses as normal, the handicap line. The welcome page shows B the battlefield in fog too; signed out, it shows the map as usual.
4. **C**: a normal board. Its rank ignores A.
5. **Leaderboard, logged out**: B and C ranked with badges; A under "In the fog" with shots fired only and a badge.
6. In devtools as A: `/api/v1/me/games/...` has `game.rules.mask: null`, `rulesHash: null`, no `"hit"`, `"destroyed"` or `machineName`; `/api/v1/games/.../leaderboard` has `null` results for A.
7. `npm run admin -- player handicap A none`, reload as A: results appear straight away.
8. Set A back to thick, then `npm run admin -- game finalise 2027-01 --allow-early` and reload: the fog lifts once with the handicap line, A is ranked with everyone, and A's certificate says "Played under a thick fog handicap".
9. Repeat 1 to 5 with a team month (`game prepare 2027-02 --hit-mode team`): C's board shows A's hits; A's board shows none.

## Automated checks

```sh
npx vitest run --project worker handicap        # every route, four viewers, normal/team/shared months (SC-1801, SC-1802, SC-1803)
npx vitest run --project scripts integration    # player handicap / list / show / delete (SC-1805)
npx vitest run --project web                    # badge, leaderboard groups, status lines, contrast (SC-1806, SC-1807)
npm run test:e2e -- handicap                    # handicapped boards, leaderboard, clearing, axe (SC-1806, SC-1807)
npm test && npm run typecheck && npm run lint && npm run build   # SC-1804: nothing changes without handicaps
```
