/** Live PSKReporter feed in the browser (ADR-0017): MQTT framing, spot filtering, rolling window. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expandModeChoice } from '@war-machines/shared';
import {
  LIVE_WINDOW_MS,
  LiveFeed,
  PacketReader,
  SpotWindow,
  decodePublish,
  encodeConnect,
  encodeSubscribe,
  heatLevel,
  liveTopics,
  parseSpot,
  type Spot,
} from './live-spots.js';
import { listeningNote } from '../components/LiveActivity.js';

const enc = new TextEncoder();

function publishPacket(topic: string, payload: string): Uint8Array {
  const t = enc.encode(topic);
  const p = enc.encode(payload);
  const body = new Uint8Array(2 + t.length + p.length);
  body[0] = t.length >> 8;
  body[1] = t.length & 255;
  body.set(t, 2);
  body.set(p, 2 + t.length);
  const len: number[] = [];
  let n = body.length;
  do {
    let d = n % 128;
    n = Math.floor(n / 128);
    if (n) d |= 128;
    len.push(d);
  } while (n);
  return new Uint8Array([0x30, ...len, ...body]);
}

const NOW = Date.UTC(2026, 10, 27, 20, 0, 0);
const SQUARES = new Set(['JO31', 'JN58']);
const spotJson = (o: Record<string, unknown> = {}) =>
  JSON.stringify({ sc: 'DL1ABC', sl: 'JO31ab', b: '20m', md: 'FT8', t: NOW / 1000 - 60, rc: 'G4XYZ', rl: 'IO91', ...o });

describe('MQTT framing', () => {
  it('encodes CONNECT for MQTT 3.1.1 with a clean session', () => {
    const p = encodeConnect('wm-test', 60);
    expect(p[0]).toBe(0x10);
    expect(p[1]).toBe(p.length - 2);
    expect(new TextDecoder().decode(p.subarray(4, 8))).toBe('MQTT');
    expect([...p.subarray(8, 12)]).toEqual([4, 0x02, 0, 60]);
  });

  it('encodes SUBSCRIBE with every topic at QoS 0 and a multi-byte length', () => {
    const topics = liveTopics(
      Array.from({ length: 100 }, (_, i) => `JO${String(i).padStart(2, '0')}`),
      {},
    );
    const p = encodeSubscribe(1, topics);
    expect(p[0]).toBe(0x82);
    const reader = new PacketReader();
    const [pkt] = reader.push(p);
    expect(pkt!.type).toBe(8);
    expect(pkt!.body.length).toBe(2 + topics.reduce((n, t) => n + 2 + t.length + 1, 0));
  });

  it('reassembles packets split across, and packed into, WebSocket messages', () => {
    const a = publishPacket('pskr/filter/v2/20m/FT8/DL1ABC/G4XYZ/JO31/IO91/230/223', spotJson());
    const b = publishPacket('t', 'x'.repeat(300));
    const all = new Uint8Array([...a, ...b, 0x20, 2, 0, 0]);
    const reader = new PacketReader();
    const got = [...reader.push(all.subarray(0, 7)), ...reader.push(all.subarray(7, a.length + 3)), ...reader.push(all.subarray(a.length + 3))];
    expect(got.map((p) => p.type)).toEqual([3, 3, 2]);
    expect(decodePublish(got[0]!)).toEqual({ topic: 'pskr/filter/v2/20m/FT8/DL1ABC/G4XYZ/JO31/IO91/230/223', payload: spotJson() });
    expect(decodePublish(got[1]!)!.payload).toHaveLength(300);
  });
});

describe('topics and spots', () => {
  it('subscribes per square, narrowing the band only when one band counts', () => {
    expect(liveTopics(['JO31'], {})).toEqual(['pskr/filter/v2/+/+/+/+/JO31/#']);
    expect(liveTopics(['JO31'], { bands: ['20m'] })).toEqual(['pskr/filter/v2/20m/+/+/+/JO31/#']);
    expect(liveTopics(['JO31'], { bands: ['20m', '40m'] })).toEqual(['pskr/filter/v2/+/+/+/+/JO31/#']);
  });

  it('parses a spot from the sender square, clamping future times', () => {
    expect(parseSpot(spotJson(), SQUARES, {}, NOW)).toEqual({ callsign: 'DL1ABC', square: 'JO31', band: '20m', mode: 'FT8', at: NOW - 60_000 });
    expect(parseSpot(spotJson({ t: NOW / 1000 + 600 }), SQUARES, {}, NOW)!.at).toBe(NOW);
  });

  it('drops malformed, off-board and non-counting spots', () => {
    expect(parseSpot('not json', SQUARES, {}, NOW)).toBeNull();
    expect(parseSpot(spotJson({ sc: '<script>' }), SQUARES, {}, NOW)).toBeNull();
    expect(parseSpot(spotJson({ sl: 'IO91wm' }), SQUARES, {}, NOW)).toBeNull();
    expect(parseSpot(spotJson({ sl: 42 }), SQUARES, {}, NOW)).toBeNull();
    expect(parseSpot(spotJson({ b: '40m' }), SQUARES, { bands: ['20m'] }, NOW)).toBeNull();
    expect(parseSpot(spotJson({ md: 'WSPR' }), SQUARES, { modes: ['FT8', 'FT4'] }, NOW)).toBeNull();
    expect(parseSpot(spotJson({ md: 'JS8' }), SQUARES, { modes: 'all' }, NOW)).not.toBeNull();
  });

  it('never counts beacon (one-way) modes, even when every mode counts', () => {
    for (const md of ['WSPR', 'wspr', 'FST4W', 'FST4W-120', 'PI4', 'OPERA']) expect(parseSpot(spotJson({ md }), SQUARES, { modes: 'all' }, NOW), md).toBeNull();
    for (const md of ['FT8', 'FT4', 'FST4', 'Q65-60A', 'CW', 'WSPRX']) expect(parseSpot(spotJson({ md }), SQUARES, { modes: 'all' }, NOW), md).not.toBeNull();
  });
});

describe('rolling window', () => {
  const s = (callsign: string, square: string, minsAgo: number): Spot => ({ callsign, square, band: '20m', mode: 'FT8', at: NOW - minsAgo * 60_000 });

  it('counts distinct stations per square and lists the most recent first', () => {
    const w = new SpotWindow();
    w.add(s('DL1ABC', 'JO31', 10), NOW);
    w.add(s('DL1ABC', 'JO31', 2), NOW);
    w.add(s('DL2XYZ', 'JO31', 5), NOW);
    w.add(s('OE1AAA', 'JN58', 1), NOW);
    const sum = w.summary(NOW);
    expect(sum.get('JO31')).toMatchObject({ stations: 2 });
    expect(sum.get('JO31')!.recent.map((r) => r.callsign)).toEqual(['DL1ABC', 'DL2XYZ']);
    expect(sum.get('JN58')!.stations).toBe(1);
  });

  it('forgets stations not heard for 15 minutes', () => {
    const w = new SpotWindow();
    w.add(s('DL1ABC', 'JO31', 14), NOW);
    w.add(s('DL2XYZ', 'JO31', 16), NOW);
    expect(w.summary(NOW).get('JO31')!.stations).toBe(1);
    expect(w.summary(NOW + 2 * 60_000).has('JO31')).toBe(false);
    expect(LIVE_WINDOW_MS).toBe(15 * 60_000);
  });

  it('maps counts to heat levels matching the legend', () => {
    expect([0, 1, 2, 4, 5, 14, 15, 39, 40, 500].map(heatLevel)).toEqual([0, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  });
});

class FakeSocket {
  static last: FakeSocket | null = null;
  readyState = 0;
  binaryType = 'blob';
  sent: Uint8Array[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: ArrayBuffer }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(
    public url: string,
    public protocols?: string | string[],
  ) {
    FakeSocket.last = this;
  }
  send(d: Uint8Array) {
    this.sent.push(d);
  }
  close() {
    this.closed = true;
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  receive(bytes: Uint8Array) {
    const copy = new Uint8Array(bytes);
    this.onmessage?.({ data: copy.buffer });
  }
}

describe('LiveFeed', () => {
  afterEach(() => {
    vi.useRealTimers();
    FakeSocket.last = null;
  });

  it('connects, subscribes to the board squares and fills the window from PUBLISH messages', () => {
    vi.useFakeTimers();
    const feed = new LiveFeed('wss://example.test/mqtt', FakeSocket as unknown as typeof WebSocket, () => NOW);
    const detach = feed.attach(['JO31', 'JN58'], { modes: 'all', bands: ['20m'] });
    const ws = FakeSocket.last!;
    expect(ws.url).toBe('wss://example.test/mqtt');
    expect(ws.protocols).toEqual(['mqtt']);
    expect(feed.getSnapshot().status).toBe('connecting');
    ws.open();
    expect(ws.sent.map((p) => p[0])).toEqual([0x10, 0x82]);
    expect(new TextDecoder().decode(ws.sent[1])).toContain('pskr/filter/v2/20m/+/+/+/JN58/#');
    ws.receive(new Uint8Array([0x20, 2, 0, 0]));
    expect(feed.getSnapshot()).toMatchObject({ status: 'live', since: NOW });
    ws.receive(publishPacket('x', spotJson()));
    ws.receive(publishPacket('x', spotJson({ sc: 'DL9OFF', b: '40m' })));
    vi.advanceTimersByTime(2_000);
    expect(feed.getSnapshot().squares.get('JO31')).toMatchObject({ stations: 1 });
    detach();
    feed.stop();
    expect(ws.closed).toBe(true);
    expect(feed.getSnapshot().status).toBe('off');
  });

  it('retries with back-off after the connection drops, and pauses while hidden', () => {
    vi.useFakeTimers();
    const feed = new LiveFeed('wss://example.test/mqtt', FakeSocket as unknown as typeof WebSocket, () => NOW);
    feed.attach(['JO31'], {});
    const first = FakeSocket.last!;
    first.onclose?.();
    expect(feed.getSnapshot()).toMatchObject({ status: 'retrying', retryAt: NOW + 5_000 });
    vi.advanceTimersByTime(5_000);
    expect(FakeSocket.last).not.toBe(first);
    const second = FakeSocket.last!;
    feed.setHidden(true);
    expect(second.closed).toBe(true);
    expect(feed.getSnapshot().status).toBe('paused');
    feed.setHidden(false);
    expect(FakeSocket.last).not.toBe(second);
    expect(feed.getSnapshot().status).toBe('connecting');
    feed.stop();
  });

  it('keeps the listening start across a hidden tab and reports the gap', () => {
    vi.useFakeTimers();
    let clock = NOW;
    const feed = new LiveFeed('wss://example.test/mqtt', FakeSocket as unknown as typeof WebSocket, () => clock);
    const connack = () => {
      FakeSocket.last!.open();
      FakeSocket.last!.receive(new Uint8Array([0x20, 2, 0, 0]));
    };
    feed.attach(['JO31'], {});
    connack();
    FakeSocket.last!.receive(publishPacket('x', spotJson()));
    clock = NOW + 60_000;
    feed.setHidden(true);
    clock = NOW + 3 * 60_000;
    feed.setHidden(false);
    expect(feed.getSnapshot()).toMatchObject({ status: 'connecting', since: NOW });
    connack();
    const snap = feed.getSnapshot();
    expect(snap).toMatchObject({ status: 'live', since: NOW, gap: { from: NOW + 60_000, to: NOW + 3 * 60_000, reason: 'hidden' } });
    // Spots heard before the pause are still counted.
    expect(snap.squares.get('JO31')).toMatchObject({ stations: 1 });

    // A second pause inside the same window widens the gap rather than replacing it.
    clock = NOW + 5 * 60_000;
    feed.setHidden(true);
    clock = NOW + 6 * 60_000;
    feed.setHidden(false);
    connack();
    expect(feed.getSnapshot().gap).toEqual({ from: NOW + 60_000, to: NOW + 6 * 60_000, reason: 'hidden' });

    // Changing the squares restarts the feed: a new start time and no gap.
    clock = NOW + 7 * 60_000;
    feed.attach(['JO32'], {});
    connack();
    expect(feed.getSnapshot()).toMatchObject({ since: NOW + 7 * 60_000, gap: null });
    feed.stop();
  });

  it('records a gap when a live connection drops and comes back', () => {
    vi.useFakeTimers();
    let clock = NOW;
    const feed = new LiveFeed('wss://example.test/mqtt', FakeSocket as unknown as typeof WebSocket, () => clock);
    feed.attach(['JO31'], {});
    FakeSocket.last!.open();
    FakeSocket.last!.receive(new Uint8Array([0x20, 2, 0, 0]));
    clock = NOW + 60_000;
    FakeSocket.last!.onclose?.();
    clock = NOW + 65_000;
    vi.advanceTimersByTime(5_000);
    FakeSocket.last!.open();
    FakeSocket.last!.receive(new Uint8Array([0x20, 2, 0, 0]));
    expect(feed.getSnapshot()).toMatchObject({ since: NOW, gap: { from: NOW + 60_000, to: NOW + 65_000, reason: 'dropped' } });
    feed.stop();
  });

  it('treats a refused CONNACK as a failure', () => {
    vi.useFakeTimers();
    const feed = new LiveFeed('wss://example.test/mqtt', FakeSocket as unknown as typeof WebSocket, () => NOW);
    feed.attach(['JO31'], {});
    FakeSocket.last!.open();
    FakeSocket.last!.receive(new Uint8Array([0x20, 2, 0, 5]));
    expect(feed.getSnapshot().status).toBe('retrying');
    feed.stop();
  });
});

describe('listeningNote', () => {
  const min = 60_000;
  it('says how long it has been listening while the window fills', () => {
    expect(listeningNote({ since: NOW, gap: null }, NOW + 5 * min)).toBe(' Listening since 2026-11-27 20:00 UTC, so the picture fills in over 15 minutes.');
    expect(listeningNote({ since: NOW, gap: null }, NOW + 15 * min)).toBe('');
    expect(listeningNote({ since: null, gap: null }, NOW)).toBe('');
  });

  it('keeps the original start and names a gap until it ages out', () => {
    const snap = { since: NOW, gap: { from: NOW + min, to: NOW + 3 * min, reason: 'hidden' as const } };
    expect(listeningNote(snap, NOW + 4 * min)).toBe(
      ' Listening since 2026-11-27 20:00 UTC, but paused between 20:01 and 20:03 UTC while the page was hidden, so the picture is incomplete until 20:18 UTC.',
    );
    expect(listeningNote(snap, NOW + 18 * min)).toBe('');
    expect(listeningNote({ ...snap, gap: { ...snap.gap, reason: 'dropped' } }, NOW + 4 * min)).toContain(
      'but the feed was unreachable between 20:01 and 20:03 UTC',
    );
  });
});

describe('mode groups (spec 019)', () => {
  const kept = (filter: { modes: string[] }, md: string) => parseSpot(spotJson({ md }), SQUARES, filter, NOW) !== null;

  it("a phone month's filter keeps voice spots and drops the rest (FR-1910)", () => {
    const phone = { modes: expandModeChoice(['phone']).modes };
    for (const md of ['SSB', 'FM', 'DMR']) expect(kept(phone, md), md).toBe(true);
    for (const md of ['FT8', 'CW']) expect(kept(phone, md), md).toBe(false);
  });

  it("a digital month's filter keeps data modes and still drops beacon spots", () => {
    const digital = { modes: expandModeChoice(['digital']).modes };
    for (const md of ['FT8', 'FT4', 'JS8', 'RTTY']) expect(kept(digital, md), md).toBe(true);
    for (const md of ['WSPR', 'FST4W', 'SSB']) expect(kept(digital, md), md).toBe(false);
  });
});
