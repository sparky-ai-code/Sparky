import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { C, FONT, eBack, eInOut, eMove, eOut } from "../theme";
import { H, W } from "../timeline";
import { AssembleText, Bloom, CornerDots, GlowType, IriBG, PaperBG, lerp, measure, prog } from "../lib/motion";
import { Drift, GatherLine, Ring, SoftField, StepWhip } from "../lib/fx";

// ── Intro (hook + reveal as ONE shot, 0 → 8.6 s) ─────────────────────────────
// Match-cut: the blue full stop of "Eight merges." detaches, grows, travels to centre and *becomes* the Sparky orb.
// The four corner markers dive into it; the eight PR squares burst out of it. Nothing is faded in from nowhere.
const SIZE = 210;
const D = 38; // full-stop diameter
export const ORB = 190;

const useLayout = () => {
  const w = (t: string, size: number, wt: number) => measure(t, size, wt, FONT, -0.025 * size);
  const gap = 0.26 * SIZE;
  const rowW = w("Eight", SIZE, 600) + gap + w("merges", SIZE, 600) + 8 + D;
  const rowTop = H / 2 - SIZE * 0.55;
  const dotCx = W / 2 + rowW / 2 - D / 2;
  const dotCy = rowTop + SIZE * 1.08 - 0.19 * SIZE;
  const wmW = measure("Sparky", 200, 650, FONT, -0.02 * 200);
  const rowL = (W - (ORB + 44 + wmW)) / 2;
  return { rowW, rowTop, dotCx, dotCy, orbCx: rowL + ORB / 2, orbCy: H / 2 - 130, wmLeft: rowL + ORB + 44 };
};

export const OrbLive: React.FC<{ size: number; spin?: number }> = ({ size, spin = 0 }) => (
  <div style={{ position: "relative", width: size, height: size, borderRadius: "50%", background: "radial-gradient(circle at 30% 24%, #f2fcff 0%, #8fe3ff 26%, #3aa8ff 62%, #2a6bff 100%)", boxShadow: `0 ${size * 0.14}px ${size * 0.36}px rgba(47,107,255,0.32), inset 0 -${size * 0.08}px ${size * 0.16}px rgba(20,60,200,0.25)`, overflow: "hidden" }}>
    <div style={{ position: "absolute", inset: 0, background: `conic-gradient(from ${spin}deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.5) 14%, rgba(255,255,255,0) 30%, rgba(120,200,255,0.0) 60%, rgba(255,255,255,0.28) 78%, rgba(255,255,255,0) 90%)`, mixBlendMode: "soft-light" }} />
  </div>
);

export const Intro: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame();
  const L = useLayout();
  const hw = lerp(measure("Seven days.", SIZE, 600, FONT, -0.025 * SIZE) / 2 + 80, L.rowW / 2 + 80, prog(f, 104, 28, eInOut));

  // match-cut: dot → orb
  const travel = prog(f, 198, 64, eMove);
  const dotSize = lerp(D, ORB, travel);
  const dx = lerp(L.dotCx, L.orbCx, travel);
  const dy = lerp(L.dotCy, L.orbCy, travel);
  const dotPop = prog(f, 140, 22, eBack);
  const orbMix = prog(f, 236, 30, eOut); // flat blue → glossy orb
  const iri = prog(f, 214, 60, eInOut);
  const bloomA = Math.sin(Math.PI * prog(f, 214, 56, eInOut)) * 0.5;
  const spin = f * 1.6;

  // corner markers dive into the orb
  const cols = [C.red, C.blue, "#a24df5", C.emerald];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const diveT = prog(f, 206, 44, eMove);

  const squares = Array.from({ length: 8 }).map((_, i) => {
    const t = prog(f, 372 + i * 5, 46, eOut);
    const tx = W / 2 + (i - 3.5) * 54;
    const ty = 800;
    const arc = Math.sin(Math.PI * t) * 90;
    const wave = Math.sin(f / 14 - i * 0.7) * 6 * t;
    return { x: lerp(L.orbCx, tx, t), y: lerp(L.orbCy, ty, t) + arc + wave, t };
  });

  const tag = prog(f, 322, 26, eBack);
  const orbIdleY = Math.sin(f / 46) * 6;
  return (
    <AbsoluteFill>
      <PaperBG />
      <SoftField />
      <AbsoluteFill style={{ opacity: iri }}>
        <IriBG wash={0.1} />
      </AbsoluteFill>
      <Drift dur={dur} push={0.07} pan={[-24, -12]} rot={0.8}>
        {/* HOOK */}
        <CornerDots hw={hw} hh={150} delay={4} outAt={200} />
        <div style={{ position: "absolute", left: 0, right: 0, top: L.rowTop, display: "flex", justifyContent: "center" }}>
          <AssembleText text="Seven days." size={SIZE} delay={0} outAt={96} />
        </div>
        <div style={{ position: "absolute", left: 0, right: 0, top: L.rowTop, display: "flex", justifyContent: "center", alignItems: "flex-end" }}>
          <StepWhip words={["Eight", "merges"]} size={SIZE} weight={600} delay={104} step={9} dist={620} hi={{ 1: C.blue }} outAt={208} />
          <div style={{ width: D, height: D, marginLeft: 8, marginBottom: 0.19 * SIZE - D, opacity: 0 }} />
        </div>
        {/* the dot that becomes the orb */}
        {f >= 138 && (
          <div style={{ position: "absolute", left: dx - dotSize / 2, top: dy - dotSize / 2 + (travel > 0.99 ? orbIdleY : 0), width: dotSize, height: dotSize, borderRadius: "50%", background: C.blue, transform: `scale(${f < 200 ? dotPop * (1 + 0.06 * Math.sin(f / 7)) : 1})`, boxShadow: travel > 0 ? `0 ${dotSize * 0.14}px ${dotSize * 0.36}px rgba(47,107,255,${0.32 * travel})` : "none" }}>
            <div style={{ position: "absolute", inset: 0, opacity: orbMix }}>
              <OrbLive size={dotSize} spin={spin} />
            </div>
          </div>
        )}
        {corners.map(([sx, sy], i) => {
          if (f < 200 || diveT >= 1) return null;
          const x = lerp(W / 2 + sx * (L.rowW / 2 + 80), L.orbCx, diveT);
          const y = lerp(H / 2 + sy * 150, L.orbCy, diveT);
          return <div key={i} style={{ position: "absolute", left: x - 5, top: y - 5, width: 10, height: 10, background: cols[i], opacity: 1 - diveT * 0.6, transform: `rotate(${diveT * 400}deg) scale(${1 - diveT * 0.5})` }} />;
        })}
        <Ring at={258} x={L.orbCx} y={L.orbCy} r={330} color={C.blue} />
        <Ring at={264} x={L.orbCx} y={L.orbCy} r={520} color={C.sky} w={3} />

        {/* REVEAL */}
        <div style={{ position: "absolute", left: L.wmLeft, top: L.orbCy - 118 + orbIdleY * 0.6 }}>
          <GlowType text="Sparky" size={200} weight={650} start={278} cps={12} seed="sp" />
        </div>
        <div style={{ position: "absolute", left: L.wmLeft + measure("Sparky", 200, 650, FONT, -4) - 8, top: L.orbCy - 170, transform: `rotate(${lerp(-18, -4, tag)}deg) scale(${lerp(1.8, 1, tag)})`, opacity: Math.min(1, tag * 3), background: C.blue, color: "#fff", fontFamily: FONT, fontWeight: 700, fontSize: 56, letterSpacing: "-0.02em", padding: "8px 28px 12px", borderRadius: 18, boxShadow: "0 22px 40px rgba(47,107,255,0.4)" }}>
          1.5.1
        </div>
        <div style={{ position: "absolute", left: 0, right: 0, top: 622, display: "flex", justifyContent: "center" }}>
          <GatherLine words={["What", "shipped", "this", "week."]} size={58} weight={500} color={C.ink2} delay={346} spread={380} seed="sub" />
        </div>
        {squares.map((s, i) => (
          <div key={i} style={{ position: "absolute", left: s.x - 11, top: s.y - 11, width: 22, height: 22, borderRadius: 7, background: C.blue, opacity: Math.min(1, s.t * 4), boxShadow: "0 8px 16px rgba(47,107,255,0.35)", transform: `rotate(${(1 - s.t) * 270}deg) scale(${0.6 + 0.4 * s.t})` }} />
        ))}
        <div style={{ position: "absolute", left: 0, right: 0, top: 830, textAlign: "center", fontFamily: FONT, fontSize: 28, color: C.mute, fontWeight: 500, opacity: prog(f, 430, 20) }}>8 merged pull requests</div>
      </Drift>
      <Bloom opacity={bloomA} />
    </AbsoluteFill>
  );
};
