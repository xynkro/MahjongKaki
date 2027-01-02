// Original sound effects, modelled in code (sound-bank.ts) and placed round the table here. The only recordings are the spoken calls
// (calls.mp3: Chow, Pung, Kong, Hu, Zimo in four voices), made with an open speech model.
// Routed through ./haptics so every existing feedback call also plays a sound.
// Works on iOS Safari (unlike navigator.vibrate). iOS mutes Web Audio when the phone is on silent,
// and a page can't detect that, so by default we ask to be treated as media (see applySession).

import { useSyncExternalStore } from 'react';
import callsUrl from '../assets/calls.mp3';
import type { Voice } from './kaki';
import * as bank from './sound-bank';

let ctx: AudioContext | null = null;
let output: GainNode | null = null;
let echo: ConvolverNode | null = null;
let speaker: AudioNode | null = null;
const LEVEL = 1.3; // phone speakers are small: push, and let the limiter catch the peaks
let unlocked = false;
let enabled = true;
try { enabled = localStorage.getItem('mk_sound') !== '0'; } catch { /* private mode */ }
// Play even when the iPhone is on silent, like a video does. The cost: it pauses other audio.
let loud = true;
try { loud = localStorage.getItem('mk_sound_silent') !== '0'; } catch { /* private mode */ }
function applySession(type: string = loud ? 'playback' : 'ambient') {
  const s = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
  if (s) try { s.type = type; } catch { /* not supported */ }
}

/**
 * Throw the audio engine away; the next tap builds a new one. After a call or a trip out of the app
 * iOS can hand back a context that says 'running' but is silent, or one that never resumes (WebKit
 * bugs 276016, 281566). Going through 'auto' also makes iOS take the session type afresh: it ignores
 * being told the same one twice (323104). It lets go of the phone's audio too, so music isn't paused.
 */
function drop() {
  ctx?.close().catch(() => {});
  ctx = null; output = null; echo = null; speaker = null; unlocked = false;
  applySession('auto');
}

function getCtx(): AudioContext | null {
  // Before the first gesture audio can't start, and queued sounds would all fire at once.
  if (typeof window === 'undefined' || !unlocked || document.hidden) return null;
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    applySession();
    try { ctx = new AC(); } catch { return null; }
    // effects ─┐
    // voices ──┼→ limiter → speaker, with a little of each also sent round the room.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6; limiter.knee.value = 4; limiter.ratio.value = 14; limiter.attack.value = 0.002; limiter.release.value = 0.1;
    speaker = limiter;
    limiter.connect(ctx.destination);
    output = ctx.createGain();
    output.gain.value = LEVEL;
    output.connect(limiter);
    echo = ctx.createConvolver();
    echo.buffer = sample(ctx, `room${ctx.sampleRate}`, () => bank.room(ctx!.sampleRate));
    const wet = ctx.createGain();
    wet.gain.value = 1.2; // a throw of yours echoes about 24 dB down, one across the table 12
    echo.connect(wet); wet.connect(output);
    if (!calls) void loadCalls(ctx);
    warm(ctx);
  }
  // iOS reports 'interrupted' after a call or leaving the app, so anything but 'running' resumes.
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  return ctx;
}

function unlock() {
  unlocked = true;
  if (!enabled || ctx?.state === 'running') return;
  const c = getCtx(); if (!c) return;
  // iOS only starts audio that is actually played inside a gesture.
  const silent = c.createBufferSource();
  silent.buffer = c.createBuffer(1, 1, 22050);
  silent.connect(c.destination);
  silent.start();
  setTimeout(() => { if (ctx === c && c.state !== 'running') drop(); }, 1500); // stuck: start again at the next tap
}

if (typeof window !== 'undefined') {
  for (const ev of ['touchend', 'pointerup', 'click', 'keydown']) {
    window.addEventListener(ev, unlock, { capture: true, passive: true });
  }
  document.addEventListener('visibilitychange', drop);
}

// --- Playing the bank ---
const made = new Map<string, AudioBuffer>(); // outlives the audio engine: nothing is worked out twice
function sample(c: BaseAudioContext, name: string, make: () => bank.Samples): AudioBuffer {
  let b = made.get(name);
  if (!b) {
    const ch = make();
    b = c.createBuffer(ch.length, ch[0].length, c.sampleRate);
    ch.forEach((data, i) => b!.getChannelData(i).set(data));
    made.set(name, b);
  }
  return b;
}
const TAKES = 5; // so no two knocks are quite the same
const STRINGS = [196, 392, 784];
const BANK: Record<string, (rate: number) => bank.Samples> = {
  ...Object.fromEntries(Array.from({ length: TAKES }, (_, k) => [
    [`felt${k}`, (r: number) => bank.onFelt(r, k + 1)], [`tile${k}`, (r: number) => bank.onTile(r, k + 1)], [`chip${k}`, (r: number) => bank.chip(r, k + 1)],
  ]).flat()),
  slide: r => bank.slide(r, 1), wood: bank.wood, wash: bank.wash, dice: bank.diceRoll, gong: bank.gong, bell: r => bank.bell(r, 1318.5),
  ...Object.fromEntries(STRINGS.map(f => [`string${f}`, (r: number) => bank.pluck(r, f)])),
};
/** Work the sounds out a few milliseconds at a time after the first touch, so none is late later. */
function warm(c: AudioContext) {
  const todo = Object.keys(BANK).filter(k => !made.has(k));
  const step = () => { const k = todo.shift(); if (!k || ctx !== c) return; sample(c, k, () => BANK[k](c.sampleRate)); setTimeout(step, 30); };
  setTimeout(step, 400);
}

/** pan: -1 left to 1 right. far: how much of it you hear off the walls. */
interface PlayOpts { rate?: number; delay?: number; pan?: number; far?: number }
function play(name: string, vol: number, { rate = 1, delay = 0, pan = 0, far = 0.25 }: PlayOpts = {}) {
  const c = getCtx(); if (!c || !output) return;
  const src = c.createBufferSource();
  src.buffer = sample(c, name, () => BANK[name](c.sampleRate));
  src.playbackRate.value = rate;
  place(c, src, vol, pan, far, output);
  src.start(c.currentTime + delay);
}
/** Put a sound somewhere round the table: to one side, and partly off the walls. */
function place(c: AudioContext, src: AudioNode, vol: number, pan: number, far: number, out: AudioNode) {
  const g = c.createGain();
  g.gain.value = vol;
  src.connect(g);
  let last: AudioNode = g;
  if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); last = p; }
  last.connect(out);
  if (echo && far) { const send = c.createGain(); send.gain.value = far; last.connect(send); send.connect(echo); }
}
const around = (spread: number) => 1 + (Math.random() * 2 - 1) * spread;
const take = (kind: 'felt' | 'tile' | 'chip') => `${kind}${Math.floor(Math.random() * TAKES)}`;
const tile = (kind: 'felt' | 'tile', vol: number, o: PlayOpts = {}) => play(take(kind), vol * around(0.15), { ...o, rate: (o.rate ?? 1) * around(0.05) });
/** A string plucked at this pitch, from the nearest one worked out. */
function string(freq: number, vol: number, o: PlayOpts = {}) {
  const near = STRINGS.reduce((a, b) => (Math.abs(Math.log(b / freq)) < Math.abs(Math.log(a / freq)) ? b : a));
  play(`string${near}`, vol, { far: 0.5, ...o, rate: freq / near });
}

/** Where a player sits, seen from your chair: 0 you, 1 right, 2 across, 3 left. */
type Side = 0 | 1 | 2 | 3;
const SEAT: Record<Side, { pan: number; vol: number; far: number }> = {
  0: { pan: 0, vol: 1, far: 0.15 }, 1: { pan: 0.55, vol: 0.85, far: 0.35 }, 2: { pan: 0, vol: 0.72, far: 0.6 }, 3: { pan: -0.55, vol: 0.85, far: 0.35 },
};

// --- Spoken calls: one file, one second per call, in this order ---
const VOICES: Voice[] = ['you', 'hock', 'lan', 'tan'];
export type Call = 'chow' | 'pung' | 'kong' | 'hu' | 'zimo';
const CALLS: Call[] = ['chow', 'pung', 'kong', 'hu', 'zimo'];
let calls: AudioBuffer | null = null;
let loading: Promise<void> | null = null;
/** Fetches the voices once; a failed try is repeated at the next call. Until then the knocks still play. */
function loadCalls(c: AudioContext): Promise<void> {
  loading ??= (async () => {
    try { calls = await c.decodeAudioData(await (await fetch(callsUrl)).arrayBuffer()); } catch { /* offline or interrupted */ }
    loading = null;
  })();
  return loading;
}

const watchers = new Set<() => void>();
/** Whether sound is on, kept in step between the table's button and the options. */
export function useSoundOn(): boolean {
  return useSyncExternalStore(f => { watchers.add(f); return () => { watchers.delete(f); }; }, () => enabled);
}

export const sound = {
  get enabled() { return enabled; },
  setEnabled(v: boolean) {
    enabled = v;
    try { localStorage.setItem('mk_sound', v ? '1' : '0'); } catch { /* ignore */ }
    if (!v) drop();
    watchers.forEach(f => f());
  },
  get playsOnSilent() { return loud; },
  setPlaysOnSilent(v: boolean) {
    loud = v;
    try { localStorage.setItem('mk_sound_silent', v ? '1' : '0'); } catch { /* ignore */ }
    applySession();
  },
  tap() { if (enabled) play('wood', 0.16, { rate: 1.5, far: 0 }); },  // buttons
  select() { if (enabled) tile('tile', 0.34, { far: 0.1 }); },       // choosing a tile or an option
  /** Someone shouts. Everything else drops back while they do. */
  call(what: Call, who: Voice, side: Side = 0) {
    if (!enabled) return;
    const c = getCtx(); if (!c || !output) return;
    if (!calls) { // the first shout of a session: say it once the voices arrive, unless the moment has passed
      const asked = Date.now();
      void loadCalls(c).then(() => { if (calls && Date.now() - asked < 1500) sound.call(what, who, side); });
      return;
    }
    const src = c.createBufferSource();
    src.buffer = calls;
    const at = SEAT[side];
    place(c, src, 1.15 * (0.5 + at.vol / 2), at.pan * 0.6, at.far * 0.6, speaker ?? c.destination);
    src.start(c.currentTime, VOICES.indexOf(who) * CALLS.length + CALLS.indexOf(what), 0.98);
    output.gain.setTargetAtTime(LEVEL * 0.4, c.currentTime, 0.02);
    output.gain.setTargetAtTime(LEVEL, c.currentTime + 0.55, 0.12);
  },
  /** A knock, then a shout, so you can hear whether it is on and loud enough. */
  async test() {
    const c = getCtx(); if (!c) return;
    this.throw();
    await Promise.all([calls ?? loadCalls(c), new Promise(r => setTimeout(r, 350))]);
    this.call('pung', 'hock');
  },
  shuffle() { if (enabled) play('wash', 0.75, { far: 0.2 }); },
  /** A stretch of wall pushed together. */
  stack() { if (enabled) { play('slide', 0.25); tile('tile', 0.3, { delay: 0.12 }); tile('tile', 0.2, { delay: 0.15, rate: 1.1 }); } },
  /** Four tiles to a player. */
  deal() { if (enabled) { const pan = Math.random() - 0.5; play('slide', 0.14, { pan, rate: 1.4 }); [0, 0.03, 0.055, 0.09].forEach(delay => tile('tile', 0.32, { delay, pan })); } },
  dice() { if (enabled) play('dice', 0.8, { far: 0.3 }); },
  /** A set pushed to the side and squared up. */
  meld(side: Side = 0) {
    if (!enabled) return;
    const { pan, vol, far } = SEAT[side];
    play('slide', 0.3 * vol, { delay: 0.1, pan, far });
    [0.2, 0.27, 0.33].forEach((delay, i) => tile('tile', (0.5 - i * 0.08) * vol, { delay, pan, far }));
  },
  success() { if (enabled) [392, 523.25, 783.99].forEach((f, i) => string(f, 0.34, { delay: i * 0.09 })); },
  /** You win: a gong, a run up the strings, and a chord left ringing. */
  win() {
    if (!enabled) return;
    play('gong', 0.3, { far: 0.5 });
    [392, 440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.7, 1318.5].forEach((f, i) => string(f, 0.24 + i * 0.01, { delay: 0.12 + i * 0.062, pan: -0.5 + i * 0.1 }));
    [261.63, 392, 523.25, 783.99, 1046.5].forEach((f, i) => string(f, 0.17, { delay: 0.82 + i * 0.018 }));
    play('bell', 0.13, { delay: 0.86, rate: 1.19, far: 0.6 });
  },
  chips(count: number, delay = 0) {                    // count roughly follows the size of the win
    if (enabled) for (let i = 0; i < count; i++) play(take('chip'), 0.36 * around(0.25), { delay: delay + i * 0.07 + Math.random() * 0.02, rate: around(0.08), pan: Math.random() * 0.4 - 0.2 });
  },
  loss() { if (enabled) { string(293.66, 0.3); string(220, 0.32, { delay: 0.2 }); } }, // you paid: low-key, no drama
  handDrawn() { if (enabled) play('gong', 0.2, { rate: 0.8, far: 0.5 }); },             // wall ran out: neutral
  flower() {                                           // two bells
    if (!enabled) return;
    play('bell', 0.3, { far: 0.5 });
    play('bell', 0.26, { rate: 1.335, delay: 0.1, far: 0.5 });
  },
  error() { if (enabled) { play('wood', 0.4, { rate: 0.5 }); play('wood', 0.3, { rate: 0.45, delay: 0.09 }); } },
  draw() { if (enabled) { play('slide', 0.2, { rate: 1.3 }); tile('tile', 0.34, { delay: 0.13 }); } }, // off the wall, then into your hand
  /** A thrown tile hits the table; `delay` is its time in the air. */
  throw(side: Side = 0, delay = 0) { if (enabled) { const { pan, vol, far } = SEAT[side]; tile('felt', 0.85 * vol, { pan, far, delay }); } },
  /** The table is waiting for you. */
  turn() { if (enabled) { play('wood', 0.24, { rate: 0.9 }); play('wood', 0.28, { rate: 1.2, delay: 0.11 }); } },
  /** You may take the tile just thrown: said once it has landed. */
  chance(delay = 0) { if (enabled) { string(587.33, 0.34, { delay }); string(880, 0.36, { delay: delay + 0.1 }); } },
  /** The last seconds of your time. */
  tick() { if (enabled) play('wood', 0.42, { rate: 1.6 }); },
};
