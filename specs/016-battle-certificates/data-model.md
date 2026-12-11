# Data model: Battle certificates

**Feature**: [spec.md](spec.md) | **Research**: [research.md](research.md)

## Storage

### Migration `0006_certificates.sql`

```sql
ALTER TABLE game_results ADD COLUMN certificate_json TEXT;
```

- Forward only and additive; existing rows read as `NULL` (no record yet, see backfill in R2).
- Rollback: the column is ignored by older code; drop it with `ALTER TABLE game_results DROP COLUMN certificate_json` if ever needed. No data elsewhere depends on it.
- Included in `scripts/backup.ts` automatically (it backs up whole `game_results` rows).

### Certificate record (`game_results.certificate_json`)

Written once per ranked player when a battle is finalised (R2), or on first request for battles finalised before this feature. Never changed afterwards. Built by the pure engine function `certificateRecord(shots: ShotRecord, fleet, rules): CertificateRecord`.

```ts
/** Stored form. Times in Unix seconds; cells are board indices. */
interface CertificateRecord {
  v: 1;
  /** Squares the player shot that were hits (sorted, unique). */
  h: number[];
  /** Squares the player shot that were misses (sorted, unique). */
  m: number[];
  /** Machines the player destroyed (or was credited with, in shared and team months) as [ordinal, at], oldest first. */
  d: [number, number][];
  /** Best shot: [at, ordinal or -1, cell]. The contact that destroyed their first machine, else their first hit. Absent with no hits. */
  b?: [number, number, number];
}
```

| Rule | Source |
|---|---|
| Holds no worked station, no time for any shot other than destructions and the best shot | FR-1651, R2 |
| Size: at most 250 shots, so well under 2 KB; typically about 0.3 KB | R2 |
| Malformed or unknown `v` reads as "no record" (falls back to backfill or no details) | as `parseShotRecord` |
| Cleared (set to `NULL`) when the player's account is deleted | FR-1603, R4 |

## API types (`packages/shared/src/api.ts`)

### `CertificateResponse`

`GET /games/:id/certificates/:callsign` ([contracts/api-changes.md](contracts/api-changes.md)).

```ts
type Medal = 'gold' | 'silver' | 'bronze';

interface CertificateResponse {
  /** e.g. "WM-2612B-K7Q4XM2D" (R5). */
  number: string;
  /** Site-relative path of the certificate page, e.g. "/certificates/2026-12b/G4ABC". */
  path: string;
  /** The battle, as on its history page; includes rules (with optional rules and the fleet), finalisedAt, committedAt and fleetCommitment. */
  game: GameDetail;
  /** Callsign as recorded in the final standings. */
  callsign: string;
  rank: number;
  /** Ranked operators in the battle. */
  operators: number;
  /** True when another player shares this rank ("Joint 2nd"). */
  tied: boolean;
  score: number;
  hits: number;
  uniqueShots: number;
  machinesDestroyed: number;
  /** Machines in the fleet. */
  fleetSize: number;
  qsosToFinalScore: number | null;
  consumedQsos: number;
  achievements: Achievement[];
  /** Ranks 1 to 3 only. */
  medal: Medal | null;
  /** Every player ranked 1. */
  victory: boolean;
  /** Shared and team months whose fleet was destroyed, for a player credited with a hit. */
  fleetDestroyedTogether: { at: string } | null;
  /** Club average points from the month in numbers; null when not known. */
  clubAverage: number | null;
  /** Null when no record exists and the contacts are no longer kept (FR-1617a). */
  details: CertificateDetails | null;
}

interface CertificateDetails {
  /** Oldest first. */
  destroyed: { type: string; name: string; at: string }[];
  /** Null with no hits. `square` only when the fleet was revealed. */
  bestShot: { at: string; machineName?: string; square?: string } | null;
  /** Only when the fleet was revealed (R3). */
  board: CertificateBoard | null;
}

interface CertificateBoard {
  cols: number;
  rows: number;
  /** One character per cell, row by row: '.' unplayed, 'o' miss, 'x' hit, '#' destroyed, '-' blocked (cannot hold a machine). */
  cells: string;
  /** Machines the player never destroyed, as outlines: cell indices for each. */
  unfound: { name: string; cells: number[] }[];
  /** Column and row labels, so the picture can be captioned with locator squares. */
  firstSquare: string;
  lastSquare: string;
}
```

### `MyCertificatesResponse`

`GET /me/certificates`.

```ts
interface MyCertificatesResponse {
  certificates: {
    gameId: string;
    name: string;
    startsAt: string;
    endsAt: string;
    rank: number;
    operators: number;
    score: number;
    medal: Medal | null;
    /** Same as CertificateResponse.path. */
    path: string;
  }[];
}
```

Newest battle first (`startsAt` descending, then `sequence` descending).

## Shared helpers (`packages/shared`)

| Function | Behaviour |
|---|---|
| `medalFor(rank)` | 1 gold, 2 silver, 3 bronze, else null (ties share the rank, so share the medal) |
| `placing(rank, operators, tied)` | "3rd of 24 operators", "Joint 2nd of 24 operators", "1st of 1 operator" |
| `certificateNumber(gameId, code)` | `WM-` + compact battle id + `-` + code (R5) |
| `crockford32(bytes, chars)` | Crockford base32, no padding |
| `certificateFileName(callsign, gameId, ext)` | `G4ABC-war-machines-2026-12.pdf`; `/` and other characters not allowed in file names become `-` (FR-1633) |

## Browser-only (`apps/web/src/lib/certificate/`)

Nothing is stored in the browser. The modules, all in a lazy chunk (R12):

| Module | Role |
|---|---|
| `palette.ts` | Fixed certificate colours (R11), contrast-tested |
| `metrics.ts` | Advance-width tables for the three bundled faces, generated by a script from the font files |
| `layout.ts` | `layoutCertificate(data, { origin, fleetCheck, producedAt })` to positioned elements |
| `qr.ts` | QR encoder (R9) |
| `fleet-check.ts` | The existing commitment check, moved out of `Game.tsx` so the certificate and the history page share it |
| `render-svg.tsx` | `CertificateSvg`: layout to inline SVG |
| `export.ts` | Serialise SVG with embedded fonts and logo, draw to canvas, PNG with `pHYs`, JPEG for PDF |
| `pdf.ts` | One-page PDF writer with invisible text layer (R8) |

## State

A certificate has no lifecycle of its own. It exists exactly when its battle is finalised and the player is ranked and not deleted:

```text
battle open / grace ── finalise ──▶ final ──▶ certificate available (record stored, or built on first view)
                                             └─ player deleted ──▶ certificate gone (NOT_FOUND)
```
