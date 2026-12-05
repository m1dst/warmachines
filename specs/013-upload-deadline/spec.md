# Feature Specification: Upload deadline

**Feature Branch**: `013-upload-deadline`

**Created**: 2026-12-05

**Status**: Accepted

**Input**: Product owner: "Another rule for consideration. For a QSO to count, it must be uploaded within 24h. This could be enabled as an option."

Design record: [ADR-0022](../../docs/decisions/0022-upload-deadline.md).

## Clarifications

### Session 2026-12-05

- Q: What happens to a contact uploaded too late? → A: It is ignored entirely: no shot and no allowance used. The board shows how many were too late.
- Q: Is the deadline always 24 hours? → A: No. Organisers set it per month in hours; 24 is the usual value.
- Q: Do contacts an organiser loads for a member (`game load`) have to meet the deadline? → A: No, they are exempt.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Upload as you go (Priority: P1)

**Acceptance Scenarios**:

1. **Given** a month with a 24-hour deadline, **When** a player uploads a contact 3 hours after the QSO, **Then** it counts.
2. **Given** the same month, **When** a player uploads a contact 5 days after the QSO, **Then** it is ignored (no shot, no allowance) and counted under "Too late to count".
3. **Given** a contact uploaded on time, **When** the player uploads the same log again later (merge or correction), **Then** the contact still counts.
4. **Given** an organiser loads a member's log, **Then** its contacts count regardless of their age.
5. **Given** a log with many old contacts, **When** it is uploaded in a deadline month, **Then** the recent contacts are still sent and counted (old ones do not fill the allowance cap), and the preview warns about the old ones.

## Requirements *(mandatory)*

- **FR-1301**: Rules MUST carry optional `uploadWithinHours` (1–720); absent MUST give exactly the previous results.
- **FR-1302**: The server MUST store when it first received each contact and never change it on re-upload.
- **FR-1303**: Late contacts MUST be ignored before the allowance cap.
- **FR-1304**: Organiser-loaded contacts MUST be exempt.
- **FR-1305**: The rules box, rules page, Game options page and upload preview MUST explain the deadline when a month uses it.

## Success Criteria *(mandatory)*

- **SC-1301**: Rebuild and verify reproduce the Worker's results for deadline months from stored data.
