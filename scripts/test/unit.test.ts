import { describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { decryptBackup, DecryptError, encryptBackup, isEncrypted } from '@sdarc/radio-kit/ops';
import { bindValue, sql, SqlLiteral, Statement } from '../lib/d1.js';
import { backupProduct } from '../lib/product.js';
import { parseArgs } from '../lib/args.js';
import { CliError, EXIT, describeError, table } from '../lib/cli.js';
import {
  main as adminMain,
  listRegions,
  loadBoard,
  parseBandsArg,
  parseCallsignArg,
  parseGameIdArg,
  parseSettingValue,
  describeSpecialRules,
  rulesFromFlags,
  validateSetting,
} from '../admin.js';
import { manifestPathFor } from '../backup.js';
import { DEFAULT_RULES } from '@war-machines/game-engine';
import { pollVersion, waitForVersion } from '../lib/smoke.js';

// Spec 011 (adopt radio-kit): statements are bound, never rendered into SQL text.
describe('sql builds bound statements', () => {
  it('binds every value as a parameter, including hostile text', () => {
    const call = "'; DROP TABLE players; --";
    const st = sql`SELECT * FROM players WHERE callsign = ${call} AND id = ${7}`;
    expect(st.text).toBe('SELECT * FROM players WHERE callsign = ? AND id = ?');
    expect(st.params).toEqual([call, 7]);
  });
  it('binds numbers, booleans as 1/0, null and undefined as NULL, objects as JSON', () => {
    expect([42, -1.5, true, false, null, undefined, { a: "it's" }].map(bindValue)).toEqual([42, -1.5, 1, 0, null, null, '{"a":"it\'s"}']);
  });
  it('rejects NUL bytes and non-finite numbers', () => {
    expect(() => bindValue('a\u0000b')).toThrow(/NUL/);
    expect(() => bindValue(Number.NaN)).toThrow(/Non-finite/);
    expect(() => bindValue(Number.POSITIVE_INFINITY)).toThrow(/Non-finite/);
  });
  it('inlines SqlLiteral and nested statements, and binds arrays as one JSON list', () => {
    const open = sql`finalised_at IS NULL AND id = ${'2026-11'}`;
    const st = sql`${new SqlLiteral('INSERT OR IGNORE')} INTO t SELECT 1 WHERE ${open} AND x IN (${['a', 'b']})`;
    expect(st.text).toBe('INSERT OR IGNORE INTO t SELECT 1 WHERE finalised_at IS NULL AND id = ? AND x IN (SELECT value FROM json_each(?))');
    expect(st.params).toEqual(['2026-11', '["a","b"]']);
  });
  it('refuses to be used as text', () => {
    expect(() => `${sql`SELECT ${1}`}`).toThrow(/used as text/);
    expect(sql`SELECT 1`).toBeInstanceOf(Statement);
  });
});

// Spec 011, D3: backups use radio-kit's layout with War Machines' magic.
describe('.wmbak encryption', () => {
  const pass = 'correct horse battery staple';
  const magic = backupProduct().magic!;
  it("round-trips, starting with War Machines' magic", () => {
    const plain = new TextEncoder().encode('CREATE TABLE players (id INTEGER);\nINSERT INTO players VALUES (1);\n');
    const enc = encryptBackup(plain, pass, magic);
    expect(Buffer.from(enc.subarray(0, 6)).toString('ascii')).toBe('WMBAK2');
    expect(Buffer.from(enc).includes(Buffer.from('CREATE TABLE'))).toBe(false);
    expect(Buffer.from(decryptBackup(enc, pass, magic)).equals(Buffer.from(plain))).toBe(true);
  });
  it('fails with a wrong passphrase, or when tampered with', () => {
    const enc = encryptBackup(new TextEncoder().encode('some sql text here'), pass, magic);
    expect(() => decryptBackup(enc, 'wrong passphrase!!', magic)).toThrow(DecryptError);
    const flipped = new Uint8Array(enc);
    flipped[flipped.length - 1]! ^= 1;
    expect(() => decryptBackup(flipped, pass, magic)).toThrow(DecryptError);
  });
  it("refuses short passphrases, and doesn't take an old WMBAK1 file or a Worked All one for a War Machines backup", () => {
    expect(() => encryptBackup(new TextEncoder().encode('x'), 'short', magic)).toThrow();
    expect(isEncrypted(new TextEncoder().encode('WMBAK1\n' + 'x'.repeat(80)), magic)).toBe(false);
    expect(isEncrypted(encryptBackup(new TextEncoder().encode('x'), pass, 'WABAK1'), magic)).toBe(false);
  });
});

describe('argument validation', () => {
  it('parses flags and positionals', () => {
    const a = parseArgs(['player', 'delete', 'DL1ABC', '--yes', '--confirm', 'DL1ABC', '--env=local']);
    expect(a._).toEqual(['player', 'delete', 'DL1ABC']);
    expect(a.flags).toEqual({ yes: true, confirm: 'DL1ABC', env: 'local' });
  });
  it('normalises and validates callsigns', () => {
    expect(parseCallsignArg(' dl1abc ')).toBe('DL1ABC');
    for (const bad of ['EA8/DL1ABC', 'DL1ABC/P', 'HELLO', "DL1'X", '']) {
      expect(() => parseCallsignArg(bad)).toThrow(CliError);
    }
  });
  it('validates game ids', () => {
    expect(parseGameIdArg('2026-11')).toBe('2026-11');
    for (const bad of ['2026-13', '2026-00', '26-11', '2026-1', "2026-11'"]) expect(() => parseGameIdArg(bad)).toThrow(CliError);
  });
  it('validates settings', () => {
    expect(validateSetting('club.name', '  SDARC  ')).toBe('SDARC');
    expect(() => validateSetting('club.name', 'x'.repeat(81))).toThrow(/80/);
    const pngUri = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]).toString('base64')}`;
    expect(validateSetting('club.logo', pngUri)).toBe(pngUri);
    expect(validateSetting('club.url', 'https://www.sdarc.net')).toBe('https://www.sdarc.net');
    expect(parseBandsArg('20M')).toEqual(['20m']);
    expect(parseBandsArg('40m, 80m,40m')).toEqual(['40m', '80m']);
    expect(parseBandsArg('all')).toBe('all');
    expect(() => parseBandsArg('11m')).toThrow(/Invalid band list/);
    expect(() => validateSetting('club.url', 'javascript:alert(1)')).toThrow(/web address/);
    expect(() => validateSetting('club.logo', 'https://example.com/logo.png')).toThrow(/set-logo/);
    expect(() => validateSetting('club.logo', 'data:image/svg+xml;base64,PHN2Zy8+')).toThrow(CliError);
    expect(validateSetting('registration.mode', 'allowlist')).toBe('allowlist');
    expect(() => validateSetting('registration.mode', 'invite')).toThrow(CliError);
    expect(() => validateSetting('leaderboard.visibility', 'private')).toThrow(CliError);
    expect(validateSetting('retention.qsoMonths', 12)).toBe(12);
    expect(() => validateSetting('retention.qsoMonths', 0)).toThrow(/1–240/);
    expect(() => validateSetting('retention.qsoMonths', 241)).toThrow(/1–240/);
    expect(() => validateSetting('turnstile.siteKey', 'bad key')).toThrow(CliError);
    expect(validateSetting('analytics.cloudflareToken', 'a'.repeat(32))).toBe('a'.repeat(32));
    expect(validateSetting('analytics.cloudflareToken', null)).toBeNull();
    expect(() => validateSetting('analytics.cloudflareToken', '<script>')).toThrow(/site token/);
    expect(validateSetting('privacy.contact', '  The Secretary, club@example.org ')).toBe('The Secretary, club@example.org');
    expect(validateSetting('privacy.contact', null)).toBeNull();
    expect(() => validateSetting('privacy.contact', 'x'.repeat(201))).toThrow(/200/);
    expect(() => validateSetting('privacy.contact', '')).toThrow(/plain text/);
    expect(validateSetting('privacy.legalBasis', 'x'.repeat(1000))).toHaveLength(1000);
    expect(() => validateSetting('privacy.legalBasis', 'two\nlines')).toThrow(/one paragraph/);
    expect(() => validateSetting('nope', 1)).toThrow(/unknown setting/);
    expect(validateSetting('game.defaultRules', DEFAULT_RULES)).toEqual(DEFAULT_RULES);
    expect(() => validateSetting('game.defaultRules', { ...DEFAULT_RULES, qsoAllowance: 0 })).toThrow(/qsoAllowance/);
    // Fog (spec 017): "fog" or "thick"; anything else is refused.
    expect(validateSetting('game.defaultRules', { ...DEFAULT_RULES, fog: 'thick' })).toEqual({ ...DEFAULT_RULES, fog: 'thick' });
    expect(() => validateSetting('game.defaultRules', { ...DEFAULT_RULES, fog: true })).toThrow(/fog must be/);
    // Valid per validateRules but impossible to place: 12 machines of length 10 on a 10×10 board.
    const huge = { ...DEFAULT_RULES, fleet: Array.from({ length: 12 }, (_, i) => ({ type: `m${i}`, name: `M${i}`, length: 10 })) };
    expect(() => validateSetting('game.defaultRules', huge)).toThrow(CliError);
  });
  it('parses setting values as JSON or plain strings', () => {
    expect(parseSettingValue('24')).toBe(24);
    expect(parseSettingValue('"members"')).toBe('members');
    expect(parseSettingValue('members')).toBe('members');
    expect(parseSettingValue('{"a":1}')).toEqual({ a: 1 });
  });
  it('admin main rejects invalid input with exit 2 before touching D1', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      expect((await adminMain(['player', 'suspend', 'NOT/VALID'])).exitCode).toBe(EXIT.USAGE);
      expect((await adminMain(['game', 'inspect', '2026-13'])).exitCode).toBe(EXIT.USAGE);
      expect((await adminMain(['frobnicate'])).exitCode).toBe(EXIT.USAGE);
      expect((await adminMain(['status', '--env', 'staging'])).exitCode).toBe(EXIT.USAGE);
      expect((await adminMain(['status', '--env', 'remote', '--persist-to', 'x'])).exitCode).toBe(EXIT.USAGE);
    } finally {
      err.mockRestore();
    }
  });
  it('maps errors to exit codes', () => {
    expect(describeError(new CliError('X', 'y', EXIT.REFUSED)).exitCode).toBe(3);
    expect(describeError(new Error('wrangler d1 execute failed (exit 1): boom')).exitCode).toBe(4);
  });
});

describe('restore / backup helpers', () => {
  it('derives manifest paths', () => {
    expect(manifestPathFor('backups/wm-x.sql')).toBe('backups/wm-x.manifest.json');
    expect(manifestPathFor('backups/wm-x.wmbak')).toBe('backups/wm-x.manifest.json');
  });
  it('renders tables', () => {
    expect(table([])).toBe('(none)');
    expect(table([{ a: 1, b: null }])).toContain('—');
  });
});

describe('waitForVersion', () => {
  /** Fake site answering `/api/v1/version` from a script of answers (a version, or 'error'), with a fake clock. */
  const fake = (answers: string[]) => {
    let t = 0;
    let i = 0;
    const fetchImpl = (async () => {
      const a = answers[Math.min(i++, answers.length - 1)]!;
      if (a === 'error') throw new Error('unreachable');
      return new Response(JSON.stringify({ version: a }), { status: 200 });
    }) as typeof fetch;
    return {
      opts: { fetchImpl, intervalMs: 2000, sleep: async (ms: number) => void (t += ms), now: () => t },
      reads: () => i,
    };
  };

  it('needs the new version three times in a row (a rollout can still answer with the old one)', async () => {
    // Deploy run 46706360359: new, then old again from another server, then new everywhere.
    const f = fake(['1.0.55', '1.0.54', '1.0.55', '1.0.55', '1.0.55']);
    await expect(waitForVersion('https://x', '1.0.55', 90_000, f.opts)).resolves.toBe('1.0.55');
    expect(f.reads()).toBe(5);
  });

  it('counts errors as breaks in the streak and keeps the last real version for reporting', async () => {
    const f = fake(['1.0.55', 'error', '1.0.55', '1.0.55', '1.0.55']);
    await expect(waitForVersion('https://x', '1.0.55', 90_000, f.opts)).resolves.toBe('1.0.55');
    expect(f.reads()).toBe(5);
    const stuck = fake(['1.0.54', 'error']);
    await expect(waitForVersion('https://x', '1.0.55', 10_000, stuck.opts)).resolves.toBe('1.0.54');
  });

  it('gives up after the timeout with the version still being served', async () => {
    const f = fake(['1.0.54']);
    await expect(waitForVersion('https://x', '1.0.55', 10_000, f.opts)).resolves.toBe('1.0.54');
    expect(f.reads()).toBe(5); // 10 s at one read per 2 s
  });
});

describe('pollVersion (the Version smoke check)', () => {
  const site = (answers: string[]) => {
    let t = 0;
    let i = 0;
    const fetchImpl = (async () => {
      const a = answers[Math.min(i++, answers.length - 1)]!;
      if (a === 'error') throw new Error('unreachable');
      return new Response(JSON.stringify({ version: a, build: `b-${a}`, engineVersion: '1.0.0' }), { status: 200 });
    }) as typeof fetch;
    return { opts: { fetchImpl, intervalMs: 2000, sleep: async (ms: number) => void (t += ms), now: () => t }, reads: () => i };
  };

  it('keeps asking until the new version answers (deploy run 46727140810 got the old one once)', async () => {
    const s = site(['1.0.59', 'error', '1.0.59', '1.0.60']);
    await expect(pollVersion('https://x', '1.0.60', s.opts)).resolves.toMatchObject({ version: '1.0.60', build: 'b-1.0.60' });
    expect(s.reads()).toBe(4);
  });

  it('fails with the last version seen when the new one never appears', async () => {
    const s = site(['1.0.59']);
    await expect(pollVersion('https://x', '1.0.60', { ...s.opts, versionWaitMs: 10_000 })).rejects.toThrow('expected 1.0.60, still got 1.0.59 after 10 s');
    expect(s.reads()).toBe(6); // reads at 0, 2, 4, 6, 8 and 10 s
  });
});

// Worked All 018 (FR-011, C1): War Machines' tools refuse another product's installation.
describe('installation guards', () => {
  it('the record: War Machines’ own or unnamed passes; another product’s is refused, as OTHER_PRODUCT (exit 3)', async () => {
    const { InstallationRefused, installationProblem } = await import('@sdarc/radio-kit/ops');
    const { PRODUCT } = await import('../lib/manifest.js');
    const { IDENTITY } = await import('../../apps/worker/src/identity.js');
    expect(PRODUCT).toEqual({ productId: IDENTITY.productId, manifestDir: IDENTITY.manifestDir });
    expect(installationProblem({ product: 'war-machines' }, PRODUCT)).toBeNull();
    expect(installationProblem({}, PRODUCT)).toBeNull();
    const p = installationProblem({ product: 'worked-all' }, PRODUCT);
    expect(p).toMatch(/\.wm\/installation\.json\) belongs to worked-all, not war-machines/);
    expect(describeError(new InstallationRefused(p!))).toEqual({ code: 'OTHER_PRODUCT', message: p, exitCode: EXIT.REFUSED });
  });

  it('setup and deploy name the Worker and the database from one installation id (so guarding the database guards the Worker)', async () => {
    const { readFileSync } = await import('node:fs');
    for (const f of ['scripts/setup.ts', 'scripts/deploy.ts']) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).toContain('const databaseName = `${installationId}-db`;');
      expect(src, f).toMatch(/writeProductionConfig\(\{\s*workerName: installationId,\s*databaseName,/);
    }
  });
});

describe('boards for game prepare --region', () => {
  it('lists the committed boards and loads one with its newest mask', () => {
    expect(listRegions()).toEqual(expect.arrayContaining(['central-europe-v1', 'central-europe-east-v1', 'uk-europe-v1']));
    const { region, mask } = loadBoard('uk-europe-v1');
    expect(region).toMatchObject({ id: 'uk-europe-v1', west: -8, north: 59, cols: 10, rows: 10 });
    expect(mask.regionId).toBe('uk-europe-v1');
    expect(mask.cells).toHaveLength(100);
  });

  it('refuses unknown boards and names the available ones', () => {
    expect(() => loadBoard('atlantis')).toThrow(/Unknown board "atlantis"; available: .*uk-europe-v1/);
    expect(() => loadBoard('../secrets')).toThrow(/Unknown board/);
  });

  it('has a map layer for every board, so the board never renders without coastlines', () => {
    for (const id of listRegions()) expect(existsSync(join('apps', 'web', 'src', 'geo', `${id}.json`)), id).toBe(true);
  });
});

// Spec 015: `game prepare` and `game replace` build a game's rules from the same flags.
describe('rulesFromFlags', () => {
  const base = { ...DEFAULT_RULES, revealFleetOnCompletion: true };
  const code = (f: () => unknown) => {
    try {
      f();
    } catch (e) {
      return (e as CliError).code;
    }
    return null;
  };

  it('keeps everything from the base rules that no flag changes', () => {
    const r = rulesFromFlags({ armour: '2' }, base, '2026-12');
    expect(r.armour).toBe(2);
    expect(r.region).toEqual(base.region);
    expect(r.mask).toEqual(base.mask);
    expect(r.fleet).toEqual(base.fleet);
    expect(r.hitMode).toBe(base.hitMode);
    expect(r.qsoAllowance).toBe(base.qsoAllowance);
    expect(rulesFromFlags({}, base, '2026-12')).toEqual(base);
  });

  it('applies every flag prepare accepts', () => {
    const r = rulesFromFlags(
      { 'hit-mode': 'team', 'hide-fleet': true, 'upload-within': '24', modes: 'FT8,CW', bands: '20m,40m', fleet: 'light-12', region: 'uk-europe-v1' },
      base,
      '2026-12',
    );
    expect(r.hitMode).toBe('team');
    expect(r.hideFleet).toBe(true);
    expect(r.uploadWithinHours).toBe(24);
    expect(r.modes).toEqual(['FT8', 'CW']);
    expect(r.bands).toEqual(['20m', '40m']);
    expect(r.region.id).toBe('uk-europe-v1');
    expect(r.fleet.reduce((n, m) => n + m.length, 0)).toBe(12);
  });

  it('refuses invalid values and combinations with INVALID_RULES', () => {
    expect(code(() => rulesFromFlags({ 'hit-mode': 'shared', armour: '2' }, base, '2026-12'))).toBe('INVALID_RULES');
    expect(code(() => rulesFromFlags({ armour: 'two' }, base, '2026-12'))).toBe('INVALID_RULES');
    expect(code(() => rulesFromFlags({ armour: '9' }, base, '2026-12'))).toBe('INVALID_RULES');
    expect(code(() => rulesFromFlags({ fleet: 'nope' }, base, '2026-12'))).toBe('INVALID_RULES');
    expect(code(() => rulesFromFlags({ region: 'atlantis' }, base, '2026-12'))).toBe('INVALID_RULES');
    expect(code(() => rulesFromFlags({ 'hit-mode': 'solo' }, base, '2026-12'))).toBe('INVALID_RULES');
    expect(code(() => rulesFromFlags({ 'hide-fleet': 'yes' }, base, '2026-12'))).toBe('INVALID_RULES');
  });

  it('--fog gives fog, --fog thick gives thick fog, anything else is refused (spec 017)', () => {
    expect(rulesFromFlags({ fog: true }, base, '2027-01').fog).toBe('fog');
    expect(rulesFromFlags({ fog: 'thick' }, base, '2027-01').fog).toBe('thick');
    expect(rulesFromFlags({}, base, '2027-01').fog).toBeUndefined();
    expect(code(() => rulesFromFlags({ fog: 'light' }, base, '2027-01'))).toBe('INVALID_RULES');
    let message = '';
    try {
      rulesFromFlags({ fog: '2027-01' }, base, '2027-01');
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain('put the game first, e.g. game prepare 2027-01 --fog');
  });

  it('describes fog and thick fog in the prepare summary', () => {
    expect(describeSpecialRules({ ...base, fog: 'fog' })).toContain('in fog (map and deployable squares hidden until finalised)');
    expect(describeSpecialRules({ ...base, fog: 'thick' })).toContain('in thick fog (map, deployable squares and all results hidden until finalised)');
  });
});
