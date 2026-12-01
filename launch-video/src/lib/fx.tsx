import React, { useId } from "react";
import { AbsoluteFill, Easing, interpolateColors, random, useCurrentFrame } from "remotion";
import { C, FONT, eInOut, eMove, eOut } from "../theme";
import { H, W } from "../timeline";
import { clamp01, kf, lerp, prog } from "./motion";

// ───────────────────────── directional motion blur ─────────────────────────
// The references blur things *along their travel* when they move fast; isotropic fades read as "slideshow".
export const DirBlur: React.FC<{ bx?: number; by?: number; style?: React.CSSProperties; children: React.ReactNode }> = ({ bx = 0, by = 0, style, children }) => {
  const id = "db" + useId().replace(/:/g, "");
  const on = bx > 0.3 || by > 0.3;
  return (
    <div style={{ ...style, filter: on ? `url(#${id})` : style?.filter }}>
      {on && (
        <svg width="0" height="0" style={{ position: "absolute" }}>
          <filter id={id} x="-40%" y="-40%" width="180%" height="180%" colorInterpolationFilters="sRGB">
            <feGaussianBlur stdDeviation={`${Math.min(bx, 60)} ${Math.min(by, 60)}`} />
          </filter>
        </svg>
      )}
      {children}
    </div>
  );
};

// ───────────────────────── always-moving camera ─────────────────────────
/** Slow continuous camera (push + pan + sway) so no hold is ever frozen. */
export const Drift: React.FC<{ dur: number; push?: number; pan?: [number, number]; rot?: number; sway?: number; origin?: string; children: React.ReactNode }> = ({ dur, push = 0.06, pan = [0, 0], rot = 0, sway = 1, origin = "50% 50%", children }) => {
  const f = useCurrentFrame();
  const p = f / dur;
  const sx = Math.sin(f / 83) * 7 * sway;
  const sy = Math.cos(f / 97) * 5 * sway;
  return (
    <AbsoluteFill style={{ transformOrigin: origin, transform: `translate(${pan[0] * p + sx}px, ${pan[1] * p + sy}px) scale(${1 + push * p}) rotate(${rot * (p - 0.5) + Math.sin(f / 150) * 0.15 * sway}deg)` }}>{children}</AbsoluteFill>
  );
};

export type Cam = { f: number; px: number; py: number; s: number; rx?: number; ry?: number; rz?: number };
/** Virtual camera with whip motion-blur on fast moves. */
export const Camera2: React.FC<{ keys: Cam[]; ease?: (t: number) => number; blurK?: number; persp?: number; children: React.ReactNode }> = ({ keys, ease = eInOut, blurK = 1, persp = 2400, children }) => {
  const f = useCurrentFrame();
  const at = (fr: number) => {
    const g = (k: keyof Cam, d = 0) => kf(fr, keys.map((c) => [c.f, ((c[k] as number | undefined) ?? d)] as [number, number]), ease);
    const s = g("s");
    return { x: W / 2 - s * g("px"), y: H / 2 - s * g("py"), s, rx: g("rx"), ry: g("ry"), rz: g("rz") };
  };
  const a = at(f);
  const b = at(f - 1);
  const bx = (Math.abs(a.x - b.x) * 0.3 + Math.abs(a.s - b.s) * 90) * blurK;
  const by = (Math.abs(a.y - b.y) * 0.3 + Math.abs(a.s - b.s) * 90) * blurK;
  return (
    <AbsoluteFill style={{ perspective: persp }}>
      <DirBlur bx={bx} by={by} style={{ position: "absolute", inset: 0 }}>
        <div style={{ position: "absolute", inset: 0, transformOrigin: "0 0", transform: `translate(${a.x}px, ${a.y}px) scale(${a.s}) rotateX(${a.rx}deg) rotateY(${a.ry}deg) rotateZ(${a.rz}deg)` }}>{children}</div>
      </DirBlur>
    </AbsoluteFill>
  );
};

// ───────────────────────── scene transitions that carry through ─────────────────────────
const eIn = Easing.bezier(0.6, 0, 0.9, 0.5);
/** Zoom-through: outgoing scene accelerates toward the viewer at a focus point; incoming rushes in from depth. */
export const TScene: React.FC<{ dur: number; inF?: number; outF?: number; inFrom?: number; outTo?: number; fx?: number; fy?: number; children: React.ReactNode }> = ({ dur, inF = 30, outF = 30, inFrom = 0.72, outTo = 2.6, fx = W / 2, fy = H / 2, children }) => {
  const f = useCurrentFrame();
  const i = prog(f, 0, inF, eOut);
  const o = prog(f, dur - outF, outF, eIn);
  const o2 = prog(f, dur - outF, outF, eInOut);
  const s = lerp(inFrom, 1, i) * lerp(1, outTo, o);
  const blur = (1 - i) * 16 + o * 26;
  return (
    <AbsoluteFill style={{ transformOrigin: `${fx}px ${fy}px`, transform: `scale(${s})`, opacity: Math.min(1, i * 1.8) * (1 - Math.pow(o2, 1.6)), filter: blur > 0.4 ? `blur(${blur}px)` : undefined }}>
      {children}
    </AbsoluteFill>
  );
};

/** Organic brush-stroke wipe (Lindy): two gradient blobs sweep across, covering a cut. */
export const BrushWipe: React.FC<{ from: number; dur?: number; dir?: 1 | -1; colors?: [string, string, string] }> = ({ from, dur = 46, dir = 1, colors = ["#38b6ff", "#2f6bff", "#ffffff"] }) => {
  const f = useCurrentFrame();
  const p = clamp01((f - from) / dur);
  if (p <= 0 || p >= 1) return null;
  const x = lerp(-W * 1.4, W * 1.4, Easing.bezier(0.5, 0, 0.5, 1)(p)) * dir;
  const sw = (off: number, c: string, rot: number, k: number) => (
    <div style={{ position: "absolute", left: W / 2 + x * k - 1500 + off, top: -300, width: 3000, height: H + 600, transform: `rotate(${rot}deg)`, background: c, borderRadius: "46% 54% 50% 50% / 52% 48% 52% 48%", filter: "blur(2px)" }} />
  );
  return (
    <AbsoluteFill style={{ pointerEvents: "none", overflow: "hidden" }}>
      {sw(0, `linear-gradient(90deg, ${colors[0]}, ${colors[1]})`, 8 * dir, 1.0)}
      {sw(-260 * dir, colors[2], 6 * dir, 0.93)}
    </AbsoluteFill>
  );
};

// ───────────────────────── text primitives (from the type catalogue ref) ─────────────────────────
type Hi = Record<number, string>;
const wordRow = (size: number, weight: number, color: string, gap: number): React.CSSProperties => ({ display: "inline-flex", alignItems: "baseline", gap: `${gap}em`, fontFamily: FONT, fontSize: size, fontWeight: weight, color, letterSpacing: "-0.025em", lineHeight: 1.08, whiteSpace: "pre" });

/** StepWhip: each word whips in horizontally with directional blur, staggered, alternating sides. */
export const StepWhip: React.FC<{ words: string[]; size: number; weight?: number; color?: string; delay?: number; step?: number; dist?: number; hi?: Hi; gap?: number; outAt?: number }> = ({ words, size, weight = 650, color = C.ink, delay = 0, step = 8, dist = 520, hi = {}, gap = 0.26, outAt }) => {
  const f = useCurrentFrame();
  return (
    <div style={wordRow(size, weight, color, gap)}>
      {words.map((w, i) => {
        const x = (fr: number) => (1 - prog(fr, delay + i * step, 30, eOut)) * dist * (i % 2 ? 1 : -1) + (outAt != null ? prog(fr, outAt + i * 4, 22, eIn) * dist * 0.8 * (i % 2 ? 1 : -1) : 0);
        const vx = Math.abs(x(f) - x(f - 1));
        const t = prog(f, delay + i * step, 30, eOut);
        const o = outAt != null ? prog(f, outAt + i * 4, 22, eInOut) : 0;
        return (
          <DirBlur key={i} bx={vx * 0.45} by={0} style={{ display: "inline-block", transform: `translateX(${x(f)}px)`, opacity: Math.min(1, t * 3) * (1 - o), color: hi[i] }}>
            {w}
          </DirBlur>
        );
      })}
    </div>
  );
};

/** GatherLine: words start scattered in space and converge into one line (type catalogue "GatherLine"). */
export const GatherLine: React.FC<{ words: string[]; size: number; weight?: number; color?: string; delay?: number; spread?: number; hi?: Hi; gap?: number; outAt?: number; seed?: string }> = ({ words, size, weight = 650, color = C.ink, delay = 0, spread = 520, hi = {}, gap = 0.26, outAt, seed = "g" }) => {
  const f = useCurrentFrame();
  return (
    <div style={wordRow(size, weight, color, gap)}>
      {words.map((w, i) => {
        const d = delay + i * 5;
        const t = prog(f, d, 50, eOut);
        const o = outAt != null ? prog(f, outAt + i * 3, 22, eInOut) : 0;
        const dx = (random(`${seed}x${i}`) - 0.5) * 2 * spread * (1 - t) + o * (random(`${seed}ox${i}`) - 0.5) * 300;
        const dy = (random(`${seed}y${i}`) - 0.5) * 2 * spread * 0.55 * (1 - t) - o * 120;
        const rot = (random(`${seed}r${i}`) - 0.5) * 24 * (1 - t);
        const vx = Math.hypot(dx - ((random(`${seed}x${i}`) - 0.5) * 2 * spread * (1 - prog(f - 1, d, 50, eOut))), 0);
        return (
          <DirBlur key={i} bx={vx * 0.4} by={vx * 0.25} style={{ display: "inline-block", transform: `translate(${dx}px, ${dy}px) rotate(${rot}deg)`, opacity: Math.min(1, t * 3) * (1 - o), color: hi[i] }}>
            {w}
          </DirBlur>
        );
      })}
    </div>
  );
};

const GLYPHS = "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&*+<>/";
/** Scramble: characters flicker through random glyphs and lock left→right (type catalogue "ScrambleType"). */
export const Scramble: React.FC<{ text: string; size: number; weight?: number; color?: string; accent?: string; start?: number; per?: number; family?: string; seed?: string; style?: React.CSSProperties }> = ({ text, size, weight = 600, color = C.ink, accent = C.blue, start = 0, per = 2.2, family = FONT, seed = "s", style }) => {
  const f = useCurrentFrame();
  return (
    <div style={{ display: "inline-block", whiteSpace: "pre", fontFamily: family, fontSize: size, fontWeight: weight, color, letterSpacing: "-0.02em", lineHeight: 1.1, ...style }}>
      {Array.from(text).map((ch, i) => {
        const lock = start + 12 + i * per;
        if (f < start) return <span key={i} style={{ opacity: 0 }}>{ch}</span>;
        if (f >= lock || ch === " ") return <span key={i}>{ch}</span>;
        const g = GLYPHS[Math.floor(random(`${seed}${i}${Math.floor(f / 2)}`) * GLYPHS.length)];
        return <span key={i} style={{ color: accent, opacity: 0.9 }}>{g}</span>;
      })}
    </div>
  );
};

/** Echo: the same text repeated with falling opacity + offset, collapsing to one (type catalogue "EchoStack"). */
export const Echo: React.FC<{ n?: number; at: number; dur?: number; children: (i: number) => React.ReactNode }> = ({ n = 5, at, dur = 36, children }) => {
  const f = useCurrentFrame();
  const t = prog(f, at, dur, eOut);
  return (
    <div style={{ position: "relative" }}>
      {Array.from({ length: n }).map((_, k) => {
        const i = n - 1 - k; // draw far echoes first
        const off = (1 - t) * i * 38;
        return (
          <div key={i} style={{ position: i === 0 ? "relative" : "absolute", left: 0, top: 0, transform: `translateY(${-off}px) scale(${1 + (1 - t) * i * 0.05})`, opacity: i === 0 ? 1 : (1 - t) * (0.5 - i * 0.09), filter: i === 0 ? undefined : `blur(${i * 1.5 * (1 - t)}px)` }}>
            {children(i)}
          </div>
        );
      })}
    </div>
  );
};

/** Pixel squares burst (the brand motif): used for shatter / confetti moments. */
export const PixelBurst: React.FC<{ at: number; x: number; y: number; n?: number; size?: number; spread?: number; colors?: string[]; dur?: number }> = ({ at, x, y, n = 28, size = 12, spread = 360, colors = [C.blue, C.sky, C.red, C.emerald, C.violet], dur = 60 }) => {
  const f = useCurrentFrame();
  const p = (f - at) / dur;
  if (p <= 0 || p >= 1) return null;
  return (
    <>
      {Array.from({ length: n }).map((_, i) => {
        const a = random(`pa${i}`) * Math.PI * 2;
        const d = (0.35 + random(`pd${i}`) * 0.65) * spread;
        const e = eOut(clamp01(p));
        return (
          <div key={i} style={{ position: "absolute", left: x + Math.cos(a) * d * e - size / 2, top: y + Math.sin(a) * d * e + 140 * p * p - size / 2, width: size, height: size, background: colors[i % colors.length], opacity: 1 - p * p, transform: `rotate(${p * 360 * (random(`pr${i}`) - 0.5) * 3}deg)`, borderRadius: 2 }} />
        );
      })}
    </>
  );
};

/** Expanding ring (shockwave) from a point. */
export const Ring: React.FC<{ at: number; x: number; y: number; r?: number; color?: string; dur?: number; w?: number }> = ({ at, x, y, r = 260, color = C.blue, dur = 44, w = 5 }) => {
  const f = useCurrentFrame();
  const p = (f - at) / dur;
  if (p <= 0 || p >= 1) return null;
  const e = eOut(p);
  return <div style={{ position: "absolute", left: x - r * e, top: y - r * e, width: r * 2 * e, height: r * 2 * e, borderRadius: "50%", border: `${w * (1 - p)}px solid ${color}`, opacity: 1 - p, pointerEvents: "none" }} />;
};

/** Soft drifting colour field behind light scenes (so paper never sits still). */
export const SoftField: React.FC<{ tone?: "light" | "dark"; hue?: number }> = ({ tone = "light", hue = 215 }) => {
  const f = useCurrentFrame();
  const t = f / 60;
  const blob = (x: number, y: number, s: number, h: number, o: number) => (
    <div style={{ position: "absolute", left: x - s / 2, top: y - s / 2, width: s, height: s, borderRadius: "50%", background: `hsl(${h} 90% ${tone === "light" ? 78 : 45}%)`, opacity: o, filter: "blur(120px)" }} />
  );
  return (
    <AbsoluteFill style={{ overflow: "hidden", pointerEvents: "none" }}>
      {blob(300 + Math.sin(t * 0.4) * 220, 260 + Math.cos(t * 0.33) * 120, 760, hue, tone === "light" ? 0.55 : 0.4)}
      {blob(1560 + Math.cos(t * 0.37) * 200, 780 + Math.sin(t * 0.3) * 140, 820, hue + 40, tone === "light" ? 0.45 : 0.3)}
      {blob(980 + Math.sin(t * 0.25) * 300, 1000 + Math.cos(t * 0.4) * 90, 640, hue - 30, tone === "light" ? 0.35 : 0.25)}
    </AbsoluteFill>
  );
};

export { interpolateColors };
