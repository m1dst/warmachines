# Specification Quality Checklist: Battle certificates

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-12-10
**Feature**: [spec.md](../spec.md)

## Content Quality

- [x] No implementation details (languages, frameworks, APIs)
- [x] Focused on user value and business needs
- [x] Written for non-technical stakeholders
- [x] All mandatory sections completed

## Requirement Completeness

- [x] No [NEEDS CLARIFICATION] markers remain
- [x] Requirements are testable and unambiguous
- [x] Success criteria are measurable
- [x] Success criteria are technology-agnostic (no implementation details)
- [x] All acceptance scenarios are defined
- [x] Edge cases are identified
- [x] Scope is clearly bounded
- [x] Dependencies and assumptions identified

## Feature Readiness

- [x] All functional requirements have clear acceptance criteria
- [x] User scenarios cover primary flows
- [x] Feature meets measurable outcomes defined in Success Criteria
- [x] No implementation details leak into specification

## Notes

- PDF, PNG, A4 and 300 dpi are named because the product owner asked for those formats; they are output requirements, not implementation choices.
- Decisions taken as defaults instead of [NEEDS CLARIFICATION] markers (see the spec's Assumptions), worth confirming in `/speckit-clarify`:
  - certificates only for finalised battles, not provisional ones;
  - certificates are public to anyone who can see the final standings (following the leaderboard visibility setting);
  - the best shot appears without the worked station, so it can be public;
  - podium medals (gold, silver, bronze) are new, display-only honours.
- Deleted players: matches the existing behaviour, where final standings show "Deleted player" and keep no callsign (apps/worker/src/services/summary.ts).
