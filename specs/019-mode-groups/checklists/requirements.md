# Specification Quality Checklist: Mode groups

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-12-14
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

- Names that players and organisers already see are kept, as in specs 017 and 018: the `MODE_NOT_ALLOWED` refusal, radio-kit's mode grouping (the source of each group's members), the rules hash and ADR-0014. How groups are written in the rules, how membership is fixed per month (FR-1905) and the admin syntax are left to the plan.
- Decided without a clarification question: CW is offered as a choice but means the CW mode, because a CW submode is not kept in the stored mode, so a separate CW group would count exactly the same contacts (Edge Cases, Assumptions).
