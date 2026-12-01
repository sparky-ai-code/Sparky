import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { C, FONT, eBack, eInOut, eOut } from "../theme";
import { H, W } from "../timeline";
import { AssembleText, Bloom, CornerDots, GlowType, IriBG, PaperBG, RiseText, kf, lerp, measure, prog } from "../lib/motion";
import { Orb } from "../lib/ui";

// ── Scene 1 — hook ───────────────────────────────────────────────────────────
// Technique: scattered letters spring together (Synteq), four coloured square
// markers frame the block and re-fit to the next line, exit = blur push into bloom (Google voice).
export const Hook: React.FC = () => {
  const f = useCurrentFrame();
  const SIZE = 210;
  const w1 = measure("Seven days.", SIZE, 600, FONT, -0.02 * SIZE);
  const w2 = measure("Eight merges.", SIZE, 600, FONT, -0.02 * SIZE);
  const hw = kf(f, [[0, w1 / 2 + 80], [104, w1 / 2 + 80], [132, w2 / 2 + 80]]);
  const push = prog(f, 190, 60, eInOut);
  return (
    <AbsoluteFill>
      <PaperBG />
      <AbsoluteFill style={{ transform: `scale(${1 + push * 0.22})`, filter: push > 0.02 ? `blur(${push * 26}px)` : undefined, opacity: 1 - push * 0.4 }}>
        <CornerDots hw={hw} hh={150} delay={4} />
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
          <div style={{ position: "absolute", left: 0, right: 0, top: H / 2 - SIZE * 0.55, display: "flex", justifyContent: "center" }}>
            <AssembleText text="Seven days." size={SIZE} delay={0} outAt={96} />
          </div>
          <div style={{ position: "absolute", left: 0, right: 0, top: H / 2 - SIZE * 0.55, display: "flex", justifyContent: "center" }}>
            <RiseText text="Eight merges." size={SIZE} delay={112} stagger={1.6} hi={[[6, 13, C.blue]]} drift={0.02} />
          </div>
        </AbsoluteFill>
      </AbsoluteFill>
      <Bloom opacity={prog(f, 206, 56, eInOut)} />
    </AbsoluteFill>
  );
};

// ── Scene 2 — reveal ─────────────────────────────────────────────────────────
// Technique: bloom clears to reveal the brand field; orb pops with blur-to-sharp,
// wordmark types with the glowing caret (snapcn), version tag slaps on with overshoot (type catalogue "TagSlap").
export const Reveal: React.FC = () => {
  const f = useCurrentFrame();
  const t = prog(f, 22, 46, eBack);
  const tag = prog(f, 112, 26, eBack);
  const orbBlur = (1 - prog(f, 22, 40)) * 22;
  return (
    <AbsoluteFill>
      <IriBG wash={0.18} />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 44, marginTop: -130, position: "relative" }}>
          <div style={{ transform: `scale(${lerp(0.5, 1, t)})`, opacity: Math.min(1, t * 2), filter: orbBlur > 0.3 ? `blur(${orbBlur}px)` : undefined }}>
            <Orb size={190} />
          </div>
          <GlowType text="Sparky" size={200} weight={650} start={50} cps={12} seed="sp" />
          <div
            style={{
              position: "absolute",
              right: -150,
              top: -34,
              transform: `rotate(${lerp(-16, -4, tag)}deg) scale(${lerp(1.7, 1, tag)})`,
              opacity: Math.min(1, tag * 3),
              background: C.blue,
              color: "#fff",
              fontFamily: FONT,
              fontWeight: 700,
              fontSize: 56,
              letterSpacing: "-0.02em",
              padding: "8px 28px 12px",
              borderRadius: 18,
              boxShadow: "0 22px 40px rgba(47,107,255,0.4)",
            }}
          >
            1.5.1
          </div>
        </div>
        <div style={{ position: "absolute", top: 640 }}>
          <RiseText text="What shipped this week." size={52} weight={500} color={C.ink2} delay={140} stagger={1.1} drift={0.02} />
        </div>
        <div style={{ position: "absolute", top: 760, display: "flex", gap: 22, alignItems: "center" }}>
          {Array.from({ length: 8 }).map((_, i) => {
            const p = prog(f, 176 + i * 5, 18, eBack);
            return <i key={i} style={{ width: 18, height: 18, borderRadius: 6, background: C.blue, display: "block", transform: `scale(${p})`, opacity: p, boxShadow: "0 8px 16px rgba(47,107,255,0.35)" }} />;
          })}
        </div>
        <div style={{ position: "absolute", top: 806, fontFamily: FONT, fontSize: 26, color: C.mute, fontWeight: 500, opacity: prog(f, 214, 20) }}>8 merged pull requests</div>
      </AbsoluteFill>
      <Bloom opacity={1 - prog(f, 0, 54, eInOut)} />
    </AbsoluteFill>
  );
};
