# Quickstart: Fog and thick fog

How to see fog working and check it. Contracts: [api-changes.md](contracts/api-changes.md), [ui-fog.md](contracts/ui-fog.md).

## Prepare foggy months locally

```sh
npm run dev                                                   # Worker + web on the local D1
npm run admin -- game prepare 2027-01 --fog                   # fog
npm run admin -- game replace 2027-01 --fog thick             # or a thick-fog replacement
npm run admin -- game inspect 2027-01                         # shows "thick fog, results hidden until finalised"
```

Use a region whose mask has blocked squares (for example `--region central-europe-v1`), so the mask carries something to hide.

## Check by hand

1. Register a player and upload an ADIF with contacts on deployable squares, on blocked squares and on a known machine square (`game inspect --show-fleet` as organiser).
2. **Fog**: the board has drifting fog and no map. Labels are readable, hits and misses show, the blocked square shows as a plain miss, and square details have no Deployment row.
3. **Thick fog**: every square you fired at shows "Fired". Score, rank and the hit count say "Hidden in the fog", and the leaderboard shows shots fired only.
4. In devtools, look at the `/api/v1/games/...` and `/api/v1/me/games/...` responses: `rules.mask` is `null`, `rulesHash` is `null`, no `"blocked":true`, and in thick fog no `"hit"`, `"destroyed"` or `machineName`. No `geo/*.json` request appears in the Network tab.
5. Turn on reduced motion in the OS: the fog is still.
6. `npm run admin -- game finalise 2027-01 --allow-early`, then reload: the fog lifts once, the replay plays and the results match.

## Automated checks

```sh
npx vitest run --project game-engine fog       # thickFogBoard / thickFogCounters, property tests (SC-1702, SC-1703)
npx vitest run --project worker fog            # every route, three viewers, both strengths (SC-1701, SC-1702)
npx vitest run --project web                   # board, panel, leaderboard rendering; contrast pairs (SC-1705)
npm run test:e2e -- fog                        # fogged boards, clearing, reduced motion, axe (SC-1705, SC-1706)
npm test && npm run typecheck && npm run lint && npm run build   # SC-1704: everything else unchanged
```
