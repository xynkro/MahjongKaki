// An iPhone on silent mutes anything that isn't asked for as 'playback', and can hand back a dead
// audio engine after the app has been in the background. Neither shows up as an error.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeContext {
  static made: FakeContext[] = [];
  state = 'suspended'; sampleRate = 48000; currentTime = 0; destination = {};
  constructor(public sessionAtStart = (navigator as unknown as { audioSession: { type: string } }).audioSession.type) { FakeContext.made.push(this); }
  node = () => {
    const param = () => ({ value: 0, setTargetAtTime() {}, cancelScheduledValues() {} });
    return { gain: param(), playbackRate: param(), pan: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), connect() {}, start() {}, stop() { this.stopped = true; }, buffer: null, loop: false, stopped: false };
  };
  loops: ReturnType<FakeContext['node']>[] = [];
  createBufferSource = () => { const n = this.node(); this.loops.push(n); return n; };
  createGain = this.node; createDynamicsCompressor = this.node; createConvolver = this.node; createStereoPanner = this.node;
  createBuffer = (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) });
  decodeAudioData = async () => ({});
  resume = async () => { if (!FakeContext.stuck) this.state = 'running'; };
  close = async () => { this.state = 'closed'; };
  static stuck = false;
}

const session = { type: 'auto' };
let tap: () => void, leaveOrReturn: () => void;

beforeEach(async () => {
  vi.resetModules(); vi.useFakeTimers();
  FakeContext.made = []; FakeContext.stuck = false; session.type = 'auto';
  const win = new EventTarget(), doc = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('window', Object.assign(win, { AudioContext: FakeContext }));
  vi.stubGlobal('document', doc);
  vi.stubGlobal('navigator', { audioSession: session });
  vi.stubGlobal('fetch', async () => ({ arrayBuffer: async () => new ArrayBuffer(0) }));
  tap = () => { win.dispatchEvent(new Event('pointerup')); win.dispatchEvent(new Event('click')); };
  leaveOrReturn = () => { doc.hidden = !doc.hidden; doc.dispatchEvent(new Event('visibilitychange')); };
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('sound on an iPhone', () => {
  it('asks to play through silent mode before the first sound', async () => {
    await import('../src/lib/sound');
    expect(FakeContext.made).toHaveLength(0);
    tap();
    expect(FakeContext.made.map(c => c.sessionAtStart)).toEqual(['playback']);
  });

  it('builds a new engine at the first tap after leaving the app', async () => {
    await import('../src/lib/sound');
    tap(); leaveOrReturn();
    expect([FakeContext.made[0].state, session.type]).toEqual(['closed', 'auto']);
    leaveOrReturn(); tap();
    expect(FakeContext.made).toHaveLength(2);
    expect(session.type).toBe('playback');
  });

  it('replaces an engine that never starts', async () => {
    await import('../src/lib/sound');
    FakeContext.stuck = true; tap(); await vi.advanceTimersByTimeAsync(2000);
    FakeContext.stuck = false; tap(); await vi.advanceTimersByTimeAsync(2000);
    expect(FakeContext.made.map(c => c.state)).toEqual(['closed', 'running']);
  });

  it('lets other music play while muted, and comes back when unmuted', async () => {
    const { sound } = await import('../src/lib/sound');
    tap(); sound.setEnabled(false); tap();
    expect([FakeContext.made.length, session.type]).toEqual([1, 'auto']);
    sound.setEnabled(true); tap();
    expect([FakeContext.made.length, session.type]).toEqual([2, 'playback']);
  });
});

describe('music', () => {
  it('plays only at a table, and the switch stops it', async () => {
    const { sound } = await import('../src/lib/sound');
    const loops = () => FakeContext.made.at(-1)!.loops.filter(n => n.loop && !n.stopped).length;
    tap(); await vi.advanceTimersByTimeAsync(3000);
    expect(loops()).toBe(0);
    const leave = sound.atTable(); await vi.advanceTimersByTimeAsync(100);
    expect(loops()).toBe(1);
    const scores = sound.atTable(); leave(); await vi.advanceTimersByTimeAsync(3000); // table to scores: no restart
    expect([loops(), FakeContext.made.at(-1)!.loops.filter(n => n.loop).length]).toEqual([1, 1]);
    sound.setMusic(false); await vi.advanceTimersByTimeAsync(3000);
    expect(loops()).toBe(0);
    sound.setMusic(true); await vi.advanceTimersByTimeAsync(100);
    expect(loops()).toBe(1);
    scores(); await vi.advanceTimersByTimeAsync(3000);
    expect(loops()).toBe(0);
  });
});

describe('the sounds themselves', () => {
  const RATE = 48000;
  const peak = (ch: Float32Array[]) => Math.max(...ch.map(c => c.reduce((m, v) => Math.max(m, Math.abs(v)), 0)));
  /** Share of a sound's energy above a pitch, by summing what a one-pole filter lets through. */
  const above = (x: Float32Array, hz: number) => {
    const k = 1 - Math.exp((-2 * Math.PI * hz) / RATE);
    let low = 0, hi = 0, all = 0;
    for (const v of x) { low += k * (v - low); hi += (v - low) ** 2; all += v * v; }
    return hi / all;
  };

  it('never clip, never end in a click, never go wrong', async () => {
    const b = await import('../src/lib/sound-bank');
    const all = [b.onFelt(RATE, 1), b.onTile(RATE, 2), b.slide(RATE, 1), b.wash(RATE), b.diceRoll(RATE), b.chip(RATE, 1), b.wood(RATE), b.pluck(RATE, 392), b.gong(RATE), b.room(RATE)];
    for (const s of all) {
      expect(s.every(c => c.every(Number.isFinite))).toBe(true);
      expect(peak(s)).toBeLessThanOrEqual(0.901);
      expect(Math.abs(s[0][s[0].length - 1])).toBeLessThan(0.001);
    }
  });

  it('a thrown tile can be heard on a phone speaker, which plays little under 400 Hz', async () => {
    const { onFelt } = await import('../src/lib/sound-bank');
    for (const seed of [1, 2, 3, 4, 5]) expect(above(onFelt(RATE, seed)[0], 400)).toBeGreaterThan(0.6);
  });

  it('strings are in tune', async () => {
    const { pluck } = await import('../src/lib/sound-bank');
    for (const f of [196, 392, 784]) {
      const x = pluck(RATE, f)[0].slice(4800, 24000), c = RATE / f;
      let best = 0, top = -Infinity;
      for (let lag = Math.floor(c * 0.8); lag < c * 1.25; lag++) { let sum = 0; for (let i = 0; i + lag < x.length; i++) sum += x[i] * x[i + lag]; if (sum > top) { top = sum; best = lag; } }
      expect(Math.abs(best - c)).toBeLessThan(1);
    }
  });
});
