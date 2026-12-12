/** The optional battle ambience: the toggle, the saved choice, the browser's audio gate and switching off. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AmbientSound } from './AmbientSound.js';

/** Just enough of Web Audio for the component: every node connects, every param accepts automation. */
class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  state: 'suspended' | 'running' = 'suspended';
  currentTime = 0;
  sampleRate = 8000;
  destination = {};
  /** Whether the browser lets audio start (it does once the visitor has interacted). */
  static allowed = true;
  resume = vi.fn(() => {
    if (FakeAudioContext.allowed) this.state = 'running';
    return Promise.resolve();
  });
  suspend = vi.fn(() => {
    this.state = 'suspended';
    return Promise.resolve();
  });
  constructor() {
    FakeAudioContext.instances.push(this);
  }
  private node() {
    const param = () => ({
      value: 0,
      setValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      setTargetAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      cancelScheduledValues: vi.fn(),
    });
    const n = {
      gain: param(),
      frequency: param(),
      Q: param(),
      pan: param(),
      threshold: param(),
      ratio: param(),
      type: '',
      buffer: null,
      loop: false,
      connect: vi.fn(() => n),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    return n;
  }
  createGain() {
    return this.node();
  }
  createOscillator() {
    return this.node();
  }
  createBiquadFilter() {
    return this.node();
  }
  createBufferSource() {
    return this.node();
  }
  createStereoPanner() {
    return this.node();
  }
  createDynamicsCompressor() {
    return this.node();
  }
  createDelay() {
    return { ...this.node(), delayTime: { value: 0 } };
  }
  createWaveShaper() {
    return { ...this.node(), curve: null };
  }
  createBuffer(_channels: number, length: number, sampleRate: number) {
    return { duration: length / sampleRate, getChannelData: () => new Float32Array(length) };
  }
}

function setActivation(active: boolean) {
  Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { hasBeenActive: active } });
}

// Node's own experimental localStorage hides jsdom's, so use a simple in-memory one.
const store = new Map<string, string>();
const memoryStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
};

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage);
  FakeAudioContext.instances = [];
  FakeAudioContext.allowed = true;
  vi.stubGlobal('AudioContext', FakeAudioContext);
  setActivation(true);
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const button = () => screen.getByRole('button', { name: 'Background battle sounds' });

describe('AmbientSound', () => {
  it('is off by default and makes no audio', () => {
    render(<AmbientSound />);
    expect(button().getAttribute('aria-pressed')).toBe('false');
    expect(FakeAudioContext.instances).toHaveLength(0);
  });

  it('starts on a click and saves the choice', () => {
    render(<AmbientSound />);
    fireEvent.click(button());
    expect(button().getAttribute('aria-pressed')).toBe('true');
    expect(FakeAudioContext.instances).toHaveLength(1);
    expect(FakeAudioContext.instances[0]!.state).toBe('running');
    expect(localStorage.getItem('wm-ambient-sound')).toBe('on');
  });

  it('is shown with reduced motion, so the sound can always be turned off', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
    );
    localStorage.setItem('wm-ambient-sound', 'on');
    render(<AmbientSound />);
    expect(button().getAttribute('aria-pressed')).toBe('true');
  });

  it('waits for the first interaction when the saved choice is on and the page has not been used', () => {
    setActivation(false);
    localStorage.setItem('wm-ambient-sound', 'on');
    render(<AmbientSound />);
    expect(FakeAudioContext.instances).toHaveLength(0);
    fireEvent.pointerDown(window);
    expect(FakeAudioContext.instances).toHaveLength(1);
    expect(FakeAudioContext.instances[0]!.state).toBe('running');
  });

  it('retries on the first interaction when the browser keeps the audio paused', () => {
    FakeAudioContext.allowed = false;
    localStorage.setItem('wm-ambient-sound', 'on');
    render(<AmbientSound />);
    const ctx = FakeAudioContext.instances[0]!;
    expect(ctx.state).toBe('suspended');
    FakeAudioContext.allowed = true;
    fireEvent.keyDown(window, { key: 'a' });
    expect(ctx.state).toBe('running');
  });

  it('pauses after switching off, but not if it is switched straight back on', () => {
    vi.useFakeTimers();
    render(<AmbientSound />);
    fireEvent.click(button());
    const ctx = FakeAudioContext.instances[0]!;
    fireEvent.click(button()); // off
    fireEvent.click(button()); // on again within the fade
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(ctx.suspend).not.toHaveBeenCalled();
    expect(ctx.state).toBe('running');

    fireEvent.click(button()); // off, and left off
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(ctx.suspend).toHaveBeenCalledTimes(1);
    expect(ctx.state).toBe('suspended');
  });

  it('plays explosions, passing drums, radio chatter and machine-gun fire over time without errors', () => {
    vi.useFakeTimers();
    render(<AmbientSound />);
    fireEvent.click(button());
    const ctx = FakeAudioContext.instances[0]!;
    const panner = vi.spyOn(ctx, 'createStereoPanner');
    const radio = vi.spyOn(ctx, 'createWaveShaper');
    const echo = vi.spyOn(ctx, 'createDelay');
    act(() => {
      vi.advanceTimersByTime(120_000);
    });
    // Each explosion and each passing column of drums is placed in the stereo field.
    expect(panner.mock.calls.length).toBeGreaterThan(8);
    // Radio chatter goes through the radio's distortion.
    expect(radio).toHaveBeenCalled();
    // Machine-gun bursts echo off the landscape.
    expect(echo).toHaveBeenCalled();
  });

  it('is not shown where the browser has no Web Audio', () => {
    vi.stubGlobal('AudioContext', undefined);
    render(<AmbientSound />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
