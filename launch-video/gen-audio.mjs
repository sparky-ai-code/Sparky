// Generative soundtrack + SFX synced to the storyboard timings. Output: public/music.wav (stereo, 44.1k).
// Run: node gen-audio.mjs && (ffmpeg post-process, see build-audio.sh)
import fs from "node:fs";

const SR = 44100;
const TOTAL = 56.0;
const N = Math.ceil((TOTAL + 1.5) * SR);
const L = new Float32Array(N);
const R = new Float32Array(N);
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

const add = (t, buf, gain = 1, pan = 0) => {
  const i0 = Math.floor(t * SR);
  const gl = gain * Math.cos(((pan + 1) * Math.PI) / 4);
  const gr = gain * Math.sin(((pan + 1) * Math.PI) / 4);
  for (let i = 0; i < buf.length; i++) {
    const k = i0 + i;
    if (k < 0 || k >= N) continue;
    L[k] += buf[i] * gl;
    R[k] += buf[i] * gr;
  }
};
const mk = (dur, fn) => {
  const n = Math.floor(dur * SR);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) b[i] = fn(i / SR, i / n);
  return b;
};
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

// ── voices ───────────────────────────────────────────────────────────────
const pluck = (f, dur = 0.9) => mk(dur, (t) => {
  const env = Math.exp(-t * 5.5) * Math.min(1, t * 400);
  return env * (Math.sin(2 * Math.PI * f * t) + 0.32 * Math.sin(4 * Math.PI * f * t) + 0.1 * Math.sin(6 * Math.PI * f * t)) * 0.5;
});
const bell = (f, dur = 1.4) => mk(dur, (t) => {
  const env = Math.exp(-t * 3.2) * Math.min(1, t * 600);
  return env * (Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(2 * Math.PI * f * 2.76 * t) * Math.exp(-t * 4) + 0.25 * Math.sin(2 * Math.PI * f * 5.4 * t) * Math.exp(-t * 7)) * 0.45;
});
const pad = (f, dur) => mk(dur, (t, p) => {
  const a = Math.min(1, t / 0.9);
  const r = Math.min(1, (dur - t) / 1.3);
  const env = Math.min(a, r);
  const tri = (x) => (2 / Math.PI) * Math.asin(Math.sin(x));
  return env * (tri(2 * Math.PI * f * t) + tri(2 * Math.PI * f * 1.004 * t) * 0.8 + Math.sin(2 * Math.PI * f * 0.5 * t) * 0.4) * 0.25;
});
const kick = () => mk(0.34, (t) => {
  const f = 42 + 90 * Math.exp(-t * 26);
  return Math.sin(2 * Math.PI * f * t * 1.0) * Math.exp(-t * 9) * 0.9;
});
const noise = (dur, lp, hp, env = (t, p) => 1) => {
  let y1 = 0;
  let z1 = 0;
  const a = Math.exp((-2 * Math.PI * lp) / SR);
  const b = Math.exp((-2 * Math.PI * hp) / SR);
  return mk(dur, (t, p) => {
    const x = rnd() * 2 - 1;
    y1 = (1 - a) * x + a * y1;
    z1 = (1 - b) * y1 + b * z1;
    return (y1 - z1) * env(t, p) * 2.2;
  });
};
const tick = (pitch = 1) => {
  const n = noise(0.035, 5200 * pitch, 900, (t) => Math.exp(-t * 130));
  const s = mk(0.035, (t) => Math.sin(2 * Math.PI * 1500 * pitch * t) * Math.exp(-t * 120) * 0.35);
  return n.map((v, i) => v * 0.6 + s[i]);
};
const click = () => {
  const n = noise(0.06, 7000, 600, (t) => Math.exp(-t * 90));
  const s = mk(0.06, (t) => Math.sin(2 * Math.PI * 900 * t) * Math.exp(-t * 70) * 0.5);
  return n.map((v, i) => v * 0.8 + s[i]);
};
const slap = () => {
  const n = noise(0.16, 3200, 200, (t) => Math.exp(-t * 28));
  const s = mk(0.16, (t) => Math.sin(2 * Math.PI * (180 - 90 * t * 6) * t) * Math.exp(-t * 24) * 0.7);
  return n.map((v, i) => v * 0.6 + s[i]);
};
const whoosh = (dur = 0.9, up = true) => {
  let y = 0;
  let y2 = 0;
  return mk(dur, (t, p) => {
    const pp = up ? p : 1 - p;
    const fc = 300 + 4600 * Math.pow(pp, 2);
    const a = Math.exp((-2 * Math.PI * fc) / SR);
    const x = rnd() * 2 - 1;
    y = (1 - a) * x + a * y;
    y2 = (1 - a) * y + a * y2;
    const env = Math.sin(Math.PI * Math.pow(p, 0.8)) * 1.0;
    return y2 * env * 2.6;
  });
};
const swell = (dur = 2.2) => mk(dur, (t, p) => {
  const env = Math.pow(p, 2.2) * (1 - Math.pow(p, 14));
  return (Math.sin(2 * Math.PI * (200 + 400 * p) * t) * 0.15 + (rnd() * 2 - 1) * 0.1) * env;
});

const sc = { intro: 0, claude: 8.2, window: 19.3, language: 30.8, browser: 37.4, also: 43.5, outro: 47.7 };
const fr = (f) => f / 60;
const at = (scene, f) => sc[scene] + fr(f);

// ── music bed: pad + arpeggio + soft pulse ───────────────────────────────
const BPM = 96;
const BEAT = 60 / BPM;
const BAR = BEAT * 4;
const chords = [
  [50, 57, 62, 66, 69], // Dmaj9-ish
  [47, 54, 62, 66, 69], // Bm
  [43, 55, 59, 62, 66], // Gmaj7
  [45, 57, 61, 64, 71], // A add9
];
const bars = Math.ceil(TOTAL / BAR);
for (let b = 0; b < bars; b++) {
  const t0 = b * BAR;
  const ch = chords[b % 4];
  const level = t0 < 3.9 ? 0.35 : 1;
  ch.forEach((m, i) => add(t0, pad(hz(m), BAR + 1.4), 0.1 * level, (i % 2 ? 0.35 : -0.35)));
  // arp from the reveal on
  if (t0 >= 3.7) {
    const pat = [0, 2, 3, 4, 3, 2, 4, 3];
    for (let k = 0; k < 8; k++) {
      const note = ch[pat[k] % ch.length] + (k % 4 === 3 ? 24 : 12);
      add(t0 + k * (BEAT / 2), pluck(hz(note), 0.8), 0.07 * (t0 > 8.2 && t0 < 19.8 ? 1.25 : 1), Math.sin(k + b) * 0.5);
    }
  }
}
// pulse: gentle kick on beats + hats, from the Claude scene to the end card
for (let t = 8.2; t < 52.4; t += BEAT) add(t, kick(), 0.34);
for (let t = 8.2 + BEAT / 2; t < 52.4; t += BEAT) add(t, noise(0.05, 9000, 5000, (x) => Math.exp(-x * 90)), 0.1, 0.3);

// ── sfx synced to the visuals ────────────────────────────────────────────
const typeTicks = (t0, n, cps, g = 0.3, pitch = 1) => {
  for (let i = 0; i < n; i++) add(t0 + i / cps + (rnd() - 0.5) * 0.012, tick(pitch * (0.92 + rnd() * 0.18)), g, (rnd() - 0.5) * 0.4);
};
const whooshAt = (t, dur = 0.9, g = 0.5, up = true) => add(t, whoosh(dur, up), g);

// intro (0 → 8.6): letters assemble, StepWhip, match-cut dot→orb, wordmark, tag, squares, zoom into orb
add(0.05, whoosh(0.9, true), 0.18);
typeTicks(0.2, 9, 14, 0.18, 0.8);
add(1.75, slap(), 0.25);
whooshAt(at("intro", 104), 0.5, 0.35, true);
whooshAt(at("intro", 113), 0.5, 0.35, true);
add(at("intro", 140), bell(hz(88), 0.9), 0.3);
add(3.1, swell(1.2), 0.5);
whooshAt(at("intro", 198), 1.1, 0.5, true);
add(at("intro", 246), bell(hz(81), 1.8), 0.4);
add(at("intro", 258), kick(), 0.7);
typeTicks(at("intro", 278), 6, 12, 0.34, 1.05);
add(at("intro", 322), slap(), 0.55);
whooshAt(at("intro", 346), 0.6, 0.25, true);
for (let i = 0; i < 8; i++) add(at("intro", 372 + i * 5), bell(hz(76 + i * 2), 0.6), 0.2, -0.5 + i / 7);
whooshAt(at("intro", 476), 0.9, 0.5, true);
// claude (8.2)
add(at("claude", 6), kick(), 0.5);
add(at("claude", 8), bell(hz(69), 2.0), 0.22);
whooshAt(at("claude", 14), 0.45, 0.35, true);
whooshAt(at("claude", 24), 0.45, 0.35, true);
typeTicks(at("claude", 64), 25, 19, 0.28);
whooshAt(at("claude", 150), 0.9, 0.5, true);
const cg = (g) => at("claude", 150 + g);
add(cg(88), click(), 0.7); add(cg(92), bell(hz(88), 0.8), 0.18);
add(cg(140), click(), 0.7); add(cg(144), bell(hz(93), 0.9), 0.2);
typeTicks(cg(172), 37, 24, 0.22);
add(cg(252), click(), 0.8); whooshAt(cg(252), 0.6, 0.4, true);
[284, 306].forEach((g, i) => add(cg(g), pluck(hz(64 + i * 3), 0.7), 0.3));
add(cg(330), bell(hz(88), 1.0), 0.3);
whooshAt(cg(350), 0.9, 0.5, true);
[400, 440, 480].forEach((g, i) => add(cg(g), pluck(hz(66 + i * 3), 0.6), 0.28));
[480, 488, 496].forEach((g, i) => add(cg(g), bell(hz(85 + i * 2), 0.7), 0.2));
add(cg(508), slap(), 0.6); add(cg(510), bell(hz(76), 1.6), 0.25);
// window (19.3)
whooshAt(19.05, 0.8, 0.4, true);
[44, 122, 200].forEach((f) => {
  add(at("window", f), bell(hz(88), 1.0), 0.45, 0.45);
  add(at("window", f) + 0.11, bell(hz(95), 1.1), 0.4, 0.45);
  add(at("window", f) + 0.05, whoosh(0.35, true), 0.2, 0.4);
});
add(at("window", 322), click(), 0.8);
add(at("window", 326), bell(hz(83), 1.3), 0.28);
whooshAt(at("window", 330), 0.9, 0.45, true);
add(at("window", 340), bell(hz(90), 0.9), 0.25);
whooshAt(at("window", 446), 0.8, 0.45, true);
add(at("window", 458), tick(1.1), 0.6); add(at("window", 462), bell(hz(88), 1.0), 0.32);
whooshAt(at("window", 520), 0.9, 0.5, true);
add(at("window", 592), whoosh(0.35, false), 0.3);
add(at("window", 630), click(), 0.5);
whooshAt(at("window", 700), 0.8, 0.4, true);
// language (30.8)
whooshAt(30.6, 0.8, 0.4, true);
add(at("language", 24), bell(hz(76), 1.2), 0.25);
[154, 286].forEach((f, i) => {
  add(at("language", f - 20), click(), 0.6);
  whooshAt(at("language", f) - 0.05, 0.7, 0.4, true);
  add(at("language", f) + 0.25, bell(hz(81 + i * 3), 1.4), 0.3);
});
// browser (37.4)
whooshAt(37.2, 0.8, 0.45, true);
add(at("browser", 14), kick(), 0.8); add(at("browser", 16), bell(hz(88), 1.4), 0.3);
whooshAt(at("browser", 22), 0.5, 0.35, true);
for (let i = 0; i < 13; i++) add(at("browser", 36 + i * 4), tick(0.9 + i * 0.04), 0.4, -0.7 + (i / 12) * 1.4);
[170, 184].forEach((f) => add(at("browser", f), slap(), 0.45));
const pent = [0, 2, 4, 7, 9];
for (let i = 0; i < 13; i++) add(at("browser", 250 + i * 7), bell(hz(76 + pent[i % 5] + 12 * Math.floor(i / 5)), 0.7), 0.2, -0.6 + (i / 12) * 1.2);
// also (43.5)
whooshAt(43.3, 0.7, 0.4, true);
add(at("also", 96), click(), 0.7);
add(at("also", 112), whoosh(0.3, true), 0.25);
add(at("also", 140), kick(), 0.7); add(at("also", 140), noise(0.4, 7000, 800, (t) => Math.exp(-t * 9)), 0.4);
add(at("also", 150), slap(), 0.6); add(at("also", 152), bell(hz(72), 1.0), 0.2);
// outro (47.7)
whooshAt(47.5, 0.8, 0.45, true);
for (let i = 0; i < 4; i++) {
  const d = 18 + i * 18;
  typeTicks(at("outro", d), 14, 22, 0.16, 0.7 + i * 0.1);
  add(at("outro", d + 66), kick(), 0.4);
  add(at("outro", d + 66), bell(hz(76 + i * 2), 1.0), 0.18);
}
add(at("outro", 196), swell(1.2), 0.6);
whooshAt(at("outro", 205), 0.9, 0.5, true);
add(at("outro", 226), kick(), 0.9);
add(at("outro", 227), bell(hz(88), 3.0), 0.4);
add(at("outro", 227), bell(hz(76), 3.0), 0.3);
add(at("outro", 227), bell(hz(81), 3.0), 0.3);
add(at("outro", 284), slap(), 0.6);
add(at("outro", 316), bell(hz(100), 2.4), 0.22);
[262, 326, 390, 454].forEach((f, i) => add(at("outro", f), bell(hz(88 - i * 2), 1.6), 0.14));

// normalise to −3 dBFS peak, write 16-bit WAV
let peak = 0;
for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
const g = 0.7 / (peak || 1);
const out = Buffer.alloc(44 + N * 4);
out.write("RIFF", 0); out.writeUInt32LE(36 + N * 4, 4); out.write("WAVE", 8); out.write("fmt ", 12);
out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(2, 22); out.writeUInt32LE(SR, 24);
out.writeUInt32LE(SR * 4, 28); out.writeUInt16LE(4, 32); out.writeUInt16LE(16, 34); out.write("data", 36); out.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) {
  out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(L[i] * g * 32767))), 44 + i * 4);
  out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(R[i] * g * 32767))), 46 + i * 4);
}
fs.writeFileSync("public/music.raw.wav", out);
console.log("wrote public/music.raw.wav", (out.length / 1e6).toFixed(1), "MB, peak", peak.toFixed(2));
