# Architecture Decision Records

Each ADR records a significant decision: status, date, context, decision, alternatives,
consequences and links to the Spec Kit features it affects. ADRs are **append-only history**:
when a decision changes, write a new ADR with `Status: Accepted — supersedes ADR-NNNN` and change
the old ADR's status line to `Superseded by ADR-MMMM` (the only permitted edit to an accepted ADR).

| ADR | Title | Status |
|---|---|---|
| [0001](0001-worker-static-assets-vs-pages.md) | One Worker with Static Assets instead of Pages | Accepted |
| [0002](0002-d1-persistence.md) | D1 as the only persistence service | Accepted |
| [0003](0003-browser-side-adif-parsing.md) | Parse ADIF in the browser | Accepted |
| [0004](0004-authentication-and-recovery.md) | Callsign + access key, cookie sessions, organiser-approved recovery | Accepted |
| [0005](0005-deterministic-game-replay.md) | Deterministic replay from QSOs + immutable rules + fleet | Accepted |
| [0006](0006-game-rule-versioning.md) | Per-game immutable rules snapshots and semantic versions | Accepted |
| [0007](0007-eligibility-mask.md) | Land-fraction eligibility mask with activity evidence and overrides | Accepted |
| [0008](0008-deployment-ownership.md) | Club-owned deployments generated from templates | Accepted |
| [0009](0009-minimal-dependencies.md) | Minimal dependencies: hand-written router and validators | Accepted |
| [0010](0010-svg-geographic-rendering.md) | SVG equirectangular map instead of Leaflet/MapLibre | Accepted |
| [0011](0011-import-batch-protocol.md) | Idempotent JSON batch import protocol using json_each | Accepted |
| [0012](0012-game-lifecycle-and-grace-period.md) | UTC monthly lifecycle with submission grace period | Accepted |
| [0013](0013-retention-deletion-and-replayability.md) | Retention, player deletion and the replayability guarantee | Accepted |
| [0014](0014-configurable-modes.md) | Configurable counting rules (modes, locator), and changing them in a running game | Accepted |
| [0015](0015-pskreporter-activity.md) | Recent on-air activity per square from PSKReporter | Accepted |
| [0016](0016-shared-hit-mode.md) | Shared hits ("first come, first served") as a per-month rule | Accepted |
| [0017](0017-live-activity-heatmap.md) | Live activity heatmap from the PSKReporter MQTT feed, in the browser | Accepted |
| [0018](0018-operator-credit-for-other-stations.md) | Credit the operator for QSOs logged under another station's callsign | Accepted |
| [0019](0019-linux-only-ci.md) | Linux-only CI, with a cross-platform guard instead of a Windows job | Accepted |
| [0020](0020-adopt-radio-kit.md) | Adopt radio-kit for the shared foundations (supersedes ADR-0011's wire format) | Accepted |
| [0021](0021-armour-team-hidden-fleet.md) | Armoured machines, team months and hidden fleets as per-month rules | Accepted |
| [0022](0022-upload-deadline.md) | Upload deadline as a per-month rule | Accepted |
| [0023](0023-end-of-month-summary.md) | End-of-month summary built at finalisation | Accepted |
| [0024](0024-uploads-only-add.md) | Uploads only add: no self-service replace, fixed squares, organiser corrections | Accepted |
| [0025](0025-replacement-games.md) | Replacement games: end the running game and start another part-way through a month | Accepted |
| [0026](0026-battle-certificates.md) | Battle certificates made in the browser from a record frozen at finalisation | Accepted |
| [0027](0027-fog.md) | Fog and thick fog: hide the mask, the map and (thick) the results until finalisation | Accepted |
| [0028](0028-fog-handicap.md) | Fog handicaps: one player in fog or thick fog while everyone else plays as usual | Accepted |
| [0029](0029-mode-groups.md) | Mode groups (phone, digital): expanded into the month's rules when written | Accepted |
| [0030](0030-web-analytics.md) | Optional Cloudflare Web Analytics by site token, and a privacy page built from settings | Accepted |
| [0031](0031-audit-retention.md) | Audit entries deleted after 180 days, except a month's rule changes | Accepted |
| [0032](0032-claim-loaded-players.md) | Registering claims a player the organiser loaded | Accepted |
| [0033](0033-noncommercial-licence.md) | Non-commercial licence (PolyForm Noncommercial 1.0.0) | Accepted |
| [0034](0034-organiser-area.md) | An organiser area on the website | Accepted |

Template for new ADRs: copy any ADR, keep the headings
(Status, Date, Features, Context, Decision, Alternatives, Consequences).
