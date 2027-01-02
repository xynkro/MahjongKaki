// The table's sounds, worked out from how the things themselves ring: bone on felt, bone on bone,
// dice in a bowl, clay chips, plucked strings, a gong. Pure: each returns samples, so they can be
// measured and tested without a browser. sound.ts plays them.
import { rng } from './rng';

/** One way a thing rings: pitch in Hz, loudness, and how long it takes to die away (s). */
type Mode = [freq: number, amp: number, tau: number];
export type Samples = Float32Array[]; // one per channel

/** Strike something at `at` seconds: its modes, plus a click of contact. */
function strike(out: Float32Array, rate: number, at: number, modes: Mode[], rand: () => number, gain = 1, click = 0.4, detune = 0.06): void {
  const from = Math.floor(at * rate);
  for (const [f, a, tau] of modes) {
    const w = (2 * Math.PI * f * (1 + (rand() - 0.5) * 2 * detune)) / rate, n = Math.min(out.length - from, Math.ceil(tau * 7 * rate));
    for (let i = 0; i < n; i++) out[from + i] += gain * a * Math.min(1, i / (rate * 0.0003)) * Math.exp(-i / (tau * rate)) * Math.sin(w * i);
  }
  for (let i = 0, last = 0; i < rate * 0.008 && from + i < out.length; i++) {
    last += 0.55 * (rand() * 2 - 1 - last); // softened noise: contact, not hiss
    out[from + i] += gain * click * last * Math.exp(-i / (rate * 0.0013));
  }
}

/** Scale so the loudest moment is `peak`, and fade the last 5 ms so nothing ends in a click. */
function finish(ch: Samples, peak: number, rate: number): Samples {
  let top = 1e-9;
  for (const c of ch) for (const v of c) top = Math.max(top, Math.abs(v));
  const fade = Math.floor(rate * 0.005);
  for (const c of ch) for (let i = 0; i < c.length; i++) c[i] *= (peak / top) * Math.min(1, (c.length - 1 - i) / fade);
  return ch;
}
const blank = (rate: number, secs: number) => new Float32Array(Math.ceil(rate * secs));

// A tile's own ring is high and short; felt over wood adds the body. A phone speaker plays almost
// nothing under 400 Hz, so the body has to be heard in the wood's middle notes, not the thump.
const BONE: Mode[] = [[1290, 0.34, 0.012], [2380, 0.6, 0.014], [3950, 0.4, 0.01], [6200, 0.18, 0.005]];
const TABLE: Mode[] = [[165, 0.3, 0.03], [470, 0.5, 0.024], [810, 0.46, 0.018]];

/** A tile put down on the felt. */
export function onFelt(rate: number, seed: number): Samples {
  const out = blank(rate, 0.2), rand = rng(seed);
  strike(out, rate, 0, [...BONE, ...TABLE], rand, 1, 0.5);
  strike(out, rate, 0.026 + rand() * 0.012, BONE, rand, 0.16, 0.1); // the far edge follows the near one down
  return finish([out], 0.9, rate);
}

/** A tile against another tile: brighter, and never quite one contact. */
export function onTile(rate: number, seed: number): Samples {
  const out = blank(rate, 0.12), rand = rng(seed + 50);
  const bright = BONE.map(([f, a, t]): Mode => [f * 1.16, a, t * 1.15]);
  strike(out, rate, 0, bright, rand, 1, 0.35);
  strike(out, rate, 0.004 + rand() * 0.006, bright, rand, 0.5, 0.2);
  return finish([out], 0.9, rate);
}

/** A tile pushed across the felt. */
export function slide(rate: number, seed: number, secs = 0.2): Samples {
  const out = blank(rate, secs), rand = rng(seed + 90);
  let low = 0, lower = 0, flutter = 0;
  for (let i = 0; i < out.length; i++) {
    low += 0.3 * (rand() * 2 - 1 - low);
    lower += 0.07 * (low - lower);
    flutter += 0.004 * (rand() - 0.5 - flutter);
    out[i] = (low - lower) * Math.sin((Math.PI * i) / out.length) ** 1.5 * (1 + flutter * 14);
  }
  return finish([out], 0.5, rate);
}

/** All the tiles face down and washed about by eight hands. */
export function wash(rate: number): Samples {
  const secs = 2, rand = rng(7), ch = [blank(rate, secs), blank(rate, secs)];
  const hits = [0, 1, 2, 3, 4, 5].map(k => onTile(rate, k)[0]), drags = [0, 1, 2].map(k => slide(rate, k, 0.3)[0]);
  const lay = (src: Float32Array, at: number, speed: number, gain: number, pan: number) => {
    const from = Math.floor(at * rate), l = gain * Math.cos(((pan + 1) * Math.PI) / 4), r = gain * Math.sin(((pan + 1) * Math.PI) / 4);
    for (let i = 0; i * speed < src.length - 1 && from + i < ch[0].length; i++) {
      const p = i * speed, k = Math.floor(p), v = src[k] + (src[k + 1] - src[k]) * (p - k);
      ch[0][from + i] += v * l; ch[1][from + i] += v * r;
    }
  };
  const busy = (t: number) => Math.min(1, t / 0.25) * Math.min(1, (secs - 0.15 - t) / 0.7) * (0.75 + 0.25 * Math.sin(t * 9)); // comes in swirls
  for (let i = 0; i < 230; i++) { const t = rand() * (secs - 0.2); if (rand() < busy(t)) lay(hits[i % 6], t, 0.72 + rand() * 0.5, 0.12 + 0.5 * rand() ** 3, rand() * 1.6 - 0.8); }
  for (let i = 0; i < 16; i++) { const t = rand() * (secs - 0.5); lay(drags[i % 3], t, 0.7 + rand() * 0.6, 0.55 * busy(t), rand() * 1.4 - 0.7); }
  return finish(ch, 0.85, rate);
}

/** Dice shaken in the hand, then dropped in a bowl: bounces that close up as they lose height. */
export function diceRoll(rate: number): Samples {
  const secs = 1.25, rand = rng(21), ch = [blank(rate, secs), blank(rate, secs)];
  const die: Mode[] = [[3150, 0.5, 0.006], [5250, 0.36, 0.004], [8100, 0.18, 0.003]];
  const bowl: Mode[] = [[1180, 0.26, 0.085], [2790, 0.2, 0.055], [4630, 0.1, 0.03], [420, 0.24, 0.03]];
  for (let i = 0; i < 7; i++) strike(ch[i % 2], rate, 0.02 + i * 0.045 + rand() * 0.012, die, rand, 0.22, 0.2);
  ch.forEach((c, d) => {
    let t = 0.37 + d * 0.045, gap = 0.17 + d * 0.02, power = 1;
    while (gap > 0.012 && t < secs - 0.15) { strike(c, rate, t, [...die, ...bowl], rand, power, 0.35, 0.03); t += gap; gap *= 0.66; power *= 0.68; }
  });
  // Each die is heard mostly on its own side.
  const [a, b] = [ch[0].slice(), ch[1].slice()];
  for (let i = 0; i < a.length; i++) { ch[0][i] = a[i] + b[i] * 0.45; ch[1][i] = b[i] + a[i] * 0.45; }
  return finish(ch, 0.85, rate);
}

/** One clay chip dropped on others. */
export function chip(rate: number, seed: number): Samples {
  const out = blank(rate, 0.1), rand = rng(seed + 130);
  const clay: Mode[] = [[940, 0.25, 0.012], [2620, 0.5, 0.009], [4180, 0.42, 0.007], [6350, 0.25, 0.004]];
  strike(out, rate, 0, clay, rand, 1, 0.3);
  strike(out, rate, 0.011 + rand() * 0.005, clay, rand, 0.55, 0.15);
  return finish([out], 0.8, rate);
}

/** A wooden block: the quiet voice for turns and the clock. */
export function wood(rate: number): Samples {
  const out = blank(rate, 0.25);
  strike(out, rate, 0, [[760, 0.9, 0.036], [1390, 0.4, 0.02], [2450, 0.18, 0.008]], rng(3), 1, 0.15, 0);
  return finish([out], 0.8, rate);
}

/** A plucked string: a burst of noise going round a loop that loses its top end each time. */
export function pluck(rate: number, freq: number, secs = 1.5): Samples {
  const out = blank(rate, secs), rand = rng(Math.round(freq));
  const period = rate / freq, back = period - 0.5, whole = Math.floor(back), part = back - whole;
  const keep = 0.001 ** (1 / (freq * secs)); // silent by the end
  let soft = 0, mean = 0;
  for (let i = 0; i < period; i++) { soft += 0.5 * (rand() * 2 - 1 - soft); out[i] = soft; mean += soft / Math.ceil(period); }
  for (let i = 0; i < period; i++) out[i] -= mean; // anything constant would hum on under the note
  const at = (i: number) => (i < 0 ? 0 : out[i]);
  for (let i = Math.ceil(period); i < out.length; i++) {
    const k = i - whole;
    const a = at(k) * (1 - part) + at(k - 1) * part, b = at(k - 1) * (1 - part) + at(k - 2) * part;
    out[i] = keep * 0.5 * (a + b);
  }
  return finish([out], 0.8, rate);
}

/** A small bright bell. */
export function bell(rate: number, freq: number): Samples {
  const out = blank(rate, 1.3);
  strike(out, rate, 0, [[freq, 1, 0.34], [freq * 2.002, 0.3, 0.2], [freq * 2.76, 0.4, 0.13], [freq * 5.4, 0.16, 0.05]], rng(5), 1, 0.06, 0);
  return finish([out], 0.7, rate);
}

/** A hand gong: the high partials bloom a moment after the strike, and the pitch sags a little. */
export function gong(rate: number): Samples {
  const secs = 2.2, out = blank(rate, secs), rand = rng(9);
  for (const [ratio, amp, tau] of [[1, 1, 0.75], [1.19, 0.5, 0.6], [1.52, 0.62, 0.55], [2.03, 0.55, 0.45], [2.54, 0.42, 0.38], [2.89, 0.34, 0.34], [3.35, 0.3, 0.28], [4.12, 0.22, 0.22], [5.23, 0.16, 0.16]]) {
    const bloom = 0.006 + 0.03 * (ratio - 1), w = (2 * Math.PI * 330 * ratio) / rate;
    let phase = rand() * Math.PI * 2;
    for (let i = 0; i < out.length; i++) {
      const t = i / rate;
      phase += w * (1 + 0.035 * Math.exp(-t / 0.12));
      out[i] += amp * (1 - Math.exp(-t / bloom)) * Math.exp(-t / tau) * Math.sin(phase);
    }
  }
  return finish([out], 0.8, rate);
}

/** The room they all sit in: a few early reflections off the walls, then a short warm tail. */
export function room(rate: number): Samples {
  const secs = 0.55;
  return [31, 32].map(seed => {
    const out = blank(rate, secs), rand = rng(seed);
    let soft = 0;
    for (let i = 0; i < out.length; i++) {
      const t = i / rate;
      soft += (0.42 * Math.exp(-t * 3) + 0.06) * (rand() * 2 - 1 - soft); // the top end dies first
      out[i] = soft * Math.exp(-t / 0.11) * Math.min(1, t / 0.012) * 0.5;
    }
    for (let k = 0; k < 6; k++) out[Math.floor((0.007 + rand() * 0.035) * rate)] += (rand() < 0.5 ? -1 : 1) * 0.3 * (1 - k * 0.12);
    return finish([out], 0.5, rate)[0];
  });
}
