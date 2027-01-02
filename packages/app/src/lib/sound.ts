// The table's sounds. Recorded: the music, the strings and the win (assets/sound, CC0), and the spoken calls (calls.mp3: Chow,
// Pung, Kong, Hu, Zimo in four voices, from an open speech model). The rest is modelled in code (sound-bank.ts), which also stands
// in for a recording that hasn't arrived.
// Routed through ./haptics so every existing feedback call also plays a sound.
// Works on iOS Safari (unlike navigator.vibrate). iOS mutes Web Audio when the phone is on silent,
// and a page can't detect that, so by default we ask to be treated as media (see applySession).

import { useEffect, useSyncExternalStore } from 'react';
import callsUrl from '../assets/calls.mp3';
import lowNoteUrl from '../assets/sound/guzheng-e4.wav';
import highNoteUrl from '../assets/sound/guzheng-d5.wav';
import winUrl from '../assets/sound/win.mp3';
import musicUrl from '../assets/sound/lotus-pond.mp3';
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
  ctx = null; output = null; echo = null; speaker = null; unlocked = false; playing = null;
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
    startMusic();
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
const taped = new Map<string, AudioBuffer>();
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
const STRINGS = [330, 589]; // Hz, the two recorded notes
const BANK: Record<string, (rate: number) => bank.Samples> = {
  ...Object.fromEntries(Array.from({ length: TAKES }, (_, k) => [
    [`felt${k}`, (r: number) => bank.onFelt(r, k + 1)], [`tile${k}`, (r: number) => bank.onTile(r, k + 1)], [`chip${k}`, (r: number) => bank.chip(r, k + 1)],
  ]).flat()),
  slide: r => bank.slide(r, 1), wood: bank.wood, wash: bank.wash, dice: bank.diceRoll, gong: bank.gong,
  ...Object.fromEntries(STRINGS.map(f => [`string${f}`, (r: number) => bank.pluck(r, f)])),
};
/** Recordings, by name. Each replaces whatever BANK has under that name once it has loaded. */
const RECORDED: Record<string, string> = { string330: lowNoteUrl, string589: highNoteUrl, win: winUrl };
async function record(c: AudioContext, name: string): Promise<void> {
  if (taped.has(name)) return;
  try { taped.set(name, await c.decodeAudioData(await (await fetch(RECORDED[name])).arrayBuffer())); } catch { /* offline: the modelled one plays */ }
}
/** Work the sounds out a few milliseconds at a time after the first touch, so none is late later. */
function warm(c: AudioContext) {
  for (const name of Object.keys(RECORDED)) void record(c, name);
  const todo = Object.keys(BANK).filter(k => !made.has(k));
  const step = () => { const k = todo.shift(); if (!k || ctx !== c) return; sample(c, k, () => BANK[k](c.sampleRate)); setTimeout(step, 30); };
  setTimeout(step, 400);
}

/** pan: -1 left to 1 right. far: how much of it you hear off the walls. */
interface PlayOpts { rate?: number; delay?: number; pan?: number; far?: number }
function play(name: string, vol: number, { rate = 1, delay = 0, pan = 0, far = 0.25 }: PlayOpts = {}) {
  const c = getCtx(); if (!c || !output) return;
  const src = c.createBufferSource();
  src.buffer = taped.get(name) ?? sample(c, name, () => BANK[name](c.sampleRate));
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

/** The music's own scale (A minor, five notes), from E4 up, so the notes of a win always fit it. */
const note = (step: number) => { const k = Math.min(step, 11), scale = [0, 3, 5, 8, 10]; return 329.63 * 2 ** ((scale[k % 5] + 12 * Math.floor(k / 5)) / 12); };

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

// --- Music: one calm track, looped, well under everything else, only while you are at a table ---
const MUSIC = 0.4;
const LOOP = { from: 0.2, to: 64.2 }; // the file runs on a little at both ends, so a decoder's padding never shows
let musicOn = true;
try { musicOn = localStorage.getItem('mk_music') !== '0'; } catch { /* private mode */ }
let tables = 0; // screens that want it
let tune: AudioBuffer | null = null;
let fetching: Promise<void> | null = null;
let playing: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
function startMusic() {
  const c = ctx;
  if (!c || !speaker || !enabled || !musicOn || !tables || playing) return;
  if (!tune) {
    fetching ??= fetch(musicUrl).then(r => r.arrayBuffer()).then(b => c.decodeAudioData(b))
      .then(b => { if (tables && musicOn) tune = b; }).catch(() => { /* offline: no music */ })
      .finally(() => { fetching = null; if (tune) startMusic(); else setTimeout(startMusic, 20_000); });
    return;
  }
  const src = c.createBufferSource(), gain = c.createGain();
  src.buffer = tune;
  src.loop = true; src.loopStart = LOOP.from; src.loopEnd = LOOP.to;
  gain.gain.value = 0;
  src.connect(gain); gain.connect(speaker);
  src.start(c.currentTime, LOOP.from);
  gain.gain.setTargetAtTime(MUSIC, c.currentTime, 1);
  playing = { src, gain };
}
function stopMusic() {
  tune = null; // 24 MB once decoded: not worth keeping between games
  const was = playing, c = ctx;
  playing = null;
  if (!was || !c) return;
  was.gain.gain.cancelScheduledValues(c.currentTime); // a shout's "come back up" must not undo this
  was.gain.gain.setTargetAtTime(0, c.currentTime, 0.1);
  was.src.stop(c.currentTime + 0.5);
}
/** The music steps back for something more important. */
function duck(to: number, secs: number) {
  const c = ctx; if (!playing || !c) return;
  playing.gain.gain.cancelScheduledValues(c.currentTime);
  playing.gain.gain.setTargetAtTime(MUSIC * to, c.currentTime, 0.05);
  playing.gain.gain.setTargetAtTime(MUSIC, c.currentTime + secs, 0.5);
}
/** Music while this screen is up. Moving from the table to the scores and back doesn't restart it. */
export function useMusic() {
  useEffect(() => sound.atTable(), []);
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
  /** A screen that wants music. Returns the way to say it has gone. */
  atTable() {
    tables++;
    startMusic();
    return () => { setTimeout(() => { if (--tables === 0) stopMusic(); }, 800); };
  },
  get music() { return musicOn; },
  setMusic(v: boolean) {
    musicOn = v;
    try { localStorage.setItem('mk_music', v ? '1' : '0'); } catch { /* ignore */ }
    if (v) startMusic(); else stopMusic();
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
    duck(0.4, 0.7);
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
  /** A set slammed down beside its owner: it lands 0.39 s after the call (table-layout: HOLD_MS + FLIGHT_MS). */
  meld(side: Side = 0) {
    if (!enabled) return;
    const { pan, vol, far } = SEAT[side];
    play('slide', 0.3 * vol, { delay: 0.2, pan, far });
    [0.37, 0.42, 0.46].forEach((delay, i) => tile('tile', (0.5 - i * 0.08) * vol, { delay, pan, far }));
  },
  success() { if (enabled) [392, 523.25, 783.99].forEach((f, i) => string(f, 0.34, { delay: i * 0.09 })); },
  /** You win: drums and strings, closing on one long chord. */
  win() {
    if (!enabled) return;
    duck(0.12, 3);
    if (taped.has('win')) { play('win', 1.1, { far: 0 }); return; }
    play('gong', 0.3, { far: 0.5 });
    [261.63, 392, 523.25, 783.99, 1046.5].forEach((f, i) => string(f, 0.17, { delay: 0.1 + i * 0.018 }));
  },
  /** One more tile of a winning hand turned over: a knock and, if it is your win, the next note up. */
  reveal(step: number, mine: boolean) {
    if (!enabled) return;
    tile('tile', mine ? 0.3 : 0.4);
    if (mine) string(note(step), 0.3, { far: 0.4 });
  },
  /** One more line of the score. */
  score(step: number, mine: boolean) {
    if (!enabled) return;
    play(take('chip'), 0.34);
    if (mine) { string(note(step), 0.34); string(note(step + 2), 0.24, { delay: 0.05 }); }
  },
  chips(count: number, delay = 0) {                    // count roughly follows the size of the win
    if (enabled) for (let i = 0; i < count; i++) play(take('chip'), 0.36 * around(0.25), { delay: delay + i * 0.07 + Math.random() * 0.02, rate: around(0.08), pan: Math.random() * 0.4 - 0.2 });
  },
  loss() { if (enabled) { string(293.66, 0.3); string(220, 0.32, { delay: 0.2 }); } }, // you paid: low-key, no drama
  handDrawn() { if (enabled) play('gong', 0.2, { rate: 0.8, far: 0.5 }); },             // wall ran out: neutral
  flower() { if (enabled) [659.25, 880, 1046.5].forEach((f, i) => string(f, 0.3, { delay: i * 0.08, far: 0.6 })); },
  error() { if (enabled) { play('wood', 0.4, { rate: 0.5 }); play('wood', 0.3, { rate: 0.45, delay: 0.09 }); } },
  draw() { if (enabled) { play('slide', 0.2, { rate: 1.3 }); tile('tile', 0.34, { delay: 0.13 }); } }, // off the wall, then into your hand
  /** A thrown tile hits the table; `delay` is its time in the air. */
  throw(side: Side = 0, delay = 0) { if (enabled) { const { pan, vol, far } = SEAT[side]; tile('felt', 0.85 * vol, { pan, far, delay }); } },
  /** The table is waiting for you. */
  turn() { if (enabled) string(440, 0.3); },
  /** You may take the tile just thrown: said once it has landed. */
  chance(delay = 0) { if (enabled) { string(587.33, 0.34, { delay }); string(880, 0.36, { delay: delay + 0.1 }); } },
  /** The last seconds of your time. */
  tick() { if (enabled) play('wood', 0.42, { rate: 1.6 }); },
};
