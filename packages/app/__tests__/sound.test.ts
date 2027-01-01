// An iPhone on silent mutes anything that isn't asked for as 'playback', and can hand back a dead
// audio engine after the app has been in the background. Neither shows up as an error.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeContext {
  static made: FakeContext[] = [];
  state = 'suspended'; sampleRate = 48000; currentTime = 0; destination = {};
  constructor(public sessionAtStart = (navigator as unknown as { audioSession: { type: string } }).audioSession.type) { FakeContext.made.push(this); }
  node = () => ({ gain: { value: 0 }, connect() {}, start() {}, buffer: null });
  createGain = this.node; createDynamicsCompressor = this.node; createBufferSource = this.node;
  createBuffer = () => ({});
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
