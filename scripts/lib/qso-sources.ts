/**
 * Loads historical QSOs for local analysis (simulation, mask activity evidence).
 * Supported inputs:
 *  - the club competition CSV export (pipe- or comma-delimited, header row; columns
 *    PartitionKey=player, Callsign=worked call, QsoDate=ISO UTC, Mode, BandTx|BandRx,
 *    Frequency, GridSquare, optional SubMode),
 *  - ADIF files (.adi/.adif) or directories of them (player = STATION_CALLSIGN/OPERATOR or file name).
 * Real logs must live in gitignored data/private/ (clarification C-10).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { baseCallsign, type QsoInput } from '@war-machines/shared';
import { parseAdif, recordToQsoInput } from '@war-machines/adif-parser';

export interface HistoricalQso {
  player: string;
  input: QsoInput;
}

export function loadHistorical(path: string): HistoricalQso[] {
  const st = statSync(path);
  if (st.isDirectory()) {
    return readdirSync(path)
      .filter((f) => /\.(adi|adif|csv|txt)$/i.test(f))
      .sort()
      .flatMap((f) => loadHistorical(join(path, f)));
  }
  const ext = extname(path).toLowerCase();
  if (ext === '.adi' || ext === '.adif') return loadAdifFile(path);
  return loadClubCsv(readFileSync(path, 'utf8'));
}

function splitLine(line: string, delim: string): string[] {
  if (delim === '|') return line.split('|');
  // Minimal RFC 4180 handling for comma CSV.
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

export function loadClubCsv(text: string): HistoricalQso[] {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim().length);
  if (lines.length === 0) return [];
  const delim = lines[0]!.includes('|') ? '|' : ',';
  const header = splitLine(lines[0]!, delim).map((h) => h.trim().toLowerCase());
  const col = (name: string) => header.indexOf(name.toLowerCase());
  const iPlayer = col('PartitionKey') >= 0 ? col('PartitionKey') : col('player');
  const iCall = col('Callsign') >= 0 ? col('Callsign') : col('call');
  const iDate = col('QsoDate') >= 0 ? col('QsoDate') : col('qso_at');
  const iMode = col('Mode');
  const iSub = col('SubMode');
  const iBand = col('BandTx') >= 0 ? col('BandTx') : col('band');
  const iFreq = col('Frequency') >= 0 ? col('Frequency') : col('freq');
  const iGrid = col('GridSquare') >= 0 ? col('GridSquare') : col('grid');
  if (iPlayer < 0 || iCall < 0 || iDate < 0 || iMode < 0) {
    throw new Error('CSV must have columns PartitionKey (or player), Callsign (or call), QsoDate (or qso_at) and Mode');
  }
  const out: HistoricalQso[] = [];
  for (const line of lines.slice(1)) {
    const c = splitLine(line, delim);
    const iso = (c[iDate] ?? '').trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(iso);
    if (!m) continue;
    out.push({
      player: (c[iPlayer] ?? '').trim().toUpperCase(),
      input: {
        call: (c[iCall] ?? '').trim(),
        date: `${m[1]}${m[2]}${m[3]}`,
        time: `${m[4]}${m[5]}${m[6] ?? '00'}`,
        mode: (c[iMode] ?? '').trim(),
        submode: iSub >= 0 ? (c[iSub] ?? '').trim() || undefined : undefined,
        band: iBand >= 0 ? (c[iBand] ?? '').trim() || undefined : undefined,
        freq: iFreq >= 0 ? (c[iFreq] ?? '').trim() || undefined : undefined,
        grid: iGrid >= 0 ? (c[iGrid] ?? '').trim() || undefined : undefined,
      },
    });
  }
  return out;
}

function loadAdifFile(path: string): HistoricalQso[] {
  const parsed = parseAdif(new Uint8Array(readFileSync(path)));
  const fallback = basename(path)
    .replace(/\.(adi|adif)$/i, '')
    .toUpperCase();
  return parsed.records.map((r) => {
    const input = recordToQsoInput(r);
    const who = baseCallsign(input.station ?? input.operator ?? '') ?? fallback;
    return { player: who, input };
  });
}
