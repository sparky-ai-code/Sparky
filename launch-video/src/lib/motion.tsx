import React, { useEffect, useState } from "react";
import {
  AbsoluteFill,
  Img,
  continueRender,
  delayRender,
  interpolate,
  interpolateColors,
  random,
  staticFile,
  useCurrentFrame,
} from "remotion";
import { ARABIC, C, FONT, eInOut, eMove, eOut } from "../theme";
import { H, W } from "../timeline";

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const prog = (f: number, start: number, dur: number, e: (t: number) => number = eOut) =>
  e(clamp01((f - start) / dur));

/** Piecewise eased keyframes: kf(f, [[frame, value], ...]). */
export function kf(f: number, pts: [number, number][], e: (t: number) => number = eMove) {
  if (f <= pts[0][0]) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) {
    const [fa, va] = pts[i];
    const [fb, vb] = pts[i + 1];
    if (f <= fb) return lerp(va, vb, e((f - fa) / (fb - fa)));
  }
  return pts[pts.length - 1][1];
}

// ───────────────────────── fonts + text measuring ─────────────────────────
export const Fonts: React.FC = () => {
  const [handle] = useState(() => delayRender("load DM Sans"));
  useEffect(() => {
    const ff = new FontFace("DM Sans", `url(${staticFile("dm-sans.woff2")})`, { weight: "100 900" });
    ff.load()
      .then((f) => (document.fonts as unknown as { add(face: FontFace): void }).add(f))
      .catch(() => undefined)
      .finally(() => continueRender(handle));
  }, [handle]);
  return null;
};

let ctx: CanvasRenderingContext2D | null = null;
export const measure = (text: string, size: number, weight = 500, family = FONT, ls = 0) => {
  ctx ??= document.createElement("canvas").getContext("2d")!;
  ctx.font = `${weight} ${size}px ${family}`;
  return ctx.measureText(text).width + ls * text.length;
};

// ───────────────────────── backgrounds ─────────────────────────
export const PaperBG: React.FC<{ tone?: string }> = ({ tone = C.paper }) => (
  <AbsoluteFill style={{ background: tone }}>
    <svg width="100%" height="100%" style={{ position: "absolute", inset: 0, opacity: 0.55 }}>
      <filter id="grain">
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4" />
        <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.05 0" />
      </filter>
      <rect width="100%" height="100%" filter="url(#grain)" />
    </svg>
  </AbsoluteFill>
);

/** Brand iridescent field (hero-iridescent.png) with a slow camera drift. */
export const IriBG: React.FC<{ drift?: number; wash?: number }> = ({ drift = 1, wash = 0.0 }) => {
  const f = useCurrentFrame();
  const t = f / 60;
  return (
    <AbsoluteFill style={{ background: "#eaf1ff", overflow: "hidden" }}>
      <Img
        src={staticFile("hero.png")}
        style={{
          position: "absolute",
          width: W * 1.25,
          height: H * 1.25,
          left: -W * 0.125 + Math.sin(t * 0.35) * 40 * drift,
          top: -H * 0.125 + Math.cos(t * 0.3) * 26 * drift,
          transform: `scale(${1.04 + 0.02 * Math.sin(t * 0.25)}) rotate(${Math.sin(t * 0.2) * 1.2}deg)`,
          objectFit: "cover",
        }}
      />
      <AbsoluteFill style={{ background: `rgba(255,255,255,${wash})` }} />
    </AbsoluteFill>
  );
};

export const DarkBG: React.FC<{ hue?: "clay" | "blue" | "mint" }> = ({ hue = "clay" }) => {
  const f = useCurrentFrame();
  const t = f / 60;
  const a = hue === "clay" ? ["#ff7a3d", "#ffb84a", "#2f6bff"] : hue === "mint" ? ["#19e68c", "#c6ef3a", "#2f6bff"] : ["#2f6bff", "#38b6ff", "#8b5cf6"];
  const blob = (c: string, x: number, y: number, s: number, o: number) => (
    <div
      style={{
        position: "absolute",
        left: x - s / 2,
        top: y - s / 2,
        width: s,
        height: s,
        borderRadius: "50%",
        background: c,
        opacity: o,
        filter: "blur(150px)",
      }}
    />
  );
  return (
    <AbsoluteFill style={{ background: C.dark, overflow: "hidden" }}>
      {blob(a[0], 520 + Math.sin(t * 0.5) * 160, 1080 + Math.cos(t * 0.4) * 40, 1000, 0.5)}
      {blob(a[1], 1500 + Math.cos(t * 0.45) * 200, 1160, 900, 0.34)}
      {blob(a[2], 1800 + Math.sin(t * 0.3) * 100, 80 + Math.cos(t * 0.35) * 80, 700, 0.2)}
      <svg width="100%" height="100%" style={{ position: "absolute", inset: 0, opacity: 0.5 }}>
        {Array.from({ length: 46 }).map((_, i) => (
          <circle
            key={i}
            cx={random(`sx${i}`) * W}
            cy={random(`sy${i}`) * H}
            r={0.8 + random(`sr${i}`) * 1.4}
            fill="#fff"
            opacity={0.18 + 0.3 * Math.abs(Math.sin(t * 0.8 + i))}
          />
        ))}
      </svg>
    </AbsoluteFill>
  );
};

/** Bloom transition: scene blurs + whitens into light, then the next scene emerges (Google voice ref). */
export const Bloom: React.FC<{ opacity: number; tint?: string }> = ({ opacity, tint = "120,180,255" }) => (
  <AbsoluteFill
    style={{
      opacity,
      pointerEvents: "none",
      background: `radial-gradient(circle at 50% 62%, #ffffff 0%, rgba(236,246,255,0.96) 30%, rgba(${tint},0.85) 100%)`,
    }}
  />
);

/** Scene edge treatment: soft blur + scale at in/out, so hand-offs are never hard cuts. */
export const Scene: React.FC<{ dur: number; inF?: number; outF?: number; children: React.ReactNode }> = ({
  dur,
  inF = 26,
  outF = 26,
  children,
}) => {
  const f = useCurrentFrame();
  const i = prog(f, 0, inF, eOut);
  const o = prog(f, dur - outF, outF, eInOut);
  const blur = (1 - i) * 18 + o * 14;
  return (
    <AbsoluteFill
      style={{
        opacity: Math.min(i * 1.4, 1) * (1 - o),
        filter: blur > 0.3 ? `blur(${blur}px)` : undefined,
        transform: `scale(${lerp(1.035, 1, i) * lerp(1, 0.985, o)})`,
      }}
    >
      {children}
    </AbsoluteFill>
  );
};

// ───────────────────────── text ─────────────────────────
type Hi = [number, number, string]; // [fromIdx, toIdxExclusive, color]

/** Per-letter rise from blur, ~1-frame stagger, never fully stops (Numtera "Meet"). */
export const RiseText: React.FC<{
  text: string;
  size: number;
  weight?: number;
  color?: string;
  delay?: number;
  stagger?: number;
  dur?: number;
  from?: number;
  blur?: number;
  outAt?: number;
  drift?: number;
  driftDur?: number;
  ls?: number;
  hi?: Hi[];
  family?: string;
  style?: React.CSSProperties;
}> = ({ text, size, weight = 600, color = C.ink, delay = 0, stagger = 1.2, dur = 34, from = 0.55, blur = 16, outAt, drift = 0.03, driftDur = 240, ls = -0.02, hi = [], family = FONT, style }) => {
  const f = useCurrentFrame();
  const chars = Array.from(text);
  return (
    <div
      style={{
        display: "inline-flex",
        whiteSpace: "pre",
        fontFamily: family,
        fontSize: size,
        fontWeight: weight,
        letterSpacing: `${ls}em`,
        lineHeight: 1.08,
        color,
        transform: `scale(${1 - drift * clamp01((f - delay) / driftDur)})`,
        ...style,
      }}
    >
      {chars.map((ch, i) => {
        const t = prog(f, delay + i * stagger, dur);
        const o = outAt != null ? prog(f, outAt + i * stagger * 0.5, 18, eInOut) : 0;
        const b = (1 - t) * blur + o * 12;
        const y = (1 - t) * from * size - o * 0.22 * size;
        const c = hi.find(([a, z]) => i >= a && i < z)?.[2];
        return (
          <span
            key={i}
            style={{
              display: "inline-block",
              transform: `translateY(${y}px)`,
              filter: b > 0.25 ? `blur(${b}px)` : undefined,
              opacity: Math.min(1, t * 2.4) * (1 - o),
              color: c,
            }}
          >
            {ch}
          </span>
        );
      })}
    </div>
  );
};

/** Letters scatter-in at wide tracking and spring together (Synteq "Building is fun."). */
export const AssembleText: React.FC<{
  text: string;
  size: number;
  weight?: number;
  color?: string;
  delay?: number;
  spread?: number;
  outAt?: number;
  hi?: Hi[];
}> = ({ text, size, weight = 600, color = C.ink, delay = 0, spread = 520, outAt, hi = [] }) => {
  const f = useCurrentFrame();
  const chars = Array.from(text);
  const ls = (1 - prog(f, delay + 16, 62, eOut)) * 0.55 - 0.02;
  return (
    <div style={{ display: "inline-flex", whiteSpace: "pre", fontFamily: FONT, fontSize: size, fontWeight: weight, letterSpacing: `${ls}em`, lineHeight: 1.08, color }}>
      {chars.map((ch, i) => {
        const d = delay + random(`d${text}${i}`) * 18;
        const t = prog(f, d, 52, eOut);
        const o = outAt != null ? prog(f, outAt + i * 1.1, 20, eInOut) : 0;
        const dx = (random(`x${text}${i}`) - 0.5) * 2 * spread * (1 - t);
        const dy = (random(`y${text}${i}`) - 0.5) * 2 * spread * 0.5 * (1 - t) - o * 0.25 * size;
        const rot = (random(`r${text}${i}`) - 0.5) * 70 * (1 - t);
        const c = hi.find(([a, z]) => i >= a && i < z)?.[2];
        return (
          <span
            key={i}
            style={{
              display: "inline-block",
              transform: `translate(${dx}px, ${dy}px) rotate(${rot}deg)`,
              opacity: Math.min(1, t * 4) * (1 - o),
              filter: o > 0.02 ? `blur(${o * 14}px)` : t < 0.5 ? `blur(${(0.5 - t) * 10}px)` : undefined,
              color: c,
            }}
          >
            {ch}
          </span>
        );
      })}
    </div>
  );
};

/** Four tiny coloured squares that frame a text block (Synteq). */
export const CornerDots: React.FC<{ hw: number; hh: number; delay?: number; outAt?: number; size?: number }> = ({ hw, hh, delay = 0, outAt, size = 9 }) => {
  const f = useCurrentFrame();
  const cols = [C.red, C.blue, "#a24df5", C.emerald];
  const pos = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  return (
    <>
      {pos.map(([sx, sy], i) => {
        const t = prog(f, delay + i * 4, 56, eOut);
        const o = outAt != null ? prog(f, outAt, 18, eInOut) : 0;
        const startX = (random(`cx${i}`) - 0.5) * 1500;
        const startY = (random(`cy${i}`) - 0.5) * 800;
        const x = lerp(startX, sx * hw, t);
        const y = lerp(startY, sy * hh, t);
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: W / 2 + x - size / 2,
              top: H / 2 + y - size / 2,
              width: size,
              height: size,
              background: cols[i],
              opacity: (1 - o) * Math.min(1, t * 3),
              transform: `rotate(${(1 - t) * 180}deg)`,
            }}
          />
        );
      })}
    </>
  );
};

/** Types char-by-char; newest letters glow blue and decay to ink; glowing caret (snapcn). */
export const GlowType: React.FC<{
  text: string;
  size: number;
  weight?: number;
  color?: string;
  glow?: string;
  start?: number;
  cps?: number;
  family?: string;
  caret?: boolean;
  seed?: string;
  style?: React.CSSProperties;
}> = ({ text, size, weight = 600, color = C.ink, glow = C.blue, start = 0, cps = 15, family = FONT, caret = true, seed = "g", style }) => {
  const f = useCurrentFrame();
  const chars = Array.from(text);
  const times = chars.map((_, i) => start + Math.round((i * 60) / cps + (random(`${seed}${i}`) - 0.5) * 3));
  const shown = times.filter((t) => f >= t).length;
  const done = shown === chars.length;
  const blink = done ? 0.5 + 0.5 * Math.cos((f - times[times.length - 1]) / 9) : 1;
  const Caret = (
    <span key="caret" style={{ display: "inline-block", width: 0, height: size, position: "relative", verticalAlign: "top" }}>
      <i
        style={{
          position: "absolute",
          left: size * 0.03,
          top: size * 0.12,
          width: Math.max(3, size * 0.07),
          height: size * 0.82,
          borderRadius: 4,
          background: glow,
          opacity: f >= start - 6 ? blink * (done ? 1 - prog(f, times[times.length - 1] + 42, 14) : 1) : 0,
          boxShadow: `0 0 ${size * 0.32}px ${glow}`,
        }}
      />
    </span>
  );
  const out: React.ReactNode[] = [];
  chars.forEach((ch, i) => {
    if (caret && i === shown) out.push(Caret);
    const age = f - times[i];
    const visible = age >= 0;
    const a = visible ? 1 - clamp01(age / 28) : 0;
    out.push(
      <span
        key={i}
        style={{
          opacity: visible ? 1 : 0,
          color: visible ? interpolateColors(clamp01(age / 22), [0, 1], [glow, color]) : color,
          textShadow: a > 0.02 ? `0 0 ${size * 0.4 * a}px ${glow}` : undefined,
        }}
      >
        {ch}
      </span>,
    );
  });
  if (caret && shown === chars.length) out.push(Caret);
  return (
    <div style={{ display: "inline-block", whiteSpace: "pre", fontFamily: family, fontSize: size, fontWeight: weight, lineHeight: 1.1, letterSpacing: "-0.02em", color, ...style }}>
      {out}
    </div>
  );
};

export type CycleWord = { t: string; color?: string; family?: string; rtl?: boolean };
/** Last word of a sentence cycles with blur + slide, width tweens (Lindy "ask / share / search"). */
export const WordCycle: React.FC<{
  prefix?: string;
  words: CycleWord[];
  size: number;
  weight?: number;
  start: number;
  dwell: number;
  swap?: number;
  color?: string;
  suffix?: string;
}> = ({ prefix = "", words, size, weight = 600, start, dwell, swap = 22, color = C.ink, suffix = "" }) => {
  const f = useCurrentFrame();
  const local = f - start;
  const idx = Math.max(0, Math.min(words.length - 1, Math.floor(local / dwell)));
  const t = idx === 0 ? prog(f, start, swap + 6) : prog(f, start + idx * dwell, swap);
  const w = (k: number) => measure(words[k].t, size, weight, words[k].family ?? FONT, -0.02 * size);
  const width = idx === 0 ? w(0) : lerp(w(idx - 1), w(idx), t);
  const word = (k: number, y: number, b: number, o: number) => (
    <span
      key={k}
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        whiteSpace: "pre",
        fontFamily: words[k].family ?? FONT,
        color: words[k].color ?? C.blue,
        transform: `translateY(${y}px)`,
        filter: b > 0.3 ? `blur(${b}px)` : undefined,
        opacity: o,
        direction: words[k].rtl ? "rtl" : "ltr",
        width,
        textAlign: words[k].rtl ? "right" : "left",
      }}
    >
      {words[k].t}
    </span>
  );
  return (
    <div style={{ display: "flex", alignItems: "center", fontFamily: FONT, fontSize: size, fontWeight: weight, letterSpacing: "-0.02em", lineHeight: 1.2, color, whiteSpace: "pre" }}>
      <span>{prefix}</span>
      <span style={{ position: "relative", display: "inline-block", height: size * 1.2, width }}>
        {idx > 0 && t < 1 && word(idx - 1, -t * size * 0.6, t * 12, 1 - t)}
        {word(idx, (1 - t) * size * 0.6, (1 - t) * 12, Math.min(1, t * 1.6))}
      </span>
      <span>{suffix}</span>
    </div>
  );
};

// ───────────────────────── cursor ─────────────────────────
export type CurKey = { f: number; x: number; y: number; mode?: "arrow" | "ibeam" };
export const Cursor: React.FC<{ keys: CurKey[]; clicks?: number[]; scale?: number; tag?: string; tagColor?: string; opacity?: number }> = ({ keys, clicks = [], scale = 1, tag, tagColor = C.ink, opacity = 1 }) => {
  const f = useCurrentFrame();
  let x = keys[0].x;
  let y = keys[0].y;
  if (f >= keys[keys.length - 1].f) {
    x = keys[keys.length - 1].x;
    y = keys[keys.length - 1].y;
  } else if (f > keys[0].f) {
    for (let i = 0; i < keys.length - 1; i++) {
      const a = keys[i];
      const b = keys[i + 1];
      if (f <= b.f) {
        const t = eMove(clamp01((f - a.f) / (b.f - a.f)));
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 1;
        const arc = Math.sin(Math.PI * t) * 0.07 * dist;
        x = lerp(a.x, b.x, t) + (-dy / dist) * arc;
        y = lerp(a.y, b.y, t) + (dx / dist) * arc;
        break;
      }
    }
  }
  const lastKey = [...keys].reverse().find((k) => f >= k.f) ?? keys[0];
  const ib = lastKey.mode === "ibeam" ? prog(f, lastKey.f, 8, eOut) : 1 - prog(f, lastKey.f, 8, eOut) * (lastKey.mode === "arrow" ? 1 : 0);
  const ibeam = lastKey.mode === "ibeam" ? ib : lastKey.mode === "arrow" ? 1 - prog(f, lastKey.f, 8, eOut) : 0;
  let press = 0;
  let ripple: React.ReactNode = null;
  clicks.forEach((c, i) => {
    const d = f - c;
    if (d >= 0 && d < 12) press = Math.max(press, Math.sin((Math.PI * d) / 12));
    if (d >= 0 && d < 34) {
      const r = lerp(8, 70, eOut(d / 34));
      ripple = (
        <div
          key={i}
          style={{ position: "absolute", left: -r, top: -r, width: r * 2, height: r * 2, borderRadius: "50%", border: `2px solid ${C.blue}`, opacity: 0.55 * (1 - d / 34), background: `rgba(47,107,255,${0.12 * (1 - d / 34)})` }}
        />
      );
    }
  });
  const s = scale * (1 - 0.14 * press);
  return (
    <div style={{ position: "absolute", left: x, top: y, opacity, pointerEvents: "none", zIndex: 99 }}>
      {ripple}
      <div style={{ transform: `scale(${s})`, transformOrigin: "3px 3px", filter: "drop-shadow(0 10px 10px rgba(0,0,0,0.22))" }}>
        <svg width={34} height={40} viewBox="0 0 34 40" style={{ position: "absolute", left: -3, top: -3, opacity: 1 - ibeam }}>
          <path d="M3 3 L3 28 L9.6 22 L14.4 33 L19 31 L14.2 20.4 L23 20.4 Z" fill="#111" stroke="#fff" strokeWidth="2.4" strokeLinejoin="round" />
        </svg>
        <svg width={26} height={40} viewBox="0 0 26 40" style={{ position: "absolute", left: -13, top: -20, opacity: ibeam }}>
          <path d="M7 4h12M7 36h12M13 4v32" stroke="#fff" strokeWidth="6" strokeLinecap="round" />
          <path d="M7 4h12M7 36h12M13 4v32" stroke="#111" strokeWidth="2.6" strokeLinecap="round" />
        </svg>
        {tag && (
          <div style={{ position: "absolute", left: 22, top: 30, background: tagColor, color: "#fff", fontFamily: FONT, fontWeight: 600, fontSize: 18, padding: "5px 14px", borderRadius: 999, whiteSpace: "nowrap" }}>{tag}</div>
        )}
      </div>
    </div>
  );
};

// ───────────────────────── camera ─────────────────────────
export type CamKey = { f: number; px: number; py: number; s: number; rx?: number; ry?: number; rz?: number };
/** Virtual camera: keyframes say "look at stage point (px,py) at scale s". */
export const Camera: React.FC<{ keys: CamKey[]; children: React.ReactNode }> = ({ keys, children }) => {
  const f = useCurrentFrame();
  const g = (k: keyof CamKey, d = 0) => kf(f, keys.map((c) => [c.f, (c[k] as number | undefined) ?? d] as [number, number]), eInOut);
  const px = g("px");
  const py = g("py");
  const s = g("s");
  const x = W / 2 - s * px;
  const y = H / 2 - s * py;
  return (
    <AbsoluteFill style={{ perspective: 2200 }}>
      <div
        style={{
          position: "absolute",
          inset: 0,
          transformOrigin: "0 0",
          transform: `translate(${x}px, ${y}px) scale(${s}) rotateX(${g("rx")}deg) rotateY(${g("ry")}deg) rotateZ(${g("rz")}deg)`,
        }}
      >
        {children}
      </div>
    </AbsoluteFill>
  );
};

/** Slot-machine number: each digit column spins several times and lands on its target (Synteq 'Compute' stack). */
export const RollNumber: React.FC<{ text: string; start: number; dur?: number; size: number; color?: string; weight?: number }> = ({ text, start, dur = 80, size, color = C.ink, weight = 700 }) => {
  const f = useCurrentFrame();
  const cell = size * 1.08;
  return (
    <div style={{ display: 'flex', fontFamily: FONT, fontSize: size, fontWeight: weight, letterSpacing: '-0.03em', color, lineHeight: `${cell}px`, height: cell, overflow: 'hidden', fontVariantNumeric: 'tabular-nums' }}>
      {Array.from(text).map((ch, i) => {
        if (!/[0-9]/.test(ch)) return <span key={i} style={{ width: ch === ',' ? size * 0.3 : undefined, textAlign: 'center' }}>{ch}</span>;
        const target = Number(ch);
        const spins = 2 + (i % 3);
        const d = prog(f, start + i * 6, dur, eOut);
        const travelled = d * (spins * 10 + target);
        const col = ((travelled % 10) + 10) % 10;
        return (
          <div key={i} style={{ position: 'relative', width: size * 0.6, height: cell, overflow: 'hidden', opacity: Math.min(1, d * 6) }}>
            <div style={{ transform: `translateY(${-col * cell}px)`, filter: d < 0.9 ? `blur(${(1 - d) * 3}px)` : undefined }}>
              {Array.from({ length: 21 }).map((_, k) => (
                <div key={k} style={{ height: cell, textAlign: 'center' }}>{k % 10}</div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
};
