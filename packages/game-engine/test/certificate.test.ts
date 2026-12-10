/** Certificate records (spec 016, ADR-0026). */
import { describe, expect, it } from 'vitest';
import { certificateRecord, parseCertificateRecord, type FleetMachine, type ShotRecord } from '../src/index.js';

const FLEET: FleetMachine[] = [
  { ordinal: 0, type: 'tank', name: 'Tank', length: 2, cells: [21, 22] },
  { ordinal: 1, type: 'command', name: 'Command Vehicle', length: 3, cells: [44, 54, 64] },
];

describe('certificateRecord', () => {
  it('keeps hit and miss squares once each, sorted, and destroyed machines oldest first', () => {
    const shots: ShotRecord = {
      s: [
        [9, 0, 100],
        [44, 1, 200],
        [3, 0, 300],
        [9, 0, 350],
        [21, 1, 400],
        [22, 1, 500],
      ],
      d: [[0, 500]],
    };
    const rec = certificateRecord(shots, FLEET);
    expect(rec.v).toBe(1);
    expect(rec.h).toEqual([21, 22, 44]);
    expect(rec.m).toEqual([3, 9]);
    expect(rec.d).toEqual([[0, 500]]);
  });

  it('counts a square as a hit if any shot there hit (armoured months hit the same square again)', () => {
    const rec = certificateRecord(
      {
        s: [
          [21, 1, 100],
          [21, 1, 200],
          [22, 1, 300],
        ],
        d: [],
      },
      FLEET,
    );
    expect(rec.h).toEqual([21, 22]);
    expect(rec.m).toEqual([]);
  });

  it('sorts destroyed machines by time even if recorded out of order', () => {
    const rec = certificateRecord(
      {
        s: [],
        d: [
          [1, 900],
          [0, 500],
        ],
      },
      FLEET,
    );
    expect(rec.d).toEqual([
      [0, 500],
      [1, 900],
    ]);
  });

  it('best shot: the contact that destroyed the first machine', () => {
    const shots: ShotRecord = {
      s: [
        [44, 1, 100],
        [21, 1, 200],
        [54, 1, 250],
        [22, 1, 300],
        [64, 1, 900],
      ],
      d: [
        [0, 300],
        [1, 900],
      ],
    };
    expect(certificateRecord(shots, FLEET).b).toEqual([300, 0, 22]);
  });

  it('best shot: in armoured months, the last hit on the machine at or before its destruction', () => {
    const shots: ShotRecord = {
      s: [
        [21, 1, 100],
        [22, 1, 200],
        [21, 1, 300],
        [22, 1, 400],
        [22, 1, 500],
      ],
      d: [[0, 400]],
    };
    expect(certificateRecord(shots, FLEET).b).toEqual([400, 0, 22]);
  });

  it('best shot: the first hit when no machine was destroyed, and none with no hits', () => {
    expect(
      certificateRecord(
        {
          s: [
            [9, 0, 50],
            [54, 1, 100],
            [21, 1, 200],
          ],
          d: [],
        },
        FLEET,
      ).b,
    ).toEqual([100, -1, 54]);
    expect(certificateRecord({ s: [[9, 0, 50]], d: [] }, FLEET).b).toBeUndefined();
    expect(certificateRecord({ s: [], d: [] }, FLEET)).toEqual({ v: 1, h: [], m: [], d: [] });
  });

  it('best shot: a machine credited with no own hit on it (shared months) falls back to the first hit', () => {
    // Destroyed at 300 but this player's shots on it are not in the record: first hit instead.
    expect(certificateRecord({ s: [[44, 1, 100]], d: [[0, 300]] }, FLEET).b).toEqual([100, -1, 44]);
  });

  it('keeps no time other than destructions and the best shot', () => {
    const rec = certificateRecord(
      {
        s: [
          [9, 0, 111],
          [21, 1, 222],
          [22, 1, 333],
          [3, 0, 444],
        ],
        d: [[0, 333]],
      },
      FLEET,
    );
    const json = JSON.stringify(rec);
    expect(json).not.toContain('111');
    expect(json).not.toContain('222');
    expect(json).not.toContain('444');
  });
});

describe('parseCertificateRecord', () => {
  it('reads a stored record and treats anything malformed or of another version as none', () => {
    const rec = certificateRecord({ s: [[21, 1, 100]], d: [] }, FLEET);
    expect(parseCertificateRecord(JSON.stringify(rec))).toEqual(rec);
    expect(parseCertificateRecord(null)).toBeNull();
    expect(parseCertificateRecord('{broken')).toBeNull();
    expect(parseCertificateRecord('{"v":2,"h":[],"m":[],"d":[]}')).toBeNull();
    expect(parseCertificateRecord('{"v":1,"h":1}')).toBeNull();
  });
});
