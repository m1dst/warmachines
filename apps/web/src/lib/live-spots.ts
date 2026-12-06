/**
 * Live on-air activity in the player's own browser (ADR-0017). The browser subscribes to the
 * public PSKReporter MQTT feed over a WebSocket, only for the board's squares, and keeps a rolling
 * 15-minute window of which stations were heard transmitting from each square. Nothing goes through
 * our Worker, and nothing is stored beyond the page.
 *
 * The feed's topic is `pskr/filter/v2/<band>/<mode>/<sendercall>/<receivercall>/<senderlocator4>/
 * <receiverlocator4>/<sendercountry>/<receivercountry>`; its payload is JSON with `sc` (sender call),
 * `sl` (sender locator), `b` (band), `md` (mode) and `t` (Unix seconds), among others.
 *
 * A tiny MQTT 3.1.1 subscriber is written here instead of adding a client library: it only needs
 * CONNECT, SUBSCRIBE, PINGREQ and incoming PUBLISH (QoS 0).
 */
import { isBandAllowed, isModeAllowed, type GameRules } from '@war-machines/shared';

export const LIVE_FEED_URL = 'wss://mqtt.pskreporter.info:1886/mqtt';
export const LIVE_WINDOW_MS = 15 * 60_000;
const KEEPALIVE_S = 60;
const PING_MS = 45_000;
const RETRY_MIN_MS = 5_000;
const RETRY_MAX_MS = 5 * 60_000;
/** A connection with no traffic at all for this long is treated as dead and reopened. */
const SILENCE_MS = 150_000;
/** Most recently heard stations kept per square for the details panel. */
const RECENT_PER_SQUARE = 8;

// ---- MQTT 3.1.1 packets -------------------------------------------------------------------------

const enc = new TextEncoder();
const dec = new TextDecoder();

function mqttString(s: string): Uint8Array {
  const b = enc.encode(s);
  const out = new Uint8Array(b.length + 2);
  out[0] = b.length >> 8;
  out[1] = b.length & 255;
  out.set(b, 2);
  return out;
}

function remainingLength(n: number): number[] {
  const out: number[] = [];
  do {
    let d = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) d |= 128;
    out.push(d);
  } while (n > 0);
  return out;
}

function packet(header: number, parts: Uint8Array[]): Uint8Array {
  const len = parts.reduce((n, p) => n + p.length, 0);
  const head = [header, ...remainingLength(len)];
  const out = new Uint8Array(head.length + len);
  out.set(head, 0);
  let at = head.length;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export function encodeConnect(clientId: string, keepAliveSeconds = KEEPALIVE_S): Uint8Array {
  // Protocol "MQTT", level 4 (3.1.1), flags: clean session, keep-alive.
  return packet(0x10, [mqttString('MQTT'), new Uint8Array([4, 0x02, keepAliveSeconds >> 8, keepAliveSeconds & 255]), mqttString(clientId)]);
}

export function encodeSubscribe(packetId: number, topics: readonly string[]): Uint8Array {
  return packet(0x82, [new Uint8Array([packetId >> 8, packetId & 255]), ...topics.flatMap((t) => [mqttString(t), new Uint8Array([0])])]);
}

export const PINGREQ = new Uint8Array([0xc0, 0]);
export const DISCONNECT = new Uint8Array([0xe0, 0]);

export interface MqttPacket {
  type: number;
  flags: number;
  body: Uint8Array;
}

/** Splits a byte stream into MQTT packets (a WebSocket message may hold several, or part of one). */
export class PacketReader {
  private buf = new Uint8Array(0);

  push(chunk: Uint8Array): MqttPacket[] {
    const joined = new Uint8Array(this.buf.length + chunk.length);
    joined.set(this.buf, 0);
    joined.set(chunk, this.buf.length);
    this.buf = joined;
    const out: MqttPacket[] = [];
    for (;;) {
      if (this.buf.length < 2) break;
      let i = 1;
      let mul = 1;
      let len = 0;
      let d: number;
      let complete = true;
      do {
        if (i >= this.buf.length || i > 4) {
          complete = false;
          break;
        }
        d = this.buf[i++]!;
        len += (d & 127) * mul;
        mul *= 128;
      } while (d & 128);
      if (!complete || this.buf.length < i + len) break;
      out.push({ type: this.buf[0]! >> 4, flags: this.buf[0]! & 15, body: this.buf.slice(i, i + len) });
      this.buf = this.buf.slice(i + len);
    }
    return out;
  }
}

export function decodePublish(p: MqttPacket): { topic: string; payload: string } | null {
  if (p.type !== 3 || p.body.length < 2) return null;
  const tl = (p.body[0]! << 8) | p.body[1]!;
  const qos = (p.flags >> 1) & 3;
  const start = 2 + tl + (qos > 0 ? 2 : 0);
  if (start > p.body.length) return null;
  return { topic: dec.decode(p.body.subarray(2, 2 + tl)), payload: dec.decode(p.body.subarray(start)) };
}

// ---- Spots --------------------------------------------------------------------------------------

export interface Spot {
  callsign: string;
  /** 4-character square the station transmitted from. */
  square: string;
  band: string;
  mode: string;
  /** When it was heard (ms since epoch). */
  at: number;
}

export interface CountingFilter {
  modes?: GameRules['modes'];
  bands?: GameRules['bands'];
}

/** One subscription per square; narrowed to a band when the month counts only one band. */
export function liveTopics(squares: readonly string[], filter: CountingFilter): string[] {
  const band = Array.isArray(filter.bands) && filter.bands.length === 1 ? filter.bands[0]! : '+';
  return squares.map((sq) => `pskr/filter/v2/${band}/+/+/+/${sq}/#`);
}

/**
 * Beacon (one-way) modes: stations sending them cannot be worked, so they never appear on the
 * heatmap, whatever the month's mode rule. Matched as prefixes (e.g. WSPR-15, FST4W-120).
 */
export const ONE_WAY_MODES: readonly string[] = ['WSPR', 'FST4W', 'PI4', 'OPERA'];

export function isOneWayMode(mode: string): boolean {
  return ONE_WAY_MODES.some((m) => mode === m || mode.startsWith(`${m}-`));
}

/** Parses a feed message into a spot, or null if malformed, off-board, a beacon, or not counting this month. */
export function parseSpot(payload: string, squares: ReadonlySet<string>, filter: CountingFilter, now: number): Spot | null {
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(payload) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (typeof m !== 'object' || m === null) return null;
  const callsign = typeof m.sc === 'string' ? m.sc.toUpperCase() : '';
  if (!/^[A-Z0-9/]{3,20}$/.test(callsign)) return null;
  const square = typeof m.sl === 'string' ? m.sl.slice(0, 4).toUpperCase() : '';
  if (!squares.has(square)) return null;
  const band = typeof m.b === 'string' ? m.b.toLowerCase().slice(0, 8) : '';
  const mode = typeof m.md === 'string' ? m.md.toUpperCase().slice(0, 12) : '';
  if (isOneWayMode(mode)) return null;
  if (filter.bands !== undefined && !isBandAllowed(filter, band)) return null;
  if (filter.modes !== undefined && !isModeAllowed(filter, mode)) return null;
  const t = typeof m.t === 'number' && Number.isFinite(m.t) ? m.t * 1000 : now;
  return { callsign, square, band, mode, at: Math.min(t, now) };
}

export interface SquareLive {
  stations: number;
  /** Most recently heard first. */
  recent: Spot[];
}

/** Rolling window: the latest spot per station per square, dropped after 15 minutes. */
export class SpotWindow {
  private bySquare = new Map<string, Map<string, Spot>>();

  add(s: Spot, now: number): void {
    if (now - s.at > LIVE_WINDOW_MS) return;
    let calls = this.bySquare.get(s.square);
    if (!calls) this.bySquare.set(s.square, (calls = new Map()));
    const prev = calls.get(s.callsign);
    if (!prev || s.at >= prev.at) calls.set(s.callsign, s);
  }

  prune(now: number): void {
    for (const [sq, calls] of this.bySquare) {
      for (const [call, s] of calls) if (now - s.at > LIVE_WINDOW_MS) calls.delete(call);
      if (calls.size === 0) this.bySquare.delete(sq);
    }
  }

  clear(): void {
    this.bySquare.clear();
  }

  summary(now: number): Map<string, SquareLive> {
    this.prune(now);
    const out = new Map<string, SquareLive>();
    for (const [sq, calls] of this.bySquare) {
      const recent = [...calls.values()].sort((a, b) => b.at - a.at).slice(0, RECENT_PER_SQUARE);
      out.set(sq, { stations: calls.size, recent });
    }
    return out;
  }
}

/** Heat level 0 to 5 for a station count; the legend shows the same bands. */
export const HEAT_LEVELS: readonly { min: number; label: string }[] = [
  { min: 1, label: '1' },
  { min: 2, label: '2-4' },
  { min: 5, label: '5-14' },
  { min: 15, label: '15-39' },
  { min: 40, label: '40+' },
];

export function heatLevel(stations: number): number {
  let level = 0;
  HEAT_LEVELS.forEach((l, i) => {
    if (stations >= l.min) level = i + 1;
  });
  return level;
}

// ---- Connection ---------------------------------------------------------------------------------

export type LiveStatus = 'off' | 'connecting' | 'live' | 'retrying' | 'paused';

export interface LiveSnapshot {
  status: LiveStatus;
  /** When listening started (ms), or null. Kept across pauses; reset when the feed restarts. */
  since: number | null;
  /**
   * The most recent stretch with nothing heard (page hidden, or the feed unreachable) once listening
   * has resumed. Overlapping gaps inside one window merge, so `from` is the earliest still relevant.
   */
  gap: LiveGap | null;
  /** When the next reconnect is due (ms), while retrying. */
  retryAt: number | null;
  squares: Map<string, SquareLive>;
}

export interface LiveGap {
  from: number;
  to: number;
  reason: 'hidden' | 'dropped';
}

type SocketCtor = new (url: string, protocols?: string | string[]) => WebSocket;

/**
 * One feed for the whole page, shared by every board that shows it, so moving between pages keeps
 * the window. Boards `attach` with the squares and filter they want; the feed restarts (and clears
 * the window) only when those change. With nobody attached it disconnects after a short grace.
 */
export class LiveFeed {
  private socket: WebSocket | null = null;
  private reader = new PacketReader();
  private window = new SpotWindow();
  private squares: string[] = [];
  private squareSet = new Set<string>();
  private filter: CountingFilter = {};
  private key = '';
  private users = 0;
  private wanted = false;
  private hidden = false;
  private failures = 0;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private pinger: ReturnType<typeof setInterval> | null = null;
  private lastTraffic = 0;
  private listeners = new Set<() => void>();
  private snapshot: LiveSnapshot = { status: 'off', since: null, gap: null, retryAt: null, squares: new Map() };
  /** When listening last stopped while wanted, and why; null while listening. */
  private lost: { at: number; reason: LiveGap['reason'] } | null = null;
  private refresher: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly url = LIVE_FEED_URL,
    private readonly Socket: SocketCtor | undefined = typeof WebSocket === 'undefined' ? undefined : WebSocket,
    private readonly now: () => number = Date.now,
  ) {}

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): LiveSnapshot => this.snapshot;

  /** Starts (or reconfigures) the feed for a board; returns the detach function. */
  attach(squares: readonly string[], filter: CountingFilter): () => void {
    const key = JSON.stringify([squares, filter.bands ?? 'all', filter.modes ?? 'all']);
    this.users++;
    this.wanted = true;
    if (key !== this.key) {
      this.key = key;
      this.squares = [...squares];
      this.squareSet = new Set(squares);
      this.filter = filter;
      this.window.clear();
      this.close();
      this.failures = 0;
      this.lost = null;
      this.publish({ status: 'connecting', since: null, gap: null, retryAt: null });
      this.open();
    } else if (!this.socket && !this.hidden && this.snapshot.status !== 'retrying') this.open();
    if (!this.refresher) this.refresher = setInterval(() => this.publish({}), 2_000);
    return () => {
      this.users--;
      if (this.users > 0) return;
      this.later(() => {
        if (this.users === 0) this.stop();
      }, 30_000);
    };
  }

  /** Pauses while the page is hidden (no data used), resumes when it is shown again. */
  setHidden(hidden: boolean): void {
    if (hidden === this.hidden) return;
    this.hidden = hidden;
    if (!this.wanted) return;
    if (hidden) {
      this.markLost('hidden');
      this.close();
      this.publish({ status: 'paused', retryAt: null });
    } else {
      this.publish({ status: 'connecting' });
      this.open();
    }
  }

  /** Stops at once if no board is attached (the viewer switched it off). */
  stopIfIdle(): void {
    if (this.users === 0) this.stop();
  }

  stop(): void {
    this.wanted = false;
    this.key = '';
    this.close();
    this.window.clear();
    this.lost = null;
    if (this.refresher) clearInterval(this.refresher);
    this.refresher = null;
    this.publish({ status: 'off', since: null, gap: null, retryAt: null });
  }

  private later(fn: () => void, ms: number): void {
    const t = setTimeout(() => {
      this.timers = this.timers.filter((x) => x !== t);
      fn();
    }, ms);
    this.timers.push(t);
  }

  private publish(change: Partial<LiveSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...change, squares: this.window.summary(this.now()) };
    for (const fn of this.listeners) fn();
  }

  private open(): void {
    if (!this.Socket || !this.wanted || this.hidden || this.socket) return;
    let ws: WebSocket;
    try {
      ws = new this.Socket(this.url, ['mqtt']);
    } catch {
      this.retry();
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.socket = ws;
    this.reader = new PacketReader();
    ws.onopen = () => {
      this.lastTraffic = this.now();
      ws.send(encodeConnect(`wm-${Math.random().toString(36).slice(2, 10)}`));
      ws.send(encodeSubscribe(1, liveTopics(this.squares, this.filter)));
      this.pinger = setInterval(() => {
        if (this.now() - this.lastTraffic > SILENCE_MS) {
          this.close();
          this.retry();
          return;
        }
        try {
          ws.send(PINGREQ);
        } catch {
          /* closing */
        }
      }, PING_MS);
    };
    ws.onmessage = (ev: MessageEvent) => {
      if (this.socket !== ws || !(ev.data instanceof ArrayBuffer)) return;
      this.lastTraffic = this.now();
      for (const p of this.reader.push(new Uint8Array(ev.data))) {
        if (p.type === 2) {
          // CONNACK: return code 0 is accepted.
          if (p.body[1] !== 0) {
            this.close();
            this.retry();
            return;
          }
          this.failures = 0;
          this.publish({ status: 'live', since: this.snapshot.since ?? this.now(), gap: this.resumedGap(), retryAt: null });
        } else if (p.type === 3) {
          const msg = decodePublish(p);
          const spot = msg ? parseSpot(msg.payload, this.squareSet, this.filter, this.now()) : null;
          if (spot) this.window.add(spot, this.now());
        }
      }
    };
    ws.onclose = () => {
      if (this.socket !== ws) return;
      this.close();
      this.retry();
    };
    ws.onerror = () => {
      /* onclose follows */
    };
  }

  /** Notes when listening stopped, if it was live (a later stop inside the same gap keeps the start). */
  private markLost(reason: LiveGap['reason']): void {
    if (this.snapshot.status === 'live') this.lost = { at: this.now(), reason };
    else if (this.lost) this.lost.reason = reason;
  }

  /** The gap to show once live again: the one just ended, merged with an earlier one still in the window. */
  private resumedGap(): LiveGap | null {
    const prev = this.snapshot.gap;
    const now = this.now();
    const lost = this.lost;
    this.lost = null;
    if (!lost) return prev;
    const from = prev && now - prev.to < LIVE_WINDOW_MS ? prev.from : lost.at;
    return { from, to: now, reason: lost.reason };
  }

  private retry(): void {
    if (!this.wanted || this.hidden) return;
    this.markLost('dropped');
    this.failures++;
    const delay = Math.min(RETRY_MAX_MS, RETRY_MIN_MS * 2 ** Math.min(this.failures - 1, 6));
    this.publish({ status: 'retrying', retryAt: this.now() + delay });
    this.later(() => {
      if (this.snapshot.status === 'retrying') {
        this.publish({ status: 'connecting' });
        this.open();
      }
    }, delay);
  }

  private close(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    if (this.pinger) clearInterval(this.pinger);
    this.pinger = null;
    const ws = this.socket;
    this.socket = null;
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      try {
        if (ws.readyState === 1) ws.send(DISCONNECT);
        ws.close();
      } catch {
        /* already closed */
      }
    }
  }
}

export const liveFeed = new LiveFeed();

// ---- Viewer preference --------------------------------------------------------------------------

const PREF_KEY = 'wm.liveActivity.v1';

export function liveActivityPreferred(): boolean {
  try {
    return globalThis.localStorage?.getItem(PREF_KEY) === '1';
  } catch {
    return false;
  }
}

export function setLiveActivityPreferred(on: boolean): void {
  try {
    if (on) globalThis.localStorage?.setItem(PREF_KEY, '1');
    else globalThis.localStorage?.removeItem(PREF_KEY);
  } catch {
    /* storage unavailable: the choice lasts for this page only */
  }
}
