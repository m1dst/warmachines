# Specification Analysis Report: 005-game-board-and-member-experience

**Run**: 2026-11-27 (`/speckit-analyze` over spec.md, plan.md, tasks.md; constitution v1.0.0)

| ID | Category | Severity | Location | Summary | Recommendation |
|---|---|---|---|---|---|
| I1 | Inconsistency | HIGH | data-model board mapping; 006 api-v1 | Board/counter DTO fields and `rules.mask` had to exist in 006's contract | Aligned api-v1 §4/§7.5 |
| I2 | Inconsistency | HIGH | Help/privacy (FR-523); 006 `/config` | `config.privacy` missing from the contract | Added to api-v1 `/config` |
| G1 | Coverage | MEDIUM | Edge case "old browser" | No task | T015 adds UnsupportedBrowserView and a test |
| G2 | Coverage | MEDIUM | FR-528 reduced motion | Not tested | T072 emulates `reducedMotion` |
| A1 | Ambiguity | MEDIUM | FR-530 "military/radio theme" | Subjective | Design-review sign-off in FR-530 and T077 |
| U1 | Underspecification | MEDIUM | `parse.worker` input | Needed 003's `openGames` shape | components.md aligned |
| L1 | Coverage | LOW | SC-501/SC-505 | Human measures | T077 moderated session |

From the ux.md review (fixed in spec): FR-531 added (UTC display), FR-526 covers dialog focus, FR-527 covers focus after navigation.

**Metrics:** 31/31 FR and 9/9 SC (100%). Total tasks: 78. Critical 0.

## Remediation applied

All fixed. **0 CRITICAL/HIGH remain.**
