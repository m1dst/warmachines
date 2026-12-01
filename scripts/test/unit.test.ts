import { describe, expect, it, vi } from 'vitest';
import { lit, sql, SqlLiteral } from '../lib/d1.js';
import { decryptBackup, encryptBackup, DecryptError, MAGIC, readHeader } from '../lib/backup-crypto.js';
import { parseArgs } from '../lib/args.js';
import { CliError, EXIT, describeError, table } from '../lib/cli.js';
import { main as adminMain, parseBandsArg, parseCallsignArg, parseGameIdArg, parseSettingValue, validateSetting } from '../admin.js';
import { dropStatements } from '../restore.js';
import { manifestPathFor } from '../backup.js';
import { DEFAULT_RULES } from '@war-machines/game-engine';
import { pollVersion, waitForVersion } from '../lib/smoke.js';

describe('lit / sql escaping', () => {
  it('doubles single quotes and wraps strings', () => {
    expect(lit("O'Brien")).toBe("'O''Brien'");
    expect(lit("'; DROP TABLE players; --")).toBe("'''; DROP TABLE players; --'");
    expect(lit('')).toBe("''");
  });
  it('rejects NUL bytes', () => {
    expect(() => lit('a\u0000b')).toThrow(/NUL/);
  });
  it('renders numbers, booleans and null', () => {
    expect(lit(42)).toBe('42');
    expect(lit(-1.5)).toBe('-1.5');
    expect(lit(true)).toBe('1');
    expect(lit(false)).toBe('0');
    expect(lit(null)).toBe('NULL');
    expect(lit(undefined)).toBe('NULL');
    expect(() => lit(Number.NaN)).toThrow(/Non-finite/);
    expect(() => lit(Number.POSITIVE_INFINITY)).toThrow(/Non-finite/);
  });
  it('JSON-encodes objects as escaped strings', () => {
    expect(lit({ a: "it's" })).toBe(`'{"a":"it''s"}'`);
  });
  it('passes SqlLiteral through verbatim', () => {
    expect(lit(new SqlLiteral('CURRENT_TIMESTAMP'))).toBe('CURRENT_TIMESTAMP');
  });
  it('interpolates every value through lit', () => {
    const call = "X'Y";
    expect(sql`SELECT * FROM players WHERE callsign = ${call} AND id = ${7}`).toBe("SELECT * FROM players WHERE callsign = 'X''Y' AND id = 7");
  });
});

describe('.wmbak encryption', () => {
  const pass = 'correct horse battery staple';
  it('round-trips', () => {
    const plain = Buffer.from('CREATE TABLE players (id INTEGER);\nINSERT INTO players VALUES (1);\n');
    const enc = encryptBackup(plain, pass);
    expect(enc.subarray(0, MAGIC.length).equals(MAGIC)).toBe(true);
    expect(enc.includes(Buffer.from('CREATE TABLE'))).toBe(false);
    const { header } = readHeader(enc);
    expect(header.kdf).toMatchObject({ name: 'scrypt', N: 32768, r: 8, p: 1 });
    expect(Buffer.from(header.kdf.salt, 'base64')).toHaveLength(16);
    expect(decryptBackup(enc, pass).equals(plain)).toBe(true);
  });
  it('fails with a wrong passphrase', () => {
    const enc = encryptBackup(Buffer.from('secret'), pass);
    expect(() => decryptBackup(enc, 'wrong passphrase!!')).toThrow(DecryptError);
  });
  it('detects tampering of ciphertext and header', () => {
    const enc = encryptBackup(Buffer.from('some sql text here'), pass);
    const flipped = Buffer.from(enc);
    flipped[flipped.length - 20]! ^= 1;
    expect(() => decryptBackup(flipped, pass)).toThrow(DecryptError);
    const hdr = Buffer.from(enc);
    const at = hdr.indexOf(Buffer.from('"createdAt":"')) + 14;
    hdr[at] = hdr[at] === 0x31 ? 0x32 : 0x31;
    expect(() => decryptBackup(hdr, pass)).toThrow(DecryptError);
  });
  it('rejects short passphrases and non-wmbak input', () => {
    expect(() => encryptBackup(Buffer.from('x'), 'short')).toThrow(/at least 12/);
    expect(() => decryptBackup(Buffer.from('PRAGMA defer_foreign_keys=TRUE;'), pass)).toThrow(DecryptError);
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
    expect(() => validateSetting('nope', 1)).toThrow(/unknown setting/);
    expect(validateSetting('game.defaultRules', DEFAULT_RULES)).toEqual(DEFAULT_RULES);
    expect(() => validateSetting('game.defaultRules', { ...DEFAULT_RULES, qsoAllowance: 0 })).toThrow(/qsoAllowance/);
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
  it('drops children before parents, unknown tables first', () => {
    const stmts = dropStatements(['players', 'qsos', 'games', 'd1_migrations', 'custom', 'game_results']);
    const order = stmts.map((s) => /"(.+)"/.exec(s)![1]);
    expect(order).toEqual(['custom', 'game_results', 'qsos', 'games', 'players', 'd1_migrations']);
  });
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
