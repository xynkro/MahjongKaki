// Original sound effects, worked out in code (Web Audio). The only recordings are the spoken calls
// (calls.mp3: Chow, Pung, Kong, Hu, Zimo in four voices), made with an open speech model.
// Routed through ./haptics so every existing feedback call also plays a sound.
// Works on iOS Safari (unlike navigator.vibrate). iOS mutes Web Audio when the phone is on silent,
// and a page can't detect that, so by default we ask to be treated as media (see applySession).

import { useSyncExternalStore } from 'react';
import callsUrl from '../assets/calls.mp3';
import type { Voice } from './kaki';

let ctx: AudioContext | null = null;
let output: GainNode | null = null;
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
  ctx = null; output = null; unlocked = false;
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
    // Phone speakers are small: boost, and let the compressor stop chords clipping.
    const master = ctx.createGain();
    master.gain.value = 1.8;
    const limiter = ctx.createDynamicsCompressor();
    master.connect(limiter);
    limiter.connect(ctx.destination);
    output = master;
    if (!calls) void loadCalls(ctx);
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

interface BlipOpts { type?: OscillatorType; vol?: number; slideTo?: number; delay?: number }

function blip(freq: number, dur: number, opts: BlipOpts = {}) {
  const c = getCtx(); if (!c) return;
  const t0 = c.currentTime + (opts.delay ?? 0);
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = opts.type ?? 'sine';
  osc.frequency.setValueAtTime(freq, t0);
  if (opts.slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(40, opts.slideTo), t0 + dur);
  const vol = opts.vol ?? 0.2;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g); g.connect(output ?? c.destination);
  osc.start(t0); osc.stop(t0 + dur + 0.03);
}

// A mahjong tile meeting the table: the tile's own ring (four high, short-lived tones a little out
// of tune with each other), the click of contact, and the table's thump underneath. A handful are
// worked out once; each play picks one and shifts it slightly, so no two knocks are the same.
export function knockSamples(rate: number, seed: number): Float32Array {
  const n = Math.floor(rate * 0.13);
  const out = new Float32Array(n);
  const wob = (k: number) => 1 + 0.07 * Math.sin(seed * 12.9898 + k * 78.233);
  const tones = [[1780, 0.42, 0.011], [3120, 0.34, 0.008], [4870, 0.22, 0.005], [7150, 0.12, 0.003], [235, 0.5, 0.02], [112, 0.4, 0.03]];
  let noise = seed * 9301 + 49297;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    let v = 0;
    tones.forEach(([f, a, tau], k) => { v += a * wob(k) * Math.exp(-t / tau) * Math.sin(2 * Math.PI * f * wob(k + 9) * t); });
    noise = (noise * 1103515245 + 12345) % 2147483648;
    v += (noise / 1073741824 - 1) * 0.5 * Math.exp(-t / 0.0016);
    out[i] = v * 0.7;
  }
  return out;
}
let knocks: AudioBuffer[] | null = null;

interface KnockOpts { rate?: number; delay?: number; pan?: number }
function knock(vol: number, { rate = 1, delay = 0, pan = 0 }: KnockOpts = {}) {
  const c = getCtx(); if (!c || !output) return;
  knocks ??= [1, 2, 3, 4, 5].map(seed => {
    const data = knockSamples(c.sampleRate, seed);
    const b = c.createBuffer(1, data.length, c.sampleRate);
    b.getChannelData(0).set(data);
    return b;
  });
  const src = c.createBufferSource();
  src.buffer = knocks[Math.floor(Math.random() * knocks.length)];
  src.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
  const g = c.createGain();
  g.gain.value = vol * (0.85 + Math.random() * 0.3);
  src.connect(g);
  if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(output); }
  else g.connect(output);
  src.start(c.currentTime + delay);
}
/** A run of knocks: `n` of them spread over `secs`. */
function rattle(n: number, secs: number, vol: number, rate = 1) {
  for (let i = 0; i < n; i++) knock(vol * (0.4 + Math.random() * 0.6), { rate: rate * (0.85 + Math.random() * 0.3), delay: Math.random() * secs, pan: Math.random() * 1.2 - 0.6 });
}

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

// One chip landing: a short bright tick + two inharmonic partials, ceramic not bell.
function clink(delay: number, vol = 0.2) {
  const c = getCtx(); if (!c) return;
  const t0 = c.currentTime + delay;
  const len = Math.floor(c.sampleRate * 0.025);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
  const src = c.createBufferSource(); src.buffer = buf;
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2400;
  const g = c.createGain(); g.gain.value = vol;
  src.connect(hp); hp.connect(g); g.connect(output ?? c.destination);
  src.start(t0);
  const base = 2300 + Math.random() * 500;
  blip(base, 0.07, { vol: vol * 0.7, delay });
  blip(base * 1.51, 0.05, { vol: vol * 0.4, delay });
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
  tap() { if (enabled) knock(0.13, { rate: 1.35 }); },  // tile/button tap
  select() { if (enabled) knock(0.24, { rate: 1.15 }); }, // place / claim
  /** Someone shouts. Everything else drops back while they do. */
  call(what: Call, who: Voice) {
    if (!enabled) return;
    const c = getCtx(); if (!c || !output) return;
    if (!calls) { // the first shout of a session: say it once the voices arrive, unless the moment has passed
      const asked = Date.now();
      void loadCalls(c).then(() => { if (calls && Date.now() - asked < 1500) sound.call(what, who); });
      return;
    }
    const src = c.createBufferSource();
    src.buffer = calls;
    const g = c.createGain();
    g.gain.value = 1.15;
    src.connect(g); g.connect(c.destination);
    src.start(c.currentTime, VOICES.indexOf(who) * CALLS.length + CALLS.indexOf(what), 0.98);
    output.gain.setTargetAtTime(0.7, c.currentTime, 0.02);
    output.gain.setTargetAtTime(1.8, c.currentTime + 0.55, 0.12);
  },
  /** A knock, then a shout, so you can hear whether it is on and loud enough. */
  async test() {
    const c = getCtx(); if (!c) return;
    this.throw();
    await Promise.all([calls ?? loadCalls(c), new Promise(r => setTimeout(r, 350))]);
    this.call('pung', 'hock');
  },
  shuffle() { if (enabled) rattle(70, 1.7, 0.16); },    // tiles washed on the table
  stack() { if (enabled) { knock(0.13); knock(0.1, { delay: 0.03, rate: 1.1 }); } }, // wall going up
  deal() { if (enabled) for (let i = 0; i < 4; i++) knock(0.12, { delay: i * 0.035, rate: 1.1 }); },
  /** Two dice: a rattle in the hand, then bounces that close up as they settle (about 0.9 s). */
  dice() {
    if (!enabled) return;
    for (let i = 0; i < 7; i++) knock(0.1, { rate: 1.9, delay: i * 0.045 });
    for (const off of [0, 0.05]) [0.38, 0.55, 0.67, 0.75, 0.81, 0.85].forEach((t, i) => knock(0.34 * 0.72 ** i, { rate: 1.6 + off * 4, delay: t + off }));
  },
  /** A set laid down. */
  meld(pan = 0) { if (enabled) [0, 0.07, 0.13].forEach((d, i) => knock(0.34 - i * 0.05, { delay: 0.16 + d, pan })); },
  success() {                                          // win — gentle arpeggio
    if (!enabled) return;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
      blip(f, 0.32, { type: 'triangle', vol: 0.2, delay: i * 0.085 }));
  },
  win() {                                              // winning hand: rising run into a held chord
    if (!enabled) return;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
      blip(f, 0.3, { type: 'triangle', vol: 0.24, delay: i * 0.09 }));
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach(f =>
      blip(f, 0.95, { type: 'triangle', vol: 0.12, delay: 0.38 }));
    blip(2093, 0.5, { vol: 0.07, delay: 0.46 });
  },
  chips(count: number, delay = 0) {                    // chips landing: count roughly follows the size of the win
    if (!enabled) return;
    for (let i = 0; i < count; i++) clink(delay + i * 0.075 + Math.random() * 0.02);
  },
  loss() {                                             // you paid: low-key, no drama
    if (!enabled) return;
    blip(330, 0.22, { type: 'triangle', vol: 0.15 });
    blip(262, 0.32, { type: 'triangle', vol: 0.15, delay: 0.16 });
  },
  handDrawn() {                                        // wall ran out: neutral
    if (enabled) blip(392, 0.28, { type: 'triangle', vol: 0.13 });
  },
  flower() {                                           // bright two-note chime
    if (!enabled) return;
    blip(1318.5, 0.18, { type: 'sine', vol: 0.2 });
    blip(1760, 0.24, { type: 'sine', vol: 0.17, delay: 0.07 });
  },
  error() { if (enabled) blip(150, 0.18, { type: 'square', vol: 0.16, slideTo: 95 }); },
  draw() { if (enabled) { knock(0.14, { rate: 0.8 }); knock(0.2, { rate: 1.2, delay: 0.11 }); } }, // lifted, then set in your hand
  /** A thrown tile hits the table; `delay` is its time in the air. */
  throw(pan = 0, delay = 0) { if (enabled) { knock(0.62, { rate: 0.94, pan, delay }); knock(0.12, { rate: 1.25, pan, delay: delay + 0.055 }); } },
};
