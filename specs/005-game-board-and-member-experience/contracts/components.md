# Contract: Component Interfaces

**Feature**: 005-game-board-and-member-experience | Types: [data-model.md](../data-model.md) | Research: [R3](../research.md#r3--board-geometry-one-equirectangular-coordinate-system), [R5](../research.md#r5--accessible-grid-html-overlay-on-presentational-svg), [R6](../research.md#r6--cell-state-symbols-non-colour)

Each component has a co-located test `*.test.tsx`. "A11y" lists obligations verified by tests.

## Board family — `apps/web/src/components/board/`

### `Board.tsx`
```ts
interface BoardProps {
  region: RegionView; cells: CellView[]; machines: MachineStatusView[];
  geoLayer: boolean; onToggleGeoLayer(next: boolean): void;
  selectedIndex: number | null; onSelect(index: number | null): void;
  mode: 'player' | 'reveal';   // reveal = History fleet board: all machine cells drawn
  caption: string;             // e.g. "Your board, November 2026"
}
```
Renders `<figure>` with: `TacticalLayer` + optional `GeoLayer` in one `<svg aria-hidden="true">` (user space per R3), `BoardGrid` overlay, `BoardLegend`, `CellDetails` (when selected). A11y: `<figcaption>` = caption; toggle is a labelled switch (`role="switch"`, `aria-checked`).

### `TacticalLayer.tsx`
`{ region; cells; machines; mode }` → grid lines, labels A…/1…, `CellSymbol` per cell, `MachineSilhouette` over destroyed (or revealed) machine cells. Pure SVG, no interactivity.

### `GeoLayer.tsx`
`{ region; data: GeoData | null; status: 'loading' | 'ready' | 'error' }` → clipped, projected `land` (filled) and `borders` (stroked) paths beneath the grid. Data loaded by `useGeoData()` from `/geo/ne-50m.json` on first enable. On `error`, renders nothing and `Board` shows notice "Map outlines unavailable — the board still works."

### `CellSymbol.tsx`
`{ state: CellState; blocked: boolean; x: number; y: number }` → shapes per research R6. Snapshot test asserts each state's shape element differs.

### `BoardGrid.tsx` (accessible overlay)
`{ cells; cols; rows; selectedIndex; onSelect }` → `<table role="grid" aria-label="Board cells">` with `<th scope="col">A…</th>`, `<th scope="row">1…</th>`, `<td role="gridcell" aria-label={cell.description} tabIndex={active ? 0 : -1}>`. Keyboard (via `useGridKeyboard.ts`): ←↑→↓ move; Home/End row start/end; Ctrl+Home/Ctrl+End first/last cell; Enter/Space `onSelect(index)`; Escape `onSelect(null)`. Focus ring ≥ 2 px, ≥ 3:1. Each cell ≥ 24×24 CSS px.

### `CellDetails.tsx`
`{ cell: CellView; onClose(): void }` → non-modal panel (`role="region"`, `aria-labelledby`) listing label, locator, bounds (`43°N–44°N, 2°E–4°E` format), state, blocked, shot time (UTC) and worked callsign, destroyed machine. Escape and close button return focus to the grid cell.

### `BoardLegend.tsx`
`{ includeBlocked: boolean }` → list of each symbol + text label (same `CellSymbol` rendering).

## Status components — `apps/web/src/components/`

| Component | Props | Notes |
|---|---|---|
| `Counters.tsx` | `{ counters: CountersView }` | `<dl>` with six counters + "FT8 used X of Y (Z remaining)"; values exactly from DTO |
| `MachineList.tsx` | `{ machines: MachineStatusView[] }` | name, length, silhouette, "Destroyed"/"Operational" text; never positions of undestroyed machines in `player` mode |
| `ScoreSummary.tsx` | `{ score; hits; machinesDestroyed; rank; final; achievements }` | rank shows "—" when null; "provisional"/"final" text |
| `AchievementBadges.tsx` | `{ ids: AchievementId[] }` | icon + visible text |
| `KeyReveal.tsx` | `{ accessKey: string; callsign: string; onAcknowledged(): void }` | per FR-505/R8; `<output>` with key in monospace groups; Copy and Save buttons with status messages in live region; checkbox gates Continue; `beforeunload` until acknowledged |
| `FileDropZone.tsx` | `{ accept: '.adi,.adif'; maxBytes: number; onFile(f: File): void; disabled?: boolean }` | `<label>` + visually styled `<input type="file">` (keyboard) + drop handling; rejects other extensions/oversize with message |
| `UploadPreview.tsx` | `{ preview: UploadPreviewView; mode; onModeChange; onSubmit; onCancel }` | radio group merge/replace; submit disabled when no FT8 in open months |
| `ReplaceConfirmDialog.tsx` | `{ gameIds: string[]; onConfirm; onCancel }` | modal `<dialog>`, focus trapped, Escape cancels |
| `UploadProgress.tsx` | `{ session: UploadSession }` | `<progress>` + text "Batch 3 of 8"; polite live announcements every batch, assertive on error/done |
| `ImportSummary.tsx` | `{ totals; rejectedReasons; onViewBoard }` | |
| `LeaderboardTable.tsx` | `{ view: LeaderboardView }` | `<table>` with `<caption>`, rows in server order (not re-sortable); own row `aria-current="true"` + visual highlight + "(you)" text; tied ranks prefixed "=" visually and "tied" in accessible text |
| `MonthSelector.tsx` | `{ games: HistoryItemView[]; value: string; onChange(id) }` | native `<select>` labelled "Month" |
| `FleetVerification.tsx` | `{ reveal: FleetRevealView; rules: RulesView }` | runs R9 checks; shows "Verified" ✓ / "Verification failed" ✕ text + seed and commitment in monospace with copy |
| `MembersOnlyNotice.tsx` | `{ next: string }` | explanation + Sign in link |
| `ErrorBanner.tsx` | `{ error: ApiError; onRetry?(): void }` | uses `ERROR_UI`; `role="alert"`; shows `requestId` for `INTERNAL_ERROR`; counts down `retryAfterSeconds` |
| `SignInDialog.tsx` | `{ reason: 'expired' | 'revoked'; onSignedIn(): void; onCancel(): void }` | in-place re-auth during upload |
| `ConfirmDialog.tsx` | `{ title; body; confirmLabel; requireText?: string; onConfirm; onCancel }` | `requireText` for deletion (type callsign) |
| `LiveAnnouncer.tsx` | context provider `announce(text, politeness)` | single polite + single assertive region |
| `AppShell.tsx` / `Nav.tsx` | `{ session: SessionState; children }` | skip link "Skip to main content"; `<header>`, `<nav aria-label="Main">`, `<main id="main">`, `<footer>` |

## Art — `apps/web/src/art/`

| Component | Props | Notes |
|---|---|---|
| `Logo.tsx` | `{ size?: number; title?: string }` | original SVG; `role="img"` + `<title>` when standalone, `aria-hidden` when decorative |
| `MachineSilhouette.tsx` | `{ type: MachineType; length: number; orientation: 'h' | 'v'; x; y }` | five original silhouettes + generic fallback; scales to `length` cells |

## Upload controller — `apps/web/src/upload/`

| Module | Interface |
|---|---|
| `parse.worker.ts` | messages in: `{type:'parse', file: File, openGames: {id, startsAt, endsAt, submissionClosesAt, qsoAllowance}[], callsigns: string[]}`; out: `{type:'progress', records}`, `{type:'preview', preview: UploadPreviewView, batches: ImportBatchRecords[]}`, `{type:'error', code}` |
| `uploadController.ts` | `createUpload(preview, batches, mode) → { start(), resume(), cancel(), subscribe(listener) }`; sequential `POST /imports`; retry/backoff per R7; emits `UploadSession` |
