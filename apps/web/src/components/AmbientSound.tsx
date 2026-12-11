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

/** One distant artillery thump: a falling low sine plus a muffled noise burst. */
function thump(ctx: AudioContext, out: AudioNode, noise: AudioBuffer) {
  const t = ctx.currentTime;
  const level = 0.4 + Math.random() * 0.6;

  const osc = ctx.createOscillator();
  const og = ctx.createGain();
  osc.frequency.setValueAtTime(70 + Math.random() * 25, t);
  osc.frequency.exponentialRampToValueAtTime(28, t + 1.2);
  og.gain.setValueAtTime(0.0001, t);
  og.gain.exponentialRampToValueAtTime(level, t + 0.03);
  og.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
  osc.connect(og).connect(out);
  osc.start(t);
  osc.stop(t + 1.7);

  const src = ctx.createBufferSource();
  src.buffer = noise;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 260;
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.0001, t);
  ng.gain.exponentialRampToValueAtTime(level * 0.8, t + 0.05);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
  src.connect(lp).connect(ng).connect(out);
  src.start(t);
  src.stop(t + 2.3);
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
  const [reduced] = useState(
    () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const ctxRef = useRef<AudioContext | null>(null);
  const masterRef = useRef<GainNode | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const noiseRef = useRef<AudioBuffer | null>(null);
  const wantBlip = useRef(false);

  const supported = typeof window !== 'undefined' && typeof window.AudioContext === 'function';

  useEffect(() => {
    if (!on || !supported) return;
    let cancelled = false;

    const start = () => {
      if (cancelled) return;
      let ctx = ctxRef.current;
      if (!ctx) {
        ctx = new AudioContext();
        ctxRef.current = ctx;
        const master = ctx.createGain();
        master.gain.value = 0.0001;
        master.connect(ctx.destination);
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
    };

    const schedule = () => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(
        () => {
          const ctx = ctxRef.current;
          if (ctx && ctx.state === 'running' && !document.hidden) thump(ctx, masterRef.current!, noiseRef.current!);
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

    // Browsers block audio until the visitor interacts, so a saved "on" starts on first interaction.
    const ctxExists = !!ctxRef.current;
    const gesture = () => {
      window.removeEventListener('pointerdown', gesture);
      window.removeEventListener('keydown', gesture);
      start();
    };
    if (ctxExists || document.hasFocus() || navigator.userActivation?.hasBeenActive) start();
    else {
      window.addEventListener('pointerdown', gesture);
      window.addEventListener('keydown', gesture);
    }

    return () => {
      cancelled = true;
      window.clearTimeout(timer.current);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointerdown', gesture);
      window.removeEventListener('keydown', gesture);
      const ctx = ctxRef.current;
      if (ctx && masterRef.current) {
        masterRef.current.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.2);
        window.setTimeout(() => void ctx.suspend(), 800);
      }
    };
  }, [on, supported]);

  if (!supported || reduced) return null;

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
