import React from "react";
import { AbsoluteFill, Img, random, staticFile, useCurrentFrame } from "remotion";
import { C, FONT, MONO, eBack, eInOut, eOut } from "../theme";
import { H, STATS, W } from "../timeline";
import { Cursor, DarkBG, IriBG, PaperBG, RiseText, RollNumber, lerp, prog } from "../lib/motion";
import { Camera2, Drift, Echo, GatherLine, PixelBurst, Ring, SoftField, StepWhip } from "../lib/fx";
import { Toggle } from "../lib/ui";

// ── Scene 7 — 13 browser tools, one contract (PR #154) ───────────────────────
const TOOLS = ["preview_open", "preview_status", "preview_navigate", "preview_snapshot", "preview_click", "preview_type", "preview_press", "preview_scroll", "preview_wait_for", "preview_evaluate", "preview_resize", "preview_recording_start", "preview_recording_stop"];
const ROWS = [5, 4, 4];
const CW = 330, CH = 96, GAP = 20;
const chipPos = (i: number) => {
  let r = 0, k = i;
  while (k >= ROWS[r]) { k -= ROWS[r]; r++; }
  const rowW = ROWS[r] * CW + (ROWS[r] - 1) * GAP;
  return { x: (W - rowW) / 2 + k * (CW + GAP), y: 470 + r * (CH + GAP) };
};

export const BrowserShot: React.FC<{ dur: number }> = ({ dur }) => {
  const g = useCurrentFrame();
  const flat = prog(g, 40, 200, eInOut);
  const rx = lerp(62, 8, flat);
  const rz = lerp(-20, 0, flat);
  const sc = lerp(0.82, 1.0, flat);
  const sweep = TOOLS.map((_, i) => 250 + i * 7);
  const tag = (t: string, d: number, c: string) => {
    const p = prog(g, d, 22, eBack);
    return <div key={t} style={{ opacity: p, transform: `translateY(${(1 - p) * 22}px) rotate(${lerp(-6, 0, p)}deg) scale(${lerp(0.9, 1, p)})`, background: c, color: "#fff", fontFamily: MONO, fontWeight: 700, fontSize: 32, padding: "10px 24px 12px", borderRadius: 14 }}>{t}</div>;
  };
  return (
    <AbsoluteFill>
      <DarkBG hue="blue" />
      <Drift dur={dur} push={0.06} pan={[-20, 10]}>
        <div style={{ position: "absolute", left: 0, right: 0, top: 70, display: "flex", justifyContent: "center", alignItems: "baseline", gap: 40 }}>
          <Echo at={14} dur={40}>{() => <span style={{ fontFamily: FONT, fontSize: 240, fontWeight: 750, color: "#7fdcff", letterSpacing: "-0.05em", lineHeight: 1 }}>13</span>}</Echo>
          <StepWhip words={["browser", "tools."]} size={130} color="#fff" delay={22} step={8} dist={520} />
        </div>
        <Ring at={50} x={W / 2 - 330} y={210} r={420} color="#7fdcff" />
        <div style={{ position: "absolute", left: 0, right: 0, top: 340, display: "flex", justifyContent: "center", gap: 16 }}>
          {tag("tabId", 170, C.blue)}
          {tag("timeoutMs", 184, "#8b5cf6")}
          <div style={{ fontFamily: FONT, fontSize: 34, color: "rgba(255,255,255,0.75)", fontWeight: 500, alignSelf: "center", marginLeft: 12, opacity: prog(g, 204, 20) }}>on every tool.</div>
        </div>
        {/* the grid lives on a plane that tilts flat while tools fly in from depth */}
        <div style={{ position: "absolute", inset: 0, perspective: 1700 }}>
          <div style={{ position: "absolute", inset: 0, transformStyle: "preserve-3d", transformOrigin: `${W / 2}px 640px`, transform: `rotateX(${rx}deg) rotateZ(${rz}deg) scale(${sc})` }}>
            {TOOLS.map((t, i) => {
              const p = chipPos(i);
              const a = prog(g, 36 + i * 4, 48, eOut);
              const z = (1 - a) * (500 + random(`z${i}`) * 500);
              const hl = prog(g, sweep[i] - 4, 8) * (1 - prog(g, sweep[i] + 10, 22));
              const bob = Math.sin(g / 22 + i * 0.8) * 8 * a;
              return (
                <div key={t} style={{ position: "absolute", left: p.x, top: p.y, width: CW, height: CH, borderRadius: 24, background: `rgba(${lerp(255, 47, hl)},${lerp(255, 107, hl)},255,${lerp(0.09, 0.5, hl)})`, border: `1.5px solid rgba(255,255,255,${lerp(0.18, 0.65, hl)})`, boxShadow: hl > 0.05 ? `0 0 ${50 * hl}px rgba(80,160,255,${0.7 * hl})` : "0 20px 40px rgba(0,0,0,0.25)", transform: `translateZ(${z + bob + hl * 30}px) scale(${1 + 0.05 * hl})`, opacity: Math.min(1, a * 2.5), filter: a < 0.97 ? `blur(${(1 - a) * 12}px)` : undefined, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: MONO, fontSize: 25, color: "#fff" }}>
                  {t}
                  {hl > 0.2 && <span style={{ position: "absolute", right: 12, top: -14, background: "#10b981", color: "#fff", fontSize: 15, fontWeight: 700, borderRadius: 8, padding: "3px 9px", opacity: hl, transform: `translateY(${(1 - hl) * 8}px)` }}>ok</span>}
                </div>
              );
            })}
            <Cursor keys={[{ f: 220, x: 1800, y: 980, mode: "arrow" }, ...TOOLS.map((_, i) => ({ f: sweep[i], x: chipPos(i).x + CW * 0.7, y: chipPos(i).y + CH * 0.62 }))]} tag="Agent" tagColor="#2f6bff" opacity={prog(g, 224, 10) * (1 - prog(g, 360, 16))} />
          </div>
        </div>
        <div style={{ position: "absolute", left: 0, right: 0, top: 930, display: "flex", justifyContent: "center", fontFamily: FONT, fontSize: 36, color: "rgba(255,255,255,0.72)", fontWeight: 500, opacity: prog(g, 236, 24) }}>click · type · scroll · wait_for now share one targeting contract.</div>
      </Drift>
    </AbsoluteFill>
  );
};

// ── Scene 8 — also in 1.5.1 (PRs #162, #153) ─────────────────────────────────
export const AlsoShot: React.FC<{ dur: number }> = ({ dur }) => {
  const g = useCurrentFrame();
  const off = prog(g, 96, 26, eBack);
  const scroll = Math.min(g, 96) * 1.7;
  const strike = prog(g, 112, 18, eInOut);
  const shatter = g >= 142;
  const gone = prog(g, 140, 6);
  const removed = prog(g, 150, 22, eBack);
  const sway = (k: number) => Math.sin(g / 48 + k) * 5;
  const card: React.CSSProperties = { width: 800, height: 470, borderRadius: 30, background: "#fff", boxShadow: "0 50px 110px rgba(30,40,80,0.16), 0 0 0 1px rgba(15,16,18,0.05)", fontFamily: FONT, position: "relative", overflow: "hidden" };
  return (
    <AbsoluteFill>
      <PaperBG />
      <SoftField hue={230} />
      <Camera2 keys={[{ f: 0, px: 960, py: 620, s: 0.98 }, { f: 90, px: 640, py: 640, s: 1.12 }, { f: 150, px: 1420, py: 650, s: 1.4 }, { f: dur, px: 1440, py: 660, s: 1.52 }]} blurK={0.5}>
        <div style={{ position: "absolute", left: 0, right: 0, top: 150, display: "flex", justifyContent: "center" }}>
          <StepWhip words={["Also", "in", "1.5.1"]} size={104} color={C.ink} delay={0} step={7} dist={560} hi={{ 2: C.blue }} />
        </div>
        <div style={{ position: "absolute", left: 100, top: 400, perspective: 2200, opacity: prog(g, 10, 22), transform: `translateY(${(1 - prog(g, 10, 34, eOut)) * 80}px)` }}>
          <div style={{ transform: `rotateY(${10 + sway(0)}deg) rotateX(${-3 + sway(1) * 0.4}deg)`, transformOrigin: "100% 50%" }}>
            <div style={card}>
              <div style={{ padding: "34px 40px", display: "flex", alignItems: "center", gap: 20 }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 28, fontWeight: 650, color: C.ink }}>Auto-scroll threads</div>
                  <div style={{ fontSize: 19, color: C.mute, marginTop: 8, lineHeight: 1.4 }}>Keep the conversation at the latest message as new content arrives.</div>
                </div>
                <Toggle on={1 - off} w={92} />
              </div>
              <div style={{ position: "absolute", left: 40, right: 40, top: 190, bottom: 30, borderRadius: 18, background: "#f6f6f5", overflow: "hidden", border: `1px solid ${C.line}` }}>
                <div style={{ position: "absolute", left: 22, right: 22, top: 20 - scroll }}>
                  {Array.from({ length: 22 }).map((_, i) => {
                    const arrive = i < 14 ? 1 : prog(g, 120 + (i - 14) * 34, 20, eOut);
                    return <div key={i} style={{ height: 14 + (i % 3) * 2, width: `${58 + ((i * 37) % 38)}%`, borderRadius: 7, background: i % 4 === 0 ? "rgba(47,107,255,0.22)" : "rgba(15,16,18,0.11)", marginBottom: 20, opacity: arrive * (0.8 + 0.2 * Math.sin(g / 12 + i)), transform: `translateX(${(1 - arrive) * -30}px)` }} />;
                  })}
                </div>
                <div style={{ position: "absolute", right: 8, top: 14 + (g > 96 ? 0 : scroll * 0.4), width: 5, height: 70, borderRadius: 3, background: "rgba(15,16,18,0.2)" }} />
                {(() => {
                  const p = prog(g, 132, 22, eBack);
                  return <div style={{ position: "absolute", left: "50%", bottom: 18 + Math.sin(g / 9) * 3 * p, transform: `translateX(-50%) scale(${lerp(0.85, 1, p)})`, opacity: p, background: C.ink, color: "#fff", fontSize: 17, fontWeight: 600, padding: "9px 18px", borderRadius: 999 }}>New messages ↓</div>;
                })()}
              </div>
            </div>
          </div>
        </div>
        <div style={{ position: "absolute", left: 1020, top: 400, perspective: 2200, opacity: prog(g, 26, 22), transform: `translateY(${(1 - prog(g, 26, 34, eOut)) * 80}px)` }}>
          <div style={{ transform: `rotateY(${-10 + sway(2)}deg) rotateX(${-3 + sway(3) * 0.4}deg)`, transformOrigin: "0% 50%" }}>
            <div style={card}>
              <div style={{ padding: "34px 40px" }}>
                <div style={{ fontSize: 28, fontWeight: 650, color: C.ink }}>Built-in Ask tool</div>
                <div style={{ fontSize: 19, color: C.mute, marginTop: 8 }}>The assistant's <span style={{ fontFamily: MONO }}>ask_user</span> tool and its Plan/Build exposure.</div>
              </div>
              <div style={{ position: "absolute", left: 40, right: 40, top: 190, bottom: 30, borderRadius: 18, background: "#f6f6f5", border: `1px solid ${C.line}`, display: "grid", placeItems: "center", overflow: "visible" }}>
                {!shatter || gone < 1 ? (
                  <div style={{ position: "relative", opacity: 1 - gone, transform: `scale(${1 + gone * 0.15}) rotate(${gone * -4}deg)` }}>
                    <div style={{ fontFamily: MONO, fontSize: 52, fontWeight: 600, color: C.ink, padding: "18px 36px", background: "#fff", borderRadius: 20, boxShadow: "0 12px 30px rgba(15,16,18,0.1)", border: `1px solid ${C.line}`, transform: `translateY(${Math.sin(g / 14) * 4}px)` }}>
                      ask_user
                      <div style={{ position: "absolute", left: 30, top: "52%", height: 5, borderRadius: 3, background: C.red, width: `calc(${strike * 100}% - 60px)` }} />
                    </div>
                  </div>
                ) : null}
                <div style={{ position: "absolute", transform: `rotate(${lerp(-12, -3, removed)}deg) scale(${lerp(1.7, 1, removed)})`, opacity: Math.min(1, removed * 3), background: C.red, color: "#fff", fontWeight: 700, fontSize: 50, padding: "12px 34px 16px", borderRadius: 18, boxShadow: "0 20px 40px rgba(239,68,68,0.35)" }}>Removed</div>
                <div style={{ position: "absolute", bottom: 22, right: 28, fontFamily: MONO, fontSize: 20, fontWeight: 600, opacity: prog(g, 172, 20) }}><span style={{ color: "#059669" }}>+11</span> <span style={{ color: C.red }}>−104</span></div>
                <PixelBurst at={140} x={360} y={130} n={34} size={14} spread={420} colors={[C.red, C.ink, "#f59e0b", "#8b5cf6"]} dur={70} />
                <Ring at={146} x={360} y={130} r={320} color={C.red} />
              </div>
            </div>
          </div>
        </div>
        <Cursor keys={[{ f: 40, x: 1750, y: 880, mode: "arrow" }, { f: 90, x: 826, y: 482 }, { f: 130, x: 900, y: 500 }, { f: 160, x: 1400, y: 640 }]} clicks={[96]} opacity={prog(g, 40, 10) * (1 - prog(g, 170, 14))} />
      </Camera2>
    </AbsoluteFill>
  );
};

// ── Scene 9 — numbers + end card (never still: drifting field, shimmer, rising pixels) ─
export const OutroShot: React.FC<{ dur: number }> = ({ dur }) => {
  const g = useCurrentFrame();
  const stats = [
    { v: String(STATS.prs), l: "pull requests", c: C.ink, d: 18 },
    { v: String(STATS.files), l: "files changed", c: C.ink, d: 36 },
    { v: "+" + STATS.added.toLocaleString("en-US"), l: "lines added", c: "#059669", d: 54 },
    { v: "−" + STATS.removed.toLocaleString("en-US"), l: "lines removed", c: C.red, d: 72 },
  ];
  const showStats = 1 - prog(g, 212, 34, eInOut);
  const card = prog(g, 222, 34, eOut);
  const shimmer = ((g - 250) % 120) / 120;
  return (
    <AbsoluteFill>
      <IriBG wash={0.3} />
      <SoftField />
      <Drift dur={dur} push={0.16} pan={[-40, -20]} rot={1.6}>
        {[262, 326, 390, 454].map((t) => <Ring key={t} at={t} x={W / 2} y={H / 2 - 150} r={520} color={C.blue} dur={60} w={4} />)}
        {/* rising pixels (brand motif) */}
        {Array.from({ length: 26 }).map((_, i) => {
          const sp = 0.5 + random(`ps${i}`) * 1.3;
          const y = H + 40 - ((g * sp * 1.6 + random(`py${i}`) * H * 1.4) % (H + 120));
          return <div key={i} style={{ position: "absolute", left: random(`px${i}`) * W, top: y, width: 10 + random(`pz${i}`) * 12, height: 10 + random(`pz${i}`) * 12, borderRadius: 4, background: i % 3 === 0 ? C.blue : i % 3 === 1 ? C.sky : "#fff", opacity: 0.35 + 0.4 * random(`po${i}`), transform: `rotate(${g * (random(`pr${i}`) - 0.5) * 3}deg)` }} />;
        })}
        <div style={{ position: "absolute", inset: 0, opacity: showStats, transform: `scale(${lerp(1, 0.9, 1 - showStats)})`, filter: showStats < 0.98 ? `blur(${(1 - showStats) * 16}px)` : undefined }}>
          <div style={{ position: "absolute", left: 0, right: 0, top: 250, display: "flex", justifyContent: "center" }}>
            <GatherLine words={["Last", "7", "days,", "merged", "to", "main."]} size={72} weight={550} color={C.ink2} delay={0} spread={300} seed="o1" />
          </div>
          <div style={{ position: "absolute", left: 0, right: 0, top: 480, display: "flex", justifyContent: "center", gap: 90 }}>
            {stats.map((s) => (
              <div key={s.l} style={{ textAlign: "center", opacity: prog(g, s.d, 14), transform: `translateY(${Math.sin(g / 30 + s.d) * 5}px)` }}>
                <RollNumber text={s.v} start={s.d} size={176} color={s.c} />
                <div style={{ fontFamily: FONT, fontSize: 32, color: C.ink2, fontWeight: 500, marginTop: 6, opacity: prog(g, s.d + 50, 20) }}>{s.l}</div>
              </div>
            ))}
          </div>
        </div>
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", opacity: card }}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 18, marginTop: -40 }}>
            <Img src={staticFile("symbol.png")} style={{ width: 260, height: 260, mixBlendMode: "multiply", transform: `scale(${lerp(0.7, 1, prog(g, 226, 44, eBack))}) rotate(${Math.sin(g / 40) * 3}deg)`, filter: prog(g, 226, 30) < 0.98 ? `blur(${(1 - prog(g, 226, 30)) * 16}px)` : undefined }} />
            <div style={{ display: "flex", alignItems: "center", gap: 30, position: "relative" }}>
              <RiseText text="Sparky" size={170} weight={650} delay={246} stagger={1.6} drift={0.03} driftDur={300} />
              <div style={{ transform: `rotate(${lerp(-14, -3, prog(g, 284, 26, eBack))}deg) scale(${lerp(1.6, 1, prog(g, 284, 26, eBack))})`, opacity: Math.min(1, prog(g, 284, 26, eBack) * 3), background: C.blue, color: "#fff", fontFamily: FONT, fontWeight: 700, fontSize: 74, padding: "6px 30px 10px", borderRadius: 20, boxShadow: "0 24px 44px rgba(47,107,255,0.4)" }}>1.5.1</div>
              {g > 250 && <div style={{ position: "absolute", top: 0, bottom: 0, left: `${shimmer * 130 - 15}%`, width: "14%", background: "linear-gradient(100deg, rgba(255,255,255,0), rgba(255,255,255,0.75), rgba(255,255,255,0))", transform: "skewX(-18deg)", mixBlendMode: "overlay" }} />}
            </div>
            <div style={{ fontFamily: FONT, fontSize: 50, color: C.ink2, fontWeight: 500, opacity: prog(g, 316, 24), transform: `translateY(${(1 - prog(g, 316, 28)) * 16}px)` }}>sparky.llc</div>
          </div>
        </AbsoluteFill>
      </Drift>
    </AbsoluteFill>
  );
};
