# ADR-0033: Non-commercial licence

- **Status:** Accepted
- **Date:** 2027-01-02
- **Features:** project-wide; constitution 1.3.0, Engineering Constraints

## Context
The product owner wants War Machines free for clubs and hobbyists, but not for commercial use.

## Decision
- The project is licensed under the **PolyForm Noncommercial License 1.0.0**
  (`PolyForm-Noncommercial-1.0.0`). `LICENSE` holds its text unchanged, after one "Required Notice"
  line that copies must keep.
- Commercial use needs separate permission from the copyright holder.
- The project is not described as open source, because that term means commercial use is
  allowed. The source stays public, and clubs can still copy, change and run it.
- Bundled parts keep their own licences: the fonts (SIL Open Font License), Natural Earth map data
  (public domain) and npm packages. `@sdarc/radio-kit`, by the same owner, uses this licence too.

## Alternatives
- **A permissive licence with an added "no commercial use" line**: contradicts itself, and home-made
  wording is hard to rely on.
- **Creative Commons BY-NC**: Creative Commons advises against its licences for software.
- **AGPL**: open source, but allows commercial use.

## Consequences
- The licence names charities, schools, public bodies and hobby use as allowed. An ordinary club
  that is not a charity relies on the general "any noncommercial purpose" wording.
- Anyone contributing code must agree to this licence. Before accepting contributions, decide
  whether contributors also let the owner grant commercial permission.
