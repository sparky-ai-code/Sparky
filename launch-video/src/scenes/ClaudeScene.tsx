import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { C, FONT, MONO, eBack, eInOut, eOut } from "../theme";
import { Camera, Cursor, DarkBG, GlowType, RiseText, kf, lerp, prog } from "../lib/motion";
import { Layer } from "../lib/layer";
import { ClaudeIcon, Composer, LockIcon, ModelChip, OpenAIIcon, StatusPill } from "../lib/ui";

// ── Scene 3 — Claude Code provider (PR #151) ─────────────────────────────────
// A: headline on a dark aurora stage (Google voice ref: dark, glow, big type)
// B: macro camera push into the composer; cursor opens the picker and chooses Claude Code (Muse macro push + blue-arrow cursor)
// C: tilted settings plane with real field names; lines sync to field highlights (Numtera tilted plane)
// D: lock rule banner slaps in (type-catalogue TagSlap pop)

const PhaseA: React.FC = () => {
  const f = useCurrentFrame();
  const s = 1 + prog(f, 120, 50, eInOut) * 0.08;
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", transform: `scale(${s})` }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 46 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 40 }}>
          <div
            style={{
              width: 190,
              height: 190,
              borderRadius: 52,
              background: "#fff",
              display: "grid",
              placeItems: "center",
              boxShadow: "0 40px 80px rgba(255,120,60,0.35)",
              transform: `scale(${lerp(0.4, 1, prog(f, 2, 44, eBack))}) rotate(${lerp(-18, 0, prog(f, 2, 44, eBack))}deg)`,
              opacity: prog(f, 2, 14),
            }}
          >
            <ClaudeIcon size={118} />
          </div>
          <RiseText text="Claude Code" size={200} weight={650} color="#fff" delay={10} stagger={1.5} drift={0.04} driftDur={200} />
        </div>
        <GlowType text="is now a Sparky provider." size={76} weight={500} color="rgba(255,255,255,0.86)" glow="#ff9b6e" start={54} cps={19} seed="cp" />
      </div>
    </AbsoluteFill>
  );
};

const PhaseB: React.FC = () => {
  const f = useCurrentFrame();
  const open = prog(f, 250, 14, eBack) * (1 - prog(f, 306, 12, eInOut));
  const swap = prog(f, 306, 16, eOut);
  const sent = prog(f, 410, 22, eBack);
  const chipW = lerp(176, 296, swap);
  const chip = (
    <div style={{ position: "relative", width: chipW, height: 38 }}>
      <div style={{ position: "absolute", left: 0, top: 0, opacity: 1 - swap, filter: swap > 0.02 ? `blur(${swap * 6}px)` : undefined }}>
        <ModelChip icon={<OpenAIIcon size={20} />} label="GPT-5.6 Sol" />
      </div>
      <div style={{ position: "absolute", left: 0, top: 0, opacity: swap, filter: swap < 0.98 ? `blur(${(1 - swap) * 6}px)` : undefined, whiteSpace: "nowrap" }}>
        <ModelChip icon={<ClaudeIcon size={20} />} label="Claude Code · Opus 5.5" />
      </div>
    </div>
  );
  const row = (hl: boolean, icon: React.ReactNode, name: string, sub: string, badge?: React.ReactNode) => (
    <div style={{ height: 64, display: "flex", alignItems: "center", gap: 14, padding: "0 18px", borderRadius: 14, background: hl ? "rgba(47,107,255,0.09)" : "transparent" }}>
      <div style={{ width: 38, height: 38, borderRadius: 11, background: "#f3f3f1", display: "grid", placeItems: "center" }}>{icon}</div>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 18, fontWeight: 600, color: C.ink }}>{name}</div>
        <div style={{ fontSize: 13.5, color: C.mute }}>{sub}</div>
      </div>
      {badge}
    </div>
  );
  const hl2 = prog(f, 284, 8) * (1 - prog(f, 304, 6));
  return (
    <AbsoluteFill>
      <Camera
        keys={[
          { f: 150, px: 960, py: 560, s: 1.0 },
          { f: 214, px: 820, py: 540, s: 1.45 },
          { f: 252, px: 780, py: 500, s: 1.75 },
          { f: 316, px: 820, py: 560, s: 1.6 },
          { f: 404, px: 980, py: 540, s: 1.3 },
          { f: 436, px: 960, py: 520, s: 1.1 },
        ]}
      >
        <div style={{ position: "absolute", left: 510, top: 520 }}>
          <Composer
            width={900}
            model={chip}
            text={f > 338 && sent < 0.5 ? <GlowType text="Review the diff and fix the flaky test" size={19} weight={450} start={340} cps={24} seed="cm" glow={C.blue} style={{ lineHeight: "24px" }} /> : undefined}
          />
        </div>
        {/* provider picker */}
        <div
          style={{
            position: "absolute",
            left: 520,
            top: 584 - 218,
            width: 440,
            height: 218,
            borderRadius: 22,
            background: "#fff",
            boxShadow: "0 40px 90px rgba(0,0,0,0.45), 0 0 0 1px rgba(15,16,18,0.06)",
            padding: 12,
            boxSizing: "border-box",
            fontFamily: FONT,
            opacity: open,
            transform: `translateY(${(1 - open) * 18}px) scale(${lerp(0.96, 1, open)})`,
            transformOrigin: "0 100%",
          }}
        >
          <div style={{ fontSize: 12.5, letterSpacing: "0.1em", fontWeight: 700, color: C.mute, padding: "10px 18px 10px" }}>PROVIDER</div>
          {row(false, <OpenAIIcon size={22} />, "GPT-5.6 Sol", "OpenAI")}
          {row(hl2 > 0.5, <ClaudeIcon size={24} />, "Claude Code", "Local CLI", <StatusPill kind="done" label="Ready" />)}
        </div>
        {/* sent message */}
        <div
          style={{
            position: "absolute",
            left: 1010,
            top: 420,
            width: 400,
            padding: "16px 20px",
            borderRadius: 20,
            background: "#fff",
            fontFamily: FONT,
            fontSize: 18,
            color: C.ink,
            boxShadow: "0 24px 60px rgba(0,0,0,0.35)",
            opacity: sent,
            transform: `translateY(${(1 - sent) * 30}px) scale(${lerp(0.94, 1, sent)})`,
            filter: sent < 0.98 ? `blur(${(1 - sent) * 8}px)` : undefined,
          }}
        >
          Review the diff and fix the flaky test
        </div>
        <div style={{ position: "absolute", left: 1010, top: 486, opacity: prog(f, 424, 16) }}>
          <div style={{ display: "inline-flex", background: "rgba(255,255,255,0.12)", borderRadius: 999, padding: "8px 16px", backdropFilter: "blur(10px)" }}>
            <StatusPill kind="working" pulse={0.5 + 0.5 * Math.sin(f / 6)} style={{ color: "#8fd8ff" }} />
          </div>
        </div>
        <Cursor
          keys={[
            { f: 160, x: 1330, y: 880, mode: "arrow" },
            { f: 238, x: 640, y: 614, mode: "arrow" },
            { f: 262, x: 640, y: 614 },
            { f: 294, x: 770, y: 540 },
            { f: 316, x: 770, y: 540 },
            { f: 338, x: 720, y: 566, mode: "ibeam" },
            { f: 392, x: 1000, y: 570, mode: "ibeam" },
            { f: 410, x: 1366, y: 614, mode: "arrow" },
          ]}
          clicks={[248, 304, 410]}
        />
      </Camera>
      <div style={{ position: "absolute", left: 0, right: 0, top: 910, display: "flex", justifyContent: "center" }}>
        <RiseText text="One picker. Every provider." size={64} weight={600} color="#fff" delay={176} stagger={1.1} drift={0} outAt={400} />
      </div>
    </AbsoluteFill>
  );
};

const Field: React.FC<{ label: string; value?: string; ph?: string; hl: number; mono?: boolean }> = ({ label, value, ph, hl, mono }) => (
  <div style={{ marginBottom: 20 }}>
    <div style={{ fontSize: 14, fontWeight: 600, color: C.ink2, marginBottom: 8 }}>{label}</div>
    <div
      style={{
        height: 52,
        borderRadius: 14,
        border: `1.5px solid ${hl > 0.02 ? C.blue : "rgba(15,16,18,0.1)"}`,
        boxShadow: hl > 0.02 ? `0 0 0 ${6 * hl}px rgba(47,107,255,${0.16 * hl})` : undefined,
        background: "#fafaf9",
        display: "flex",
        alignItems: "center",
        padding: "0 16px",
        fontFamily: mono ? MONO : FONT,
        fontSize: 17,
        color: value ? C.ink : C.mute,
      }}
    >
      {value ?? ph}
    </div>
  </div>
);

const PhaseC: React.FC = () => {
  const f = useCurrentFrame();
  const g = f - 420;
  const hl = (a: number) => prog(g, a, 14) * (1 - prog(g, a + 46, 14));
  const line = (txt: string, delay: number, next?: number) => (
    <div style={{ opacity: next ? 1 - 0.62 * prog(g, next, 22) : 1 }}>
      <RiseText text={txt} size={118} weight={650} color="#fff" delay={delay} stagger={1.3} drift={0} />
    </div>
  );
  const tilt = prog(g, 0, 150, eInOut);
  const chip = (t: string, d: number) => {
    const p = prog(g, d, 22, eBack);
    return (
      <div key={t} style={{ opacity: p, transform: `translateY(${(1 - p) * 16}px) scale(${lerp(0.9, 1, p)})`, display: "inline-flex", alignItems: "center", gap: 8, background: "rgba(47,107,255,0.09)", color: C.blue, fontWeight: 600, fontSize: 16, padding: "8px 14px", borderRadius: 999 }}>
        <ClaudeIcon size={16} />
        {t}
      </div>
    );
  };
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 140, top: 250, display: "flex", flexDirection: "column", gap: 18 }}>
        {line("Your CLI.", 14, 62)}
        {line("Your config.", 56, 104)}
        {line("Your models.", 98)}
      </div>
      <div style={{ position: "absolute", left: 880, top: 96, perspective: 2800, transform: "scale(1.2)", transformOrigin: "0 0" }}>
        <div
          style={{
            width: 780,
            padding: "34px 38px 22px",
            borderRadius: 30,
            background: "#fff",
            fontFamily: FONT,
            boxShadow: "0 60px 120px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.4)",
            transform: `rotateY(${lerp(-24, -7, tilt)}deg) rotateX(${lerp(8, 3, tilt)}deg) translateX(${lerp(120, 0, prog(g, 0, 40))}px)`,
            opacity: prog(g, 0, 22),
            transformOrigin: "50% 50%",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 28 }}>
            <div style={{ width: 54, height: 54, borderRadius: 16, background: "#f4f3f0", display: "grid", placeItems: "center" }}><ClaudeIcon size={32} /></div>
            <div style={{ fontSize: 30, fontWeight: 650, color: C.ink, letterSpacing: "-0.02em" }}>Claude Code</div>
            <div style={{ flex: 1 }} />
            <StatusPill kind="done" label="Ready" style={{ fontSize: 16 }} />
          </div>
          <Field label="Executable" value="claude" hl={hl(18)} mono />
          <Field label="Config directory" value="~/.claude" hl={hl(60)} mono />
          <Field label="Launch arguments" ph="Optional" hl={hl(72)} mono />
          <div style={{ fontSize: 14, fontWeight: 600, color: C.ink2, margin: "6px 0 10px" }}>Custom models</div>
          <div
            style={{
              borderRadius: 16,
              border: `1.5px solid ${hl(102) > 0.02 ? C.blue : "rgba(15,16,18,0.1)"}`,
              boxShadow: hl(102) > 0.02 ? `0 0 0 ${6 * hl(102)}px rgba(47,107,255,${0.16 * hl(102)})` : undefined,
              padding: 16,
              background: "#fafaf9",
            }}
          >
            <div style={{ fontSize: 13, color: C.mute, marginBottom: 12, fontWeight: 500 }}>Discovered from your CLI</div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {chip("Opus 5.5", 112)}
              {chip("Sonnet 5.5", 120)}
              {chip("Haiku 5.5", 128)}
              <div style={{ opacity: prog(g, 140, 18), color: C.mute, border: "1.5px dashed rgba(15,16,18,0.2)", fontWeight: 600, fontSize: 16, padding: "8px 14px", borderRadius: 999 }}>+ Add model</div>
            </div>
          </div>
        </div>
      </div>
      {/* D — lock rule */}
      <div style={{ position: "absolute", left: 0, right: 0, top: 920, display: "flex", justifyContent: "center" }}>
        {(() => {
          const p = prog(g, 168, 26, eBack);
          return (
            <div style={{ display: "inline-flex", alignItems: "center", gap: 14, background: "#fff", color: C.ink, fontFamily: FONT, fontWeight: 600, fontSize: 36, padding: "18px 36px 18px 26px", borderRadius: 999, boxShadow: "0 30px 60px rgba(0,0,0,0.4)", opacity: p, transform: `translateY(${(1 - p) * 30}px) rotate(${lerp(-3, 0, p)}deg) scale(${lerp(0.9, 1, p)})` }}>
              <span style={{ width: 44, height: 44, borderRadius: 14, background: C.clay, display: "grid", placeItems: "center", color: "#fff" }}><LockIcon size={24} /></span>
              Locked once the first prompt is sent.
            </div>
          );
        })()}
      </div>
    </AbsoluteFill>
  );
};

export const ClaudeScene: React.FC = () => (
  <AbsoluteFill>
    <DarkBG hue="clay" />
    <Layer a={0} b={178} fin={6} fout={26}><PhaseA /></Layer>
    <Layer a={146} b={444} fin={26} fout={26}><PhaseB /></Layer>
    <Layer a={418} b={696} fin={26} fout={30}><PhaseC /></Layer>
  </AbsoluteFill>
);
