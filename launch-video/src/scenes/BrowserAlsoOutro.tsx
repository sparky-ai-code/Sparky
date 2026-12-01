import React from "react";
import { AbsoluteFill, Img, random, staticFile, useCurrentFrame } from "remotion";
import { C, FONT, MONO, eBack, eInOut, eOut } from "../theme";
import { H, STATS, W } from "../timeline";
import { Cursor, DarkBG, GlowType, IriBG, PaperBG, RiseText, RollNumber, lerp, prog } from "../lib/motion";
import { Layer } from "../lib/layer";
import { StatusPill, Toggle } from "../lib/ui";

// The 13 tool names are read straight from apps/server tools.ts (preview_* MCP tools).
const TOOLS = [
  "preview_open", "preview_status", "preview_navigate", "preview_snapshot", "preview_click",
  "preview_type", "preview_press", "preview_scroll", "preview_wait_for",
  "preview_evaluate", "preview_resize", "preview_recording_start", "preview_recording_stop",
];
const ROWS = [5, 4, 4];
const CW = 330;
const CH = 96;
const GAP = 20;

const chipPos = (i: number) => {
  let r = 0;
  let k = i;
  while (k >= ROWS[r]) { k -= ROWS[r]; r++; }
  const rowW = ROWS[r] * CW + (ROWS[r] - 1) * GAP;
  return { x: (W - rowW) / 2 + k * (CW + GAP), y: 470 + r * (CH + GAP) };
};

// ── Scene 7 — 13 browser tools, one contract (PR #154) ───────────────────────
// Technique: scattered chips snap into a uniform grid (inconsistent → consistent, literally the PR),
// tags slap on, then an agent cursor sweeps the grid lighting each tool (multiplayer-cursor sweep, snapcn).
export const BrowserScene: React.FC = () => {
  const f = useCurrentFrame();
  const tag = (t: string, d: number, c: string) => {
    const p = prog(f, d, 22, eBack);
    return (
      <div key={t} style={{ opacity: p, transform: `translateY(${(1 - p) * 22}px) rotate(${lerp(-6, 0, p)}deg) scale(${lerp(0.9, 1, p)})`, background: c, color: "#fff", fontFamily: MONO, fontWeight: 700, fontSize: 32, padding: "10px 24px 12px", borderRadius: 14 }}>{t}</div>
    );
  };
  const sweep = TOOLS.map((_, i) => 236 + i * 7);
  const curKeys = TOOLS.map((_, i) => {
    const p = chipPos(i);
    return { f: sweep[i], x: p.x + CW * 0.7, y: p.y + CH * 0.62 };
  });
  return (
    <AbsoluteFill>
      <DarkBG hue="blue" />
      <div style={{ position: "absolute", left: 0, right: 0, top: 140, display: "flex", justifyContent: "center", gap: 36, alignItems: "baseline" }}>
        <RiseText text="13 browser tools." size={140} color="#fff" delay={4} stagger={1.1} hi={[[0, 2, "#7fdcff"]]} drift={0.02} />
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 332, display: "flex", justifyContent: "center", gap: 16 }}>
        {tag("tabId", 150, C.blue)}
        {tag("timeoutMs", 164, "#8b5cf6")}
        <div style={{ fontFamily: FONT, fontSize: 34, color: "rgba(255,255,255,0.75)", fontWeight: 500, alignSelf: "center", marginLeft: 12, opacity: prog(f, 184, 20) }}>on every tool.</div>
      </div>
      {TOOLS.map((t, i) => {
        const p = chipPos(i);
        const d = 40 + i * 4;
        const a = prog(f, d, 44, eBack);
        const sx = (random(`bx${i}`) - 0.5) * 1700;
        const sy = (random(`by${i}`) - 0.5) * 900;
        const rot = (random(`br${i}`) - 0.5) * 60 * (1 - a);
        const hl = prog(f, sweep[i] - 4, 8) * (1 - prog(f, sweep[i] + 10, 22));
        return (
          <div
            key={t}
            style={{
              position: "absolute",
              left: p.x + sx * (1 - a),
              top: p.y + sy * (1 - a),
              width: CW,
              height: CH,
              borderRadius: 24,
              background: `rgba(${lerp(255, 47, hl)},${lerp(255, 107, hl)},255,${lerp(0.08, 0.5, hl)})`,
              border: `1.5px solid rgba(255,255,255,${lerp(0.16, 0.6, hl)})`,
              boxShadow: hl > 0.05 ? `0 0 ${50 * hl}px rgba(80,160,255,${0.7 * hl})` : undefined,
              transform: `rotate(${rot}deg) scale(${lerp(0.7, 1, a) * (1 + 0.04 * hl)})`,
              opacity: Math.min(1, a * 2.2),
              filter: a < 0.98 ? `blur(${(1 - a) * 14}px)` : undefined,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontFamily: MONO,
              fontSize: 25,
              color: "#fff",
              letterSpacing: "-0.01em",
            }}
          >
            {t}
          </div>
        );
      })}
      <div style={{ position: "absolute", left: 0, right: 0, top: 900, display: "flex", justifyContent: "center", fontFamily: FONT, fontSize: 36, color: "rgba(255,255,255,0.7)", fontWeight: 500, opacity: prog(f, 210, 24) }}>
        click · type · scroll · wait_for now share one targeting contract.
      </div>
      <Cursor keys={[{ f: 210, x: 1700, y: 900, mode: "arrow" }, ...curKeys]} tag="Agent" tagColor="#2f6bff" opacity={prog(f, 214, 10) * (1 - prog(f, 350, 16))} />
    </AbsoluteFill>
  );
};

// ── Scene 8 — also in 1.5.1 (PRs #162, #153) ─────────────────────────────────
export const AlsoScene: React.FC = () => {
  const f = useCurrentFrame();
  const off = prog(f, 96, 26, eBack);
  const feed = Math.min(f, 96) * 1.5 + (f > 96 ? 0 : 0);
  const newPill = prog(f, 132, 22, eBack);
  const strike = prog(f, 112, 18, eInOut);
  const gone = prog(f, 138, 28, eInOut);
  const removedTag = prog(f, 150, 22, eBack);
  const card: React.CSSProperties = { width: 800, height: 470, borderRadius: 30, background: "#fff", boxShadow: "0 50px 110px rgba(30,40,80,0.14), 0 0 0 1px rgba(15,16,18,0.05)", fontFamily: FONT, position: "relative", overflow: "hidden" };
  return (
    <AbsoluteFill>
      <PaperBG />
      <div style={{ position: "absolute", left: 0, right: 0, top: 160, display: "flex", justifyContent: "center" }}>
        <RiseText text="Also in 1.5.1" size={100} delay={0} stagger={1.2} hi={[[8, 13, C.blue]]} drift={0.02} />
      </div>
      <div style={{ position: "absolute", left: 100, top: 410, opacity: prog(f, 14, 22), transform: `translateY(${(1 - prog(f, 14, 28)) * 40}px)` }}>
        <div style={card}>
          <div style={{ padding: "34px 40px", display: "flex", alignItems: "center", gap: 20 }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 28, fontWeight: 650, color: C.ink }}>Auto-scroll threads</div>
              <div style={{ fontSize: 19, color: C.mute, marginTop: 8, lineHeight: 1.4 }}>Keep the conversation at the latest message as new content arrives.</div>
            </div>
            <Toggle on={1 - off} w={92} />
          </div>
          <div style={{ position: "absolute", left: 40, right: 40, top: 190, bottom: 30, borderRadius: 18, background: "#f6f6f5", overflow: "hidden", border: `1px solid ${C.line}` }}>
            <div style={{ position: "absolute", left: 22, right: 22, top: 20 - feed }}>
              {Array.from({ length: 16 }).map((_, i) => (
                <div key={i} style={{ height: 14 + (i % 3) * 2, width: `${58 + ((i * 37) % 38)}%`, borderRadius: 7, background: i % 4 === 0 ? "rgba(47,107,255,0.22)" : "rgba(15,16,18,0.11)", marginBottom: 20 }} />
              ))}
            </div>
            <div style={{ position: "absolute", left: "50%", bottom: 18, transform: `translateX(-50%) translateY(${(1 - newPill) * 20}px) scale(${lerp(0.85, 1, newPill)})`, opacity: newPill, background: C.ink, color: "#fff", fontSize: 17, fontWeight: 600, padding: "9px 18px", borderRadius: 999 }}>New messages ↓</div>
          </div>
        </div>
      </div>
      <div style={{ position: "absolute", left: 1020, top: 410, opacity: prog(f, 30, 22), transform: `translateY(${(1 - prog(f, 30, 28)) * 40}px)` }}>
        <div style={card}>
          <div style={{ padding: "34px 40px" }}>
            <div style={{ fontSize: 28, fontWeight: 650, color: C.ink }}>Built-in Ask tool</div>
            <div style={{ fontSize: 19, color: C.mute, marginTop: 8 }}>The assistant's <span style={{ fontFamily: MONO }}>ask_user</span> tool and its Plan/Build exposure.</div>
          </div>
          <div style={{ position: "absolute", left: 40, right: 40, top: 190, bottom: 30, borderRadius: 18, background: "#f6f6f5", border: `1px solid ${C.line}`, display: "grid", placeItems: "center" }}>
            <div style={{ position: "relative", opacity: 1 - gone, transform: `scale(${1 - gone * 0.2})`, filter: gone > 0.02 ? `blur(${gone * 14}px)` : undefined }}>
              <div style={{ fontFamily: MONO, fontSize: 52, fontWeight: 600, color: C.ink, padding: "18px 36px", background: "#fff", borderRadius: 20, boxShadow: "0 12px 30px rgba(15,16,18,0.1)", border: `1px solid ${C.line}` }}>
                ask_user
                <div style={{ position: "absolute", left: 30, top: "52%", height: 5, borderRadius: 3, background: C.red, width: `calc(${strike * 100}% - 60px)` }} />
              </div>
            </div>
            <div style={{ position: "absolute", display: "flex", gap: 18, opacity: removedTag }}>
              <div style={{ transform: `rotate(${lerp(-10, -3, removedTag)}deg) scale(${lerp(1.5, 1, removedTag)})`, background: C.red, color: "#fff", fontWeight: 700, fontSize: 50, padding: "12px 34px 16px", borderRadius: 18, boxShadow: "0 20px 40px rgba(239,68,68,0.35)" }}>Removed</div>
            </div>
            <div style={{ position: "absolute", bottom: 22, right: 28, fontFamily: MONO, fontSize: 20, fontWeight: 600, opacity: prog(f, 170, 20) }}>
              <span style={{ color: "#059669" }}>+11</span> <span style={{ color: C.red }}>−104</span>
            </div>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ── Scene 9 — the week in numbers + end card ─────────────────────────────────
export const OutroScene: React.FC = () => {
  const f = useCurrentFrame();
  const stats = [
    { v: String(STATS.prs), l: "pull requests", c: C.ink, d: 18 },
    { v: String(STATS.files), l: "files changed", c: C.ink, d: 36 },
    { v: "+" + STATS.added.toLocaleString("en-US"), l: "lines added", c: "#059669", d: 54 },
    { v: "−" + STATS.removed.toLocaleString("en-US"), l: "lines removed", c: C.red, d: 72 },
  ];
  return (
    <AbsoluteFill>
      <IriBG wash={0.35} />
      <Layer a={0} b={236} fin={20} fout={30}>
        <div style={{ position: "absolute", left: 0, right: 0, top: 250, display: "flex", justifyContent: "center" }}>
          <RiseText text="Last 7 days, merged to main." size={72} weight={550} color={C.ink2} delay={0} stagger={0.9} drift={0.02} />
        </div>
        <div style={{ position: "absolute", left: 0, right: 0, top: 480, display: "flex", justifyContent: "center", gap: 90 }}>
          {stats.map((s) => (
            <div key={s.l} style={{ textAlign: "center", opacity: prog(f, s.d, 14) }}>
              <RollNumber text={s.v} start={s.d} size={176} color={s.c} />
              <div style={{ fontFamily: FONT, fontSize: 32, color: C.ink2, fontWeight: 500, marginTop: 6, opacity: prog(f, s.d + 50, 20) }}>{s.l}</div>
            </div>
          ))}
        </div>
      </Layer>
      <Layer a={214} b={498} fin={34} fout={1}>
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 18, marginTop: -40 }}>
            <Img src={staticFile("symbol.png")} style={{ width: 260, height: 260, mixBlendMode: "multiply", transform: `scale(${lerp(0.8, 1, prog(f, 216, 40, eBack))})`, filter: prog(f, 216, 30) < 0.98 ? `blur(${(1 - prog(f, 216, 30)) * 14}px)` : undefined }} />
            <div style={{ display: "flex", alignItems: "center", gap: 30 }}>
              <RiseText text="Sparky" size={170} weight={650} delay={238} stagger={1.6} drift={0.03} driftDur={300} />
              <div style={{ transform: `rotate(${lerp(-14, -3, prog(f, 280, 26, eBack))}deg) scale(${lerp(1.6, 1, prog(f, 280, 26, eBack))})`, opacity: Math.min(1, prog(f, 280, 26, eBack) * 3), background: C.blue, color: "#fff", fontFamily: FONT, fontWeight: 700, fontSize: 74, padding: "6px 30px 10px", borderRadius: 20, boxShadow: "0 24px 44px rgba(47,107,255,0.4)" }}>1.5.1</div>
            </div>
            <div style={{ fontFamily: FONT, fontSize: 50, color: C.ink2, fontWeight: 500, opacity: prog(f, 312, 24), transform: `translateY(${(1 - prog(f, 312, 28)) * 16}px)` }}>sparky.llc</div>
          </div>
        </AbsoluteFill>
      </Layer>
    </AbsoluteFill>
  );
};
