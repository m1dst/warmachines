import { useEffect, useRef, useState } from 'react';

const KEY = 'wm-ambient-sound';
const MASTER_GAIN = 0.12;

function readPref(): boolean {
  try {
    return window.localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

function writePref(on: boolean) {
  try {
    window.localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* storage unavailable: the choice just won't persist */
  }
}

function noiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

/** A noise burst from a random point in the shared noise buffer, so no two bursts sound alike. */
function noiseAt(ctx: AudioContext, noise: AudioBuffer, t: number, length: number): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.start(t, rand(0, Math.max(0, noise.duration - length)));
  src.stop(t + length);
  return src;
}

function filter(ctx: AudioContext, type: BiquadFilterType, frequency: number): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = frequency;
  return f;
}

/** A gain envelope: a fast rise to peak, then an exponential fall to silence over `decay` seconds. */
function envelope(ctx: AudioContext, t: number, peak: number, attack: number, decay: number): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  return g;
}

/**
 * One explosion, somewhere on the battlefield: a sharp crack, a boom whose brightness falls away, a
 * sub-bass drop, a long rolling tail and, when near, falling debris. Further away is quieter and duller.
 */
function explosion(ctx: AudioContext, out: AudioNode, noise: AudioBuffer, t: number) {
  const distance = Math.random(); // 0 close, 1 far
  const level = rand(0.6, 1) * (1 - distance * 0.55);
  const pan = ctx.createStereoPanner();
  pan.pan.value = rand(-0.8, 0.8);
  pan.connect(out);

  // The crack: a broadband burst that dulls within a fraction of a second.
  const crackLp = filter(ctx, 'lowpass', 7000 - distance * 5000);
  crackLp.frequency.setValueAtTime(7000 - distance * 5000, t);
  crackLp.frequency.exponentialRampToValueAtTime(400, t + 0.18);
  noiseAt(ctx, noise, t, 0.3)
    .connect(crackLp)
    .connect(envelope(ctx, t, level * (0.9 - distance * 0.6), 0.002, 0.2))
    .connect(pan);

  // The boom: filtered noise sweeping down from a roar to a low thud.
  const boomLp = filter(ctx, 'lowpass', 1200);
  boomLp.Q.value = 1.2;
  boomLp.frequency.setValueAtTime(1400 - distance * 800, t);
  boomLp.frequency.exponentialRampToValueAtTime(70, t + 1.6);
  noiseAt(ctx, noise, t, 3.2)
    .connect(boomLp)
    .connect(envelope(ctx, t, level * 1.4, 0.012, rand(2.2, 3)))
    .connect(pan);

  // The pressure wave: a sine dropping into the sub-bass.
  const osc = ctx.createOscillator();
  osc.frequency.setValueAtTime(rand(58, 75), t);
  osc.frequency.exponentialRampToValueAtTime(22, t + 1);
  osc.connect(envelope(ctx, t, level * 0.9, 0.008, 1.3)).connect(pan);
  osc.start(t);
  osc.stop(t + 1.4);

  // The tail: a long low rumble rolling around the landscape.
  noiseAt(ctx, noise, t + 0.1, 3.9)
    .connect(filter(ctx, 'lowpass', 110))
    .connect(envelope(ctx, t + 0.1, level * 0.7, 0.35, 3.4))
    .connect(pan);

  // Debris: small clatters falling back to earth, heard only when the blast is near.
  if (distance < 0.45) {
    const pieces = Math.round(rand(5, 12));
    for (let i = 0; i < pieces; i++) {
      const at = t + rand(0.35, 1.8);
      noiseAt(ctx, noise, at, 0.05)
        .connect(filter(ctx, 'bandpass', rand(1500, 4500)))
        .connect(envelope(ctx, at, level * rand(0.05, 0.15), 0.001, rand(0.015, 0.04)))
        .connect(pan);
    }
  }
}

/** An explosion now, or now and then a salvo of two or three in quick succession. */
function bombardment(ctx: AudioContext, out: AudioNode, noise: AudioBuffer) {
  const shots = Math.random() < 0.3 ? Math.round(rand(2, 3)) : 1;
  let t = ctx.currentTime + 0.05;
  for (let i = 0; i < shots; i++) {
    explosion(ctx, out, noise, t);
    t += rand(0.5, 1.4);
  }
}

/** A field snare: a rattle of snares (high noise) over a short drum-head tone. */
function snare(ctx: AudioContext, out: AudioNode, noise: AudioBuffer, t: number, velocity: number) {
  noiseAt(ctx, noise, t, 0.2)
    .connect(filter(ctx, 'highpass', 1400))
    .connect(envelope(ctx, t, velocity * 0.5, 0.001, 0.14))
    .connect(out);
  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(210, t);
  osc.frequency.exponentialRampToValueAtTime(165, t + 0.06);
  osc.connect(envelope(ctx, t, velocity * 0.45, 0.001, 0.08)).connect(out);
  osc.start(t);
  osc.stop(t + 0.1);
}

/** A marching bass drum: a deep, round thud. */
function bassDrum(ctx: AudioContext, out: AudioNode, t: number, velocity: number) {
  const osc = ctx.createOscillator();
  osc.frequency.setValueAtTime(95, t);
  osc.frequency.exponentialRampToValueAtTime(48, t + 0.25);
  osc.connect(envelope(ctx, t, velocity, 0.004, 0.45)).connect(out);
  osc.start(t);
  osc.stop(t + 0.5);
}

/*
 * A two-bar march cadence on a sixteenth-note grid: 'X' an accented stroke with a flam, 'x' a stroke,
 * 'r' a roll (two quick strokes), '.' a rest. The bass drum marks every beat.
 */
const CADENCE = ['X.xxX.xxX.x.xxxx', 'X..x..x.X.xxrrrX'];
const DRUM_BPM = 112;
const DRUM_BARS = 8;

/**
 * A column of drummers marching past: eight bars that fade in from the distance and away again.
 * Returns the drums' own gain, so switching off can silence strokes already scheduled.
 */
function drumsPassing(ctx: AudioContext, out: AudioNode, noise: AudioBuffer): GainNode {
  const step = 60 / DRUM_BPM / 4;
  const t0 = ctx.currentTime + 0.1;
  const length = DRUM_BARS * 16 * step;

  const bus = ctx.createGain();
  bus.gain.setValueAtTime(0.0001, t0);
  bus.gain.exponentialRampToValueAtTime(0.55, t0 + length * 0.4);
  bus.gain.setValueAtTime(0.55, t0 + length * 0.6);
  bus.gain.exponentialRampToValueAtTime(0.0001, t0 + length);
  const pan = ctx.createStereoPanner();
  // The column crosses from one side to the other.
  const from = Math.random() < 0.5 ? -0.7 : 0.7;
  pan.pan.setValueAtTime(from, t0);
  pan.pan.linearRampToValueAtTime(-from, t0 + length);
  // Heard across a field: soft at the top.
  bus
    .connect(filter(ctx, 'lowpass', 3200))
    .connect(pan)
    .connect(out);

  for (let bar = 0; bar < DRUM_BARS; bar++) {
    const pattern = CADENCE[bar % CADENCE.length]!;
    for (let i = 0; i < 16; i++) {
      const t = t0 + (bar * 16 + i) * step;
      const human = rand(-0.006, 0.006);
      if (i % 4 === 0) bassDrum(ctx, bus, t, i === 0 ? 1 : 0.8);
      const c = pattern[i];
      if (c === 'X') {
        snare(ctx, bus, noise, t - 0.025, 0.35); // the flam's grace note
        snare(ctx, bus, noise, t + human, 1);
      } else if (c === 'x') snare(ctx, bus, noise, t + human, rand(0.55, 0.7));
      else if (c === 'r') {
        snare(ctx, bus, noise, t, 0.6);
        snare(ctx, bus, noise, t + step / 2, 0.65);
      }
    }
  }
  return bus;
}

/** The two kinds of machine gun heard: a heavy one (slower, deeper) and a light one (faster, sharper). */
const GUNS = [
  { roundsPerSecond: 8, crack: 1800, body: 240, decay: 0.09 },
  { roundsPerSecond: 13, crack: 3200, body: 380, decay: 0.06 },
];

/** One shot: a crack and a short thump of body. */
function shot(ctx: AudioContext, out: AudioNode, noise: AudioBuffer, t: number, gun: (typeof GUNS)[number], level: number) {
  noiseAt(ctx, noise, t, 0.08)
    .connect(filter(ctx, 'bandpass', gun.crack * rand(0.9, 1.1)))
    .connect(envelope(ctx, t, level, 0.001, gun.decay * 0.6))
    .connect(out);
  noiseAt(ctx, noise, t, 0.15)
    .connect(filter(ctx, 'lowpass', gun.body))
    .connect(envelope(ctx, t, level * 1.3, 0.002, gun.decay * 1.4))
    .connect(out);
}

/** One burst from one gun, somewhere on the battlefield, with its echo off the landscape. */
function burst(ctx: AudioContext, out: AudioNode, noise: AudioBuffer, t: number): number {
  const gun = GUNS[Math.floor(Math.random() * GUNS.length)]!;
  const distance = rand(0.3, 1);
  const pan = ctx.createStereoPanner();
  pan.pan.value = rand(-0.9, 0.9);
  // Further away is duller.
  const air = filter(ctx, 'lowpass', 6000 - distance * 4500);
  air.connect(pan).connect(out);
  // The echo: a delayed, fading repeat.
  const echo = ctx.createDelay(1);
  echo.delayTime.value = rand(0.15, 0.4);
  const feedback = ctx.createGain();
  feedback.gain.value = 0.3;
  const echoLevel = ctx.createGain();
  echoLevel.gain.value = 0.35;
  air.connect(echo);
  echo.connect(feedback).connect(echo);
  echo.connect(echoLevel).connect(pan);

  const rounds = Math.random() < 0.2 ? Math.round(rand(10, 14)) : Math.round(rand(3, 8));
  const gap = 1 / gun.roundsPerSecond;
  const level = 0.5 * (1.1 - distance);
  for (let i = 0; i < rounds; i++) {
    shot(ctx, air, noise, t + i * gap + rand(-0.006, 0.006), gun, level * rand(0.8, 1));
  }
  // The echo loop never ends by itself: take it apart once it has died away.
  const end = t + rounds * gap;
  window.setTimeout(
    () => {
      echo.disconnect();
      feedback.disconnect();
    },
    (end - ctx.currentTime + 4) * 1000,
  );
  return end;
}

/** Machine-gun fire: a burst, sometimes another from the same gun, sometimes an answer from elsewhere. */
function gunfire(ctx: AudioContext, out: AudioNode, noise: AudioBuffer): GainNode {
  const bus = ctx.createGain();
  bus.gain.value = 1;
  bus.connect(out);
  let t = burst(ctx, bus, noise, ctx.currentTime + 0.05);
  const more = Math.random();
  if (more < 0.5) t = burst(ctx, bus, noise, t + rand(0.3, 1.2));
  if (more < 0.25) burst(ctx, bus, noise, t + rand(0.5, 2));
  return bus;
}

/** Vowel formants (first and second, in hertz): enough to make a buzz sound like speech. */
const VOWELS: [number, number][] = [
  [730, 1090],
  [530, 1840],
  [270, 2290],
  [570, 840],
  [300, 870],
  [660, 1700],
];

/** A soft clipping curve: the overdriven sound of a small radio speaker. */
function clipCurve(): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(256 * 4));
  for (let i = 0; i < 256; i++) curve[i] = Math.tanh(((i / 255) * 2 - 1) * 3);
  return curve;
}

/**
 * One transmission on a field radio: a key-up click, static, a voice too distorted to make out the
 * words, then a squelch tail. `pitch` sets the speaker's voice. Returns the time it ends.
 */
function transmission(ctx: AudioContext, out: AudioNode, noise: AudioBuffer, t: number, pitch: number): number {
  // The radio: a narrow, tinny band, overdriven.
  const radioIn = filter(ctx, 'highpass', 450);
  const shaper = ctx.createWaveShaper();
  shaper.curve = clipCurve();
  const radio = ctx.createGain();
  radio.gain.value = 0.45;
  radioIn
    .connect(filter(ctx, 'lowpass', 2700))
    .connect(shaper)
    .connect(radio)
    .connect(out);

  // Key-up click.
  noiseAt(ctx, noise, t, 0.04)
    .connect(envelope(ctx, t, 0.6, 0.001, 0.03))
    .connect(radioIn);

  // The voice: a buzzing source through two formant filters, shaped into syllables and words.
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(pitch, t);
  const f1 = filter(ctx, 'bandpass', 600);
  f1.Q.value = 5;
  const f2 = filter(ctx, 'bandpass', 1500);
  f2.Q.value = 7;
  const voice = ctx.createGain();
  voice.gain.setValueAtTime(0.0001, t);
  osc.connect(f1).connect(voice);
  osc.connect(f2).connect(voice);
  voice.connect(radioIn);

  let at = t + 0.15;
  const words = Math.round(rand(3, 9));
  for (let w = 0; w < words; w++) {
    const syllables = Math.round(rand(1, 3));
    for (let s = 0; s < syllables; s++) {
      const dur = rand(0.07, 0.17);
      const [v1, v2] = VOWELS[Math.floor(Math.random() * VOWELS.length)]!;
      f1.frequency.setTargetAtTime(v1, at, 0.02);
      f2.frequency.setTargetAtTime(v2, at, 0.02);
      // Speech rises and falls, and drops at the end of the phrase.
      const fall = w === words - 1 ? 0.85 : 1;
      osc.frequency.setTargetAtTime(pitch * rand(0.92, 1.18) * fall, at, 0.03);
      voice.gain.setTargetAtTime(rand(0.5, 0.9), at, 0.012);
      voice.gain.setTargetAtTime(0.0001, at + dur * 0.75, 0.02);
      // Now and then a consonant: a hiss before the vowel.
      if (Math.random() < 0.35) {
        noiseAt(ctx, noise, at - 0.03, 0.06)
          .connect(filter(ctx, 'highpass', 2500))
          .connect(envelope(ctx, at - 0.03, 0.25, 0.005, 0.04))
          .connect(radioIn);
      }
      at += dur + rand(0.01, 0.04);
    }
    at += rand(0.06, 0.2);
  }
  osc.start(t);
  osc.stop(at + 0.1);

  // Static under the whole transmission.
  const hiss = ctx.createBufferSource();
  hiss.buffer = noise;
  hiss.loop = true;
  const hissGain = ctx.createGain();
  hissGain.gain.setValueAtTime(0.0001, t);
  hissGain.gain.exponentialRampToValueAtTime(0.07, t + 0.02);
  hissGain.gain.setValueAtTime(0.07, at);
  hissGain.gain.exponentialRampToValueAtTime(0.0001, at + 0.03);
  hiss
    .connect(filter(ctx, 'bandpass', 1800))
    .connect(hissGain)
    .connect(radioIn);
  hiss.start(t, rand(0, 2));
  hiss.stop(at + 0.05);

  // Squelch tail as the transmitter drops.
  noiseAt(ctx, noise, at, 0.2)
    .connect(envelope(ctx, at, 0.35, 0.003, 0.16))
    .connect(radioIn);
  return at + 0.2;
}

/** A roger beep: a short tone at the end of a call. */
function rogerBeep(ctx: AudioContext, out: AudioNode, t: number) {
  const osc = ctx.createOscillator();
  osc.frequency.value = 1150;
  osc
    .connect(envelope(ctx, t, 0.12, 0.005, 0.12))
    .connect(filter(ctx, 'lowpass', 2700))
    .connect(out);
  osc.start(t);
  osc.stop(t + 0.15);
}

/**
 * Radio chatter from a nearby set: a call, and usually a reply in another voice. Returns its own gain,
 * so switching off can silence it.
 */
function radioChatter(ctx: AudioContext, out: AudioNode, noise: AudioBuffer): GainNode {
  const bus = ctx.createGain();
  bus.gain.value = 0.6;
  const pan = ctx.createStereoPanner();
  pan.pan.value = rand(-0.35, 0.35);
  bus.connect(pan).connect(out);

  let t = transmission(ctx, bus, noise, ctx.currentTime + 0.05, rand(100, 150));
  if (Math.random() < 0.4) rogerBeep(ctx, bus, t);
  if (Math.random() < 0.7) {
    t += rand(0.6, 1.6);
    t = transmission(ctx, bus, noise, t, rand(85, 135));
    if (Math.random() < 0.4) rogerBeep(ctx, bus, t);
  }
  return bus;
}

/** A short, quiet radio-static squelch with a tone, played when the sound is switched on. */
function blip(ctx: AudioContext, noise: AudioBuffer) {
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1800;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.05, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
  src.connect(bp).connect(g).connect(ctx.destination);
  src.start(t);
  src.stop(t + 0.3);

  const osc = ctx.createOscillator();
  const og = ctx.createGain();
  osc.frequency.value = 1000;
  og.gain.setValueAtTime(0.0001, t + 0.1);
  og.gain.exponentialRampToValueAtTime(0.03, t + 0.12);
  og.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
  osc.connect(og).connect(ctx.destination);
  osc.start(t + 0.1);
  osc.stop(t + 0.35);
}

/** Quiet synthesised battlefield ambience (no audio files). Off until the visitor switches it on. */
export function AmbientSound() {
  const [on, setOn] = useState(readPref);
  const ctxRef = useRef<AudioContext | null>(null);
  const masterRef = useRef<GainNode | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const drumTimer = useRef<number | undefined>(undefined);
  const chatterTimer = useRef<number | undefined>(undefined);
  const gunTimer = useRef<number | undefined>(undefined);
  // Drums, chatter and gunfire already scheduled: silenced if the sound is switched off part-way through.
  const pendingRef = useRef<GainNode[]>([]);
  // The pause that follows switching off, cancelled if the sound is switched back on first.
  const suspendTimer = useRef<number | undefined>(undefined);
  const noiseRef = useRef<AudioBuffer | null>(null);
  const wantBlip = useRef(false);

  const supported = typeof window !== 'undefined' && typeof window.AudioContext === 'function';

  useEffect(() => {
    if (!on || !supported) return;
    let cancelled = false;

    const start = () => {
      if (cancelled) return;
      window.clearTimeout(suspendTimer.current);
      let ctx = ctxRef.current;
      if (!ctx) {
        ctx = new AudioContext();
        ctxRef.current = ctx;
        // A compressor keeps the nearest blasts from jumping out above the rest.
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -18;
        limiter.ratio.value = 6;
        limiter.connect(ctx.destination);
        const master = ctx.createGain();
        master.gain.value = 0.0001;
        master.connect(limiter);
        masterRef.current = master;
        const noise = noiseBuffer(ctx, 4);
        noiseRef.current = noise;

        // Constant low rumble of distant fighting.
        const bed = ctx.createBufferSource();
        bed.buffer = noise;
        bed.loop = true;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 140;
        const bg = ctx.createGain();
        bg.gain.value = 0.35;
        bed.connect(lp).connect(bg).connect(master);
        bed.start();
      }
      void ctx.resume();
      if (wantBlip.current) {
        wantBlip.current = false;
        blip(ctx, noiseRef.current!);
      }
      masterRef.current!.gain.setTargetAtTime(MASTER_GAIN, ctx.currentTime, 0.8);
      schedule();
      scheduleDrums(rand(4000, 10000));
      scheduleChatter(rand(8000, 20000));
      scheduleGunfire(rand(5000, 15000));
    };

    const playing = () => {
      const ctx = ctxRef.current;
      return ctx && ctx.state === 'running' && !document.hidden ? ctx : null;
    };

    const track = (bus: GainNode) => {
      pendingRef.current = [...pendingRef.current.slice(-5), bus];
    };

    const scheduleGunfire = (delay: number) => {
      window.clearTimeout(gunTimer.current);
      gunTimer.current = window.setTimeout(() => {
        const ctx = playing();
        if (ctx) track(gunfire(ctx, masterRef.current!, noiseRef.current!));
        scheduleGunfire(rand(10000, 30000));
      }, delay);
    };

    const scheduleChatter = (delay: number) => {
      window.clearTimeout(chatterTimer.current);
      chatterTimer.current = window.setTimeout(() => {
        const ctx = playing();
        if (ctx) track(radioChatter(ctx, masterRef.current!, noiseRef.current!));
        scheduleChatter(rand(20000, 50000));
      }, delay);
    };

    const scheduleDrums = (delay: number) => {
      window.clearTimeout(drumTimer.current);
      drumTimer.current = window.setTimeout(() => {
        const ctx = playing();
        if (ctx) track(drumsPassing(ctx, masterRef.current!, noiseRef.current!));
        // About 18 seconds of drums, then a quiet spell before the next column passes.
        scheduleDrums(rand(35000, 70000));
      }, delay);
    };

    const schedule = () => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(
        () => {
          const ctx = playing();
          if (ctx) bombardment(ctx, masterRef.current!, noiseRef.current!);
          schedule();
        },
        4000 + Math.random() * 9000,
      );
    };

    const onVisibility = () => {
      const ctx = ctxRef.current;
      if (!ctx) return;
      if (document.hidden) void ctx.suspend();
      else void ctx.resume();
    };
    document.addEventListener('visibilitychange', onVisibility);

    // Browsers block audio until the visitor interacts with the page (focus alone is not enough), so a
    // saved "on" waits for the first click or key press, and so does a context the browser kept paused.
    const gesture = () => {
      window.removeEventListener('pointerdown', gesture);
      window.removeEventListener('keydown', gesture);
      if (ctxRef.current) void ctxRef.current.resume();
      else start();
    };
    const awaitGesture = () => {
      window.addEventListener('pointerdown', gesture);
      window.addEventListener('keydown', gesture);
    };
    if (ctxRef.current || navigator.userActivation?.hasBeenActive) {
      start();
      if (ctxRef.current?.state !== 'running') awaitGesture();
    } else awaitGesture();

    return () => {
      cancelled = true;
      window.clearTimeout(timer.current);
      window.clearTimeout(drumTimer.current);
      window.clearTimeout(chatterTimer.current);
      window.clearTimeout(gunTimer.current);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointerdown', gesture);
      window.removeEventListener('keydown', gesture);
      const ctx = ctxRef.current;
      if (ctx && masterRef.current) {
        masterRef.current.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.2);
        // Silence drums, chatter and gunfire already scheduled, so they don't carry on when switched back on.
        for (const bus of pendingRef.current) {
          bus.gain.cancelScheduledValues(ctx.currentTime);
          bus.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.1);
        }
        pendingRef.current = [];
        window.clearTimeout(suspendTimer.current);
        suspendTimer.current = window.setTimeout(() => void ctx.suspend(), 800);
      }
    };
  }, [on, supported]);

  // Shown with reduced motion too: the preference is about movement, and this is the only way to turn
  // the sound off.
  if (!supported) return null;

  return (
    <button
      type="button"
      className="sound-toggle"
      aria-pressed={on}
      aria-label="Background battle sounds"
      title={on ? 'Turn battle sounds off' : 'Turn quiet battle sounds on'}
      onClick={() => {
        writePref(!on);
        wantBlip.current = !on;
        setOn(!on);
      }}
    >
      <span aria-hidden="true">{on ? '🔊' : '🔇'}</span>
    </button>
  );
}
