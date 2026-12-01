import React from "react";
import { AbsoluteFill, Sequence, useCurrentFrame } from "remotion";
import { C, FONT, MONO, eBack, eInOut, eOut } from "../theme";
import { H, W } from "../timeline";
import { Cursor, DarkBG, GlowType, RiseText, lerp, prog } from "../lib/motion";
import { Camera2, Drift, GatherLine, PixelBurst, Ring, StepWhip, TScene } from "../lib/fx";
import { CheckCircle, ClaudeIcon, Composer, LockIcon, ModelChip, OpenAIIcon, StatusPill } from "../lib/ui";

// ── Scene 3 — Claude Code provider (PR #151): ONE continuous camera shot ─────
// headline → zoom through the icon → macro push to the composer chip → picker → the typed prompt LIFTS OUT of the
// composer and becomes the sent bubble (shared element) → streaming reply with diff stats → whip-pan to a tilted
// settings plane whose fields highlight in sync with the lines on screen → pull back, lock rule slaps in.

const PhaseA: React.FC = () => {
  const f = useCurrentFrame();
  const tile = prog(f, 2, 46, eBack);
  return (
    <AbsoluteFill>
      <Drift dur={190} push={0.08} pan={[30, -10]}>
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 46 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 44 }}>
              <div style={{ width: 190, height: 190, borderRadius: 52, background: "#fff", display: "grid", placeItems: "center", boxShadow: "0 40px 80px rgba(255,120,60,0.4)", transform: `scale(${lerp(0.3, 1, tile)}) rotate(${lerp(-90, 0, tile)}deg)`, opacity: prog(f, 2, 12) }}>
                <div style={{ transform: `rotate(${f * 1.2}deg)` }}><ClaudeIcon size={118} /></div>
              </div>
              <StepWhip words={["Claude", "Code"]} size={200} weight={650} color="#fff" delay={14} step={10} dist={700} />
            </div>
            <GlowType text="is now a Sparky provider." size={76} weight={500} color="rgba(255,255,255,0.88)" glow="#ff9b6e" start={64} cps={19} seed="cp" />
          </div>
        </AbsoluteFill>
      </Drift>
      <Ring at={10} x={W / 2 - 470} y={H / 2 - 40} r={420} color="#ff9b6e" />
    </AbsoluteFill>
  );
};

const Field: React.FC<{ label: string; value?: string; ph?: string; hl: number }> = ({ label, value, ph, hl }) => (
  <div style={{ marginBottom: 20 }}>
    <div style={{ fontSize: 14, fontWeight: 600, color: C.ink2, marginBottom: 8 }}>{label}</div>
    <div style={{ height: 52, borderRadius: 14, border: `1.5px solid ${hl > 0.02 ? C.blue : "rgba(15,16,18,0.1)"}`, boxShadow: hl > 0.02 ? `0 0 0 ${7 * hl}px rgba(47,107,255,${0.16 * hl})` : undefined, background: "#fafaf9", display: "flex", alignItems: "center", padding: "0 16px", fontFamily: MONO, fontSize: 17, color: value ? C.ink : C.mute }}>{value ?? ph}</div>
  </div>
);

// g = frame within this phase (scene frame − 150)
const PhaseBC: React.FC = () => {
  const g = useCurrentFrame();
  // composer geometry (world coords)
  const CL = 560, CT = 640, CWD = 960;
  const open = prog(g, 90, 14, eBack) * (1 - prog(g, 146, 12, eInOut));
  const swap = prog(g, 146, 16, eOut);
  const hl2 = prog(g, 124, 8) * (1 - prog(g, 144, 6));
  const chipW = lerp(176, 296, swap);
  const typedAt = 172;
  const send = prog(g, 252, 34, eInOut); // text lifts out and becomes the bubble
  const bubbleOn = g >= 252;
  const tilt = (a: number) => lerp(-24, -6, prog(g, 330, 140, eInOut)) * a;

  const chip = (
    <div style={{ position: "relative", width: chipW, height: 38 }}>
      <div style={{ position: "absolute", left: 0, top: 0, opacity: 1 - swap, filter: swap > 0.02 ? `blur(${swap * 6}px)` : undefined }}><ModelChip icon={<OpenAIIcon size={20} />} label="GPT-5.6 Sol" /></div>
      <div style={{ position: "absolute", left: 0, top: 0, opacity: swap, filter: swap < 0.98 ? `blur(${(1 - swap) * 6}px)` : undefined, whiteSpace: "nowrap" }}><ModelChip icon={<ClaudeIcon size={20} />} label="Claude Code · Opus 5.5" /></div>
    </div>
  );
  const row = (hl: boolean, icon: React.ReactNode, name: string, sub: string, badge?: React.ReactNode) => (
    <div style={{ height: 64, display: "flex", alignItems: "center", gap: 14, padding: "0 18px", borderRadius: 14, background: hl ? "rgba(47,107,255,0.09)" : "transparent" }}>
      <div style={{ width: 38, height: 38, borderRadius: 11, background: "#f3f3f1", display: "grid", placeItems: "center" }}>{icon}</div>
      <div style={{ flex: 1 }}><div style={{ fontSize: 18, fontWeight: 600, color: C.ink }}>{name}</div><div style={{ fontSize: 13.5, color: C.mute }}>{sub}</div></div>
      {badge}
    </div>
  );
  const item = (at: number) => prog(g, at, 22, eBack);
  const tool = (at: number, label: string, detail: React.ReactNode, doneAt: number) => {
    const p = item(at);
    const done = prog(g, doneAt, 10);
    return (
      <div style={{ opacity: p, transform: `translateY(${(1 - p) * 26}px) scale(${lerp(0.96, 1, p)})`, display: "flex", alignItems: "center", gap: 12, background: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 14, padding: "12px 16px", marginBottom: 12, color: "#fff", fontFamily: FONT, fontSize: 18 }}>
        <span style={{ width: 22, height: 22, display: "grid", placeItems: "center", position: "relative" }}>
          <span style={{ position: "absolute", inset: 0, border: "2.5px solid rgba(255,255,255,0.25)", borderTopColor: "#ff9b6e", borderRadius: "50%", transform: `rotate(${g * 12}deg)`, opacity: 1 - done }} />
          <span style={{ position: "absolute", opacity: done, color: "#5ee0a0" }}><CheckCircle size={22} /></span>
        </span>
        <span style={{ fontWeight: 600 }}>{label}</span>
        <span style={{ fontFamily: MONO, fontSize: 16, opacity: 0.8 }}>{detail}</span>
      </div>
    );
  };
  const hlA = (a: number) => prog(g, a, 14) * (1 - prog(g, a + 52, 14));

  return (
    <AbsoluteFill>
      <Camera2
        keys={[
          { f: 0, px: 1040, py: 700, s: 1.0 },
          { f: 62, px: 780, py: 690, s: 2.0 },
          { f: 156, px: 900, py: 690, s: 1.6 },
          { f: 250, px: 1040, py: 560, s: 1.5 },
          { f: 300, px: 1040, py: 460, s: 1.5 },
          { f: 352, px: 1040, py: 430, s: 1.45 },
          { f: 408, px: 1990, py: 520, s: 1.2 },
          { f: 490, px: 2010, py: 540, s: 1.3 },
          { f: 546, px: 1960, py: 520, s: 1.1 },
        ]}
      >
        <div style={{ position: "absolute", inset: 0, opacity: 1 - prog(g, 372, 34, eInOut) }}>
        {/* composer */}
        <div style={{ position: "absolute", left: CL, top: CT }}>
          <Composer
            width={CWD}
            model={chip}
            text={
              g >= typedAt && !bubbleOn ? (
                <GlowType text="Review the diff and fix the flaky test" size={19} weight={450} start={typedAt} cps={24} seed="cm" glow={C.blue} style={{ lineHeight: "24px" }} />
              ) : undefined
            }
          />
        </div>
        {/* picker */}
        <div style={{ position: "absolute", left: 570, top: 706 - 218, width: 440, height: 218, borderRadius: 22, background: "#fff", boxShadow: "0 40px 90px rgba(0,0,0,0.45), 0 0 0 1px rgba(15,16,18,0.06)", padding: 12, boxSizing: "border-box", fontFamily: FONT, opacity: open, transform: `translateY(${(1 - open) * 18}px) scale(${lerp(0.96, 1, open)})`, transformOrigin: "0 100%" }}>
          <div style={{ fontSize: 12.5, letterSpacing: "0.1em", fontWeight: 700, color: C.mute, padding: "10px 18px" }}>PROVIDER</div>
          {row(false, <OpenAIIcon size={22} />, "GPT-5.6 Sol", "OpenAI")}
          {row(hl2 > 0.5, <ClaudeIcon size={24} />, "Claude Code", "Local CLI", <StatusPill kind="done" label="Ready" />)}
        </div>
        {/* the prompt lifts out of the composer and becomes the sent bubble */}
        {bubbleOn && (
          <div style={{ position: "absolute", left: lerp(600, 1060, send), top: lerp(672, 160, send), width: lerp(520, 460, send), padding: `${lerp(0, 16, send)}px ${lerp(0, 20, send)}px`, borderRadius: lerp(8, 20, send), background: `rgba(255,255,255,${send})`, fontFamily: FONT, fontSize: 19, color: C.ink, boxShadow: `0 ${24 * send}px ${60 * send}px rgba(0,0,0,${0.35 * send})`, transform: `scale(${lerp(1, 1.0, send)})`, whiteSpace: "nowrap" }}>
            Review the diff and fix the flaky test
          </div>
        )}
        {/* streaming reply */}
        <div style={{ position: "absolute", left: 560, top: 250, width: 640 }}>
          <div style={{ opacity: item(272), marginBottom: 16, display: "inline-flex", background: "rgba(255,255,255,0.1)", borderRadius: 999, padding: "8px 16px" }}>
            {g < 352 ? <StatusPill kind="working" pulse={0.5 + 0.5 * Math.sin(g / 6)} style={{ color: "#8fd8ff" }} /> : <StatusPill kind="done" icon style={{ color: "#5ee0a0" }} />}
          </div>
          {tool(284, "Read", "src/flaky.test.ts", 304)}
          {tool(306, "Edit", <><span style={{ color: "#5ee0a0" }}>+6</span> <span style={{ color: "#ff8a8a" }}>−2</span> src/flaky.test.ts</>, 330)}
          <div style={{ opacity: item(334), transform: `translateY(${(1 - item(334)) * 18}px)`, color: "rgba(255,255,255,0.9)", fontFamily: FONT, fontSize: 20, lineHeight: 1.45, marginTop: 6 }}>
            The fixture resolved before the timer fired. Awaiting the clock makes the test deterministic.
          </div>
        </div>
        </div>
        {/* settings plane (world, far right) */}
        <div style={{ position: "absolute", left: 1880, top: 150, perspective: 2400 }}>
          <div style={{ width: 800, padding: "34px 38px 22px", borderRadius: 30, background: "#fff", fontFamily: FONT, boxShadow: "0 60px 120px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.4)", transform: `rotateY(${tilt(1)}deg) rotateX(${lerp(8, 2, prog(g, 330, 140, eInOut))}deg)` }}>
            <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 28 }}>
              <div style={{ width: 54, height: 54, borderRadius: 16, background: "#f4f3f0", display: "grid", placeItems: "center" }}><ClaudeIcon size={32} /></div>
              <div style={{ fontSize: 30, fontWeight: 650, color: C.ink, letterSpacing: "-0.02em" }}>Claude Code</div>
              <div style={{ flex: 1 }} />
              <StatusPill kind="done" label="Ready" style={{ fontSize: 16 }} />
            </div>
            <Field label="Executable" value="claude" hl={hlA(408)} />
            <Field label="Config directory" value="~/.claude" hl={hlA(444)} />
            <Field label="Launch arguments" ph="Optional" hl={hlA(456)} />
            <div style={{ fontSize: 14, fontWeight: 600, color: C.ink2, margin: "6px 0 10px" }}>Custom models</div>
            <div style={{ borderRadius: 16, border: `1.5px solid ${hlA(486) > 0.02 ? C.blue : "rgba(15,16,18,0.1)"}`, boxShadow: hlA(486) > 0.02 ? `0 0 0 ${7 * hlA(486)}px rgba(47,107,255,${0.16 * hlA(486)})` : undefined, padding: 16, background: "#fafaf9" }}>
              <div style={{ fontSize: 13, color: C.mute, marginBottom: 12, fontWeight: 500 }}>Discovered from your CLI</div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                {["Opus 5.5", "Sonnet 5.5", "Haiku 5.5"].map((t, i) => {
                  const p = prog(g, 480 + i * 8, 22, eBack);
                  return <div key={t} style={{ opacity: p, transform: `translateY(${(1 - p) * 16}px) scale(${lerp(0.85, 1, p)})`, display: "inline-flex", alignItems: "center", gap: 8, background: "rgba(47,107,255,0.09)", color: C.blue, fontWeight: 600, fontSize: 16, padding: "8px 14px", borderRadius: 999 }}><ClaudeIcon size={16} />{t}</div>;
                })}
                <div style={{ opacity: prog(g, 506, 18), color: C.mute, border: "1.5px dashed rgba(15,16,18,0.2)", fontWeight: 600, fontSize: 16, padding: "8px 14px", borderRadius: 999 }}>+ Add model</div>
              </div>
            </div>
          </div>
        </div>
        <Cursor
          keys={[
            { f: 0, x: 1700, y: 900, mode: "arrow" },
            { f: 72, x: 672, y: 733, mode: "arrow" },
            { f: 106, x: 672, y: 733 },
            { f: 136, x: 790, y: 628 },
            { f: 160, x: 790, y: 628 },
            { f: 176, x: 760, y: 690, mode: "ibeam" },
            { f: 236, x: 1100, y: 690, mode: "ibeam" },
            { f: 250, x: 1479, y: 733, mode: "arrow" },
            { f: 300, x: 1560, y: 520 },
          ]}
          clicks={[88, 140, 252]}
          opacity={1 - prog(g, 292, 18)}
        />
        <Cursor
          keys={[{ f: 392, x: 2400, y: 150, mode: "arrow" }, { f: 420, x: 2210, y: 330 }, { f: 452, x: 2230, y: 440 }, { f: 488, x: 2260, y: 700 }]}
          clicks={[420, 456]}
          opacity={prog(g, 392, 10) * (1 - prog(g, 520, 14))}
        />
        <PixelBurst at={252} x={1060} y={180} n={18} size={10} spread={200} colors={["#fff", "#ff9b6e", "#8fd8ff"]} />
      </Camera2>
      {/* screen-space overlays */}
      <div style={{ position: "absolute", left: 0, right: 0, top: 910, display: "flex", justifyContent: "center", opacity: 1 - prog(g, 236, 16) }}>
        <GatherLine words={["One", "picker.", "Every", "provider."]} size={64} weight={600} color="#fff" delay={30} spread={300} outAt={214} seed="pk" />
      </div>
      <div style={{ position: "absolute", left: 110, top: 250, display: "flex", flexDirection: "column", gap: 14 }}>
        {[["Your CLI.", 400], ["Your config.", 440], ["Your models.", 480]].map(([t, a], i) => (
          <div key={t as string} style={{ opacity: i < 2 ? 1 - 0.6 * prog(g, (a as number) + 40, 20) : 1 }}>
            <StepWhip words={(t as string).split(" ")} size={112} color="#fff" delay={a as number} step={7} dist={420} gap={0.22} />
          </div>
        ))}
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 930, display: "flex", justifyContent: "center" }}>
        {(() => {
          const p = prog(g, 508, 26, eBack);
          return (
            <div style={{ display: "inline-flex", alignItems: "center", gap: 14, background: "#fff", color: C.ink, fontFamily: FONT, fontWeight: 600, fontSize: 36, padding: "18px 36px 18px 26px", borderRadius: 999, boxShadow: "0 30px 60px rgba(0,0,0,0.4)", opacity: p, transform: `translateY(${(1 - p) * 40}px) rotate(${lerp(-4, 0, p)}deg) scale(${lerp(0.88, 1, p)})` }}>
              <span style={{ width: 44, height: 44, borderRadius: 14, background: C.clay, display: "grid", placeItems: "center", color: "#fff" }}><LockIcon size={24} /></span>
              Locked once the first prompt is sent.
            </div>
          );
        })()}
      </div>
    </AbsoluteFill>
  );
};

export const ClaudeShot: React.FC<{ dur: number }> = ({ dur }) => (
  <AbsoluteFill>
    <DarkBG hue="clay" />
    <Sequence from={0} durationInFrames={196} layout="none">
      <TScene dur={196} inF={1} outF={46} outTo={3.4} fx={W / 2 - 470} fy={H / 2 - 40}><PhaseA /></TScene>
    </Sequence>
    <Sequence from={150} durationInFrames={dur - 150} layout="none">
      <TScene dur={dur - 150} inF={40} outF={1} inFrom={0.5}><PhaseBC /></TScene>
    </Sequence>
  </AbsoluteFill>
);
