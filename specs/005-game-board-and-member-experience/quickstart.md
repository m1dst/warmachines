# Quickstart: Validate Game Board and Member Experience

**Feature**: [spec.md](spec.md) | Routes: [contracts/ui-routes.md](contracts/ui-routes.md) | Components: [contracts/components.md](contracts/components.md)

## Prerequisites

- `npm ci`; `.dev.vars` from `.dev.vars.example` (needs `IP_HASH_SALT`).
- Playwright browsers: `npx playwright install --with-deps chromium firefox webkit`.
- Synthetic fixtures in `tests/fixtures/` (e.g. `ft8-5000.adi`); never real member logs.

## Automated validation

```bash
npm test -- apps/web                      # mappers, hooks, components, contrast tokens, bundle-size/leak checks
npm run test:e2e                          # all journeys incl. a11y.spec.ts and responsive.spec.ts
npm run build && npx vite preview --outDir apps/web/dist   # optional manual production check
```

Expected: all pass; `a11y.spec.ts` reports 0 serious/critical axe violations for every route at 320, 768 and 1280 px.

## Manual scenarios (`npm run dev` → http://localhost:8787, seeded with `npx tsx tests/e2e/fixtures/seed.ts --local`)

| # | Scenario | Expected |
|---|---|---|
| 1 | Keyboard only: Welcome → Join → enter callsign → choose `ft8-5000.adi` → preview → Register | Preview figures before registration; key shown once; Continue disabled until checkbox ticked; leaving page warns |
| 2 | Continue → upload completes | Progress announced; summary; My Board shows shots |
| 3 | Tab to the board, use arrows/Home/End/Ctrl+End, press Enter on a hit | One tab stop; details panel lists label, locator, bounds, time, worked call; Escape returns focus |
| 4 | Toggle geographic layer | Coastlines/borders under identical grid; `JO20` cell (B3) covers 2–4°E, 50–51°N, containing the Belgian/Dutch coast |
| 5 | Screen reader (NVDA/VoiceOver) on a cell | Announces "B3, locator JO20, hit, worked …" |
| 6 | Emulate greyscale (DevTools rendering) | Unplayed, miss, hit, destroyed, blocked distinguishable by shape |
| 7 | 320 px width and 200% zoom | No horizontal page scroll; cells ≥ 24 px |
| 8 | Second browser: Sign in with key typed in lower case | Lands on requested page |
| 9 | Delete the session row mid-upload (`wrangler d1 execute … UPDATE sessions SET revoked_at=…`) | Sign-in dialog appears; upload resumes; summary shows no duplicates |
| 10 | Leaderboard with seeded tie | Two rows rank "=2", next rank 4; own row highlighted |
| 11 | Set `leaderboard_visibility` to `"members"`; open `/leaderboard` signed out | Members-only prompt; History hides winners |
| 12 | History → completed revealed game | Fleet board, seed, commitment, "Verified"; altering the seeded layout row shows "Verification failed" |
| 13 | Profile: rotate key, download data, request deletion | New key reveal; JSON download; "Deletion requested … pending" |
| 14 | Re-seed with `--rules allowance=150` (creates the current game from a rules snapshot with allowance 150) | Help shows 150 after reload |
| 15 | Seed `RATE_LIMITED` (11 wrong sign-ins) | Message with countdown; button disabled until expiry |
