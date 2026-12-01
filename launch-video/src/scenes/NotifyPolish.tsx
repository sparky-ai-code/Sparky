import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { C, FONT, eBack, eInOut, eOut } from "../theme";
import { Cursor, PaperBG, RiseText, lerp, prog } from "../lib/motion";
import { Layer } from "../lib/layer";
import { CheckCircle, GearIcon, SparkyWindow, StatusPill, Taskbar, ThreadRow, Toast } from "../lib/ui";

// ── Scene 4 — notifications for every thread (PR #159) ───────────────────────
// Technique: toasts slide + de-blur in with overshoot (Lindy bubbles), badge count pops per event,
// cursor click ripple (Synteq / Google), tag pills slap in under the headline (type catalogue "TagSlap").
export const NotifyScene: React.FC = () => {
  const f = useCurrentFrame();
  const toasts = [
    { at: 44, title: "Run release health tests", body: "All release-health checks passed.", top: 300 },
    { at: 122, title: "Verify production build", body: "Production build verified.", top: 482 },
    { at: 200, title: "Add coverage edge-cases", body: "Turn failed: tests exited with code 1.", top: 664, failed: true },
  ];
  const opened = prog(f, 322, 26, eInOut);
  const badge = f < 44 ? 0 : f < 122 ? 1 : f < 200 ? 2 : f < 326 ? 3 : 2;
  const marks = [44, 122, 200, 326];
  const pulse = marks.reduce((m, a) => (f >= a ? prog(f, a, 16, eBack) : m), 1);
  const tag = (t: string, d: number, c: string) => {
    const p = prog(f, d, 22, eBack);
    return (
      <div key={t} style={{ opacity: p, transform: `translateY(${(1 - p) * 24}px) rotate(${lerp(-5, 0, p)}deg) scale(${lerp(0.9, 1, p)})`, background: c, color: "#fff", fontFamily: FONT, fontWeight: 650, fontSize: 28, padding: "10px 24px 12px", borderRadius: 14, boxShadow: "0 14px 30px rgba(15,16,18,0.16)" }}>
        {t}
      </div>
    );
  };
  // the Sparky window sits behind, tilted and soft until the toast is clicked
  const winIn = prog(f, 6, 40, eOut);
  const rotY = lerp(-20, 0, opened) * winIn + (1 - winIn) * -34;
  const blur = lerp(7, 0, opened);
  const scale = lerp(0.86, 1.02, opened);
  const rows = [
    { title: "Run release health t…", age: "1h ago", active: opened > 0.5, pill: opened > 0.5 ? <StatusPill kind="done" icon /> : <StatusPill kind="working" pulse={0.5 + 0.5 * Math.sin(f / 7)} /> },
    { title: "Verify production build", age: "2h ago" },
    { title: "Add coverage edge-cases", age: "2h ago" },
  ];
  return (
    <AbsoluteFill>
      <PaperBG />
      <div style={{ position: "absolute", left: 130, top: 84 }}>
        <RiseText text="Every thread tells you." size={118} delay={4} stagger={1.1} hi={[[13, 23, C.blue]]} drift={0.02} />
        <div style={{ display: "flex", gap: 16, marginTop: 34 }}>
          {tag("Failed turns too", 90, C.red)}
          {tag("Taskbar count", 112, C.ink)}
          {tag("Click to open", 134, C.blue)}
        </div>
      </div>
      <div style={{ position: "absolute", left: 90, top: 330, perspective: 2600, opacity: winIn }}>
        <div style={{ transform: `rotateY(${rotY}deg) rotateX(${lerp(6, 0, opened)}deg) scale(${scale})`, transformOrigin: "0 50%", filter: blur > 0.3 ? `blur(${blur}px)` : undefined }}>
          <SparkyWindow width={1060} height={620} threads={rows} />
        </div>
      </div>
      {toasts.map((t, i) => {
        const p = prog(f, t.at, 28, eBack);
        const gone = i === 0 ? opened : 0;
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: 1250,
              top: t.top,
              opacity: p * (1 - gone),
              transform: `translateX(${(1 - p) * 140 + gone * 90}px) scale(${lerp(0.92, 1.1, p) * (1 - gone * 0.06)})`,
              transformOrigin: "0 0",
              filter: p < 0.98 ? `blur(${(1 - p) * 10}px)` : gone > 0.02 ? `blur(${gone * 10}px)` : undefined,
            }}
          >
            <Toast title={t.title} body={t.body} failed={t.failed} />
          </div>
        );
      })}
      <div style={{ position: "absolute", left: 1290, top: 902, opacity: prog(f, 30, 22), transform: "scale(1.45)", transformOrigin: "0 0" }}>
        <Taskbar count={badge} badgeScale={0.85 + 0.15 * pulse} />
      </div>
      <Cursor
        keys={[
          { f: 236, x: 1760, y: 880, mode: "arrow" },
          { f: 318, x: 1500, y: 372 },
        ]}
        clicks={[322]}
        tag="Opens the thread"
        tagColor={C.blue}
        opacity={prog(f, 236, 12) * (1 - prog(f, 376, 16))}
      />
    </AbsoluteFill>
  );
};

// ── Scene 5 — polish: "Completed" → "Done", Settings → gear (PRs #161, #158) ─
export const PolishScene: React.FC = () => {
  const f = useCurrentFrame();
  const g = f;
  // Card A — status pill swap
  const swap = prog(g, 70, 20, eOut);
  const pop = prog(g, 76, 26, eBack);
  // Card B — settings collapse
  const collapse = prog(g, 150, 26, eInOut);
  const btnW = lerp(150, 44, collapse);
  const pillW = lerp(150, 214, collapse);
  const tip = prog(g, 186, 16, eBack);
  const Z = 2.0;
  const card: React.CSSProperties = { background: "#fff", borderRadius: 28, boxShadow: "0 40px 90px rgba(30,40,80,0.14), 0 0 0 1px rgba(15,16,18,0.05)", padding: "26px 22px", boxSizing: "border-box" };
  const cap = (t: string, d: number) => (
    <div style={{ fontFamily: FONT, fontWeight: 700, fontSize: 22, letterSpacing: "0.12em", color: C.mute, marginBottom: 22, opacity: prog(f, d, 18), transform: `translateY(${(1 - prog(f, d, 18)) * 10}px)` }}>{t}</div>
  );
  return (
    <AbsoluteFill>
      <PaperBG tone="#eff0f3" />
      <div style={{ position: "absolute", left: 0, right: 0, top: 170, display: "flex", justifyContent: "center" }}>
        <RiseText text="Details, sharpened." size={104} delay={0} stagger={1.2} hi={[[9, 19, C.blue]]} drift={0.02} />
      </div>
      {/* A */}
      <div style={{ position: "absolute", left: 90, top: 410, width: 840 }}>
        {cap("THREAD STATUS", 20)}
        <div style={{ ...card, opacity: prog(f, 16, 22), transform: `translateY(${(1 - prog(f, 16, 26)) * 40}px)` }}>
          <div style={{ zoom: Z }}>
            <ThreadRow title="Run release health t…" age="1h ago" width={378} pill={<StatusPill kind="working" pulse={0.5 + 0.5 * Math.sin(f / 7)} />} />
            <ThreadRow title="Verify production build" age="2h ago" width={378} active pill={<StatusPill kind="done" icon />} />
            <ThreadRow
              title="Add coverage edge-cases"
              age="2h ago"
              width={378}
              pill={
                <span style={{ position: "relative", display: "inline-block", width: 94, height: 22 }}>
                  <span style={{ position: "absolute", left: 0, top: 0, opacity: 1 - swap, transform: `translateY(${-swap * 10}px)`, filter: swap > 0.02 ? `blur(${swap * 6}px)` : undefined }}>
                    <StatusPill kind="completed" />
                  </span>
                  <span style={{ position: "absolute", left: 0, top: 0, opacity: pop, transform: `translateY(${(1 - pop) * 12}px) scale(${lerp(0.7, 1, pop)})`, transformOrigin: "0 50%" }}>
                    <StatusPill kind="done" icon />
                  </span>
                </span>
              }
            />
          </div>
        </div>
        <div style={{ fontFamily: FONT, fontSize: 30, color: C.ink2, marginTop: 28, fontWeight: 500, opacity: prog(g, 96, 20) }}>
          <span style={{ color: C.mute, textDecoration: "line-through" }}>Completed</span> <span style={{ color: C.mute }}>→</span> <b style={{ color: "#059669" }}>Done</b>
        </div>
      </div>
      {/* B */}
      <div style={{ position: "absolute", left: 1000, top: 410, width: 830 }}>
        {cap("SETTINGS", 40)}
        <div style={{ ...card, opacity: prog(f, 36, 22), transform: `translateY(${(1 - prog(f, 36, 26)) * 40}px)`, height: 300, position: "relative", background: "#f7f7f6" }}>
          <div style={{ zoom: Z, position: "absolute", left: 22, width: 378, bottom: 26, display: "flex", alignItems: "center", gap: 10, fontFamily: FONT }}>
            <div style={{ width: pillW, height: 34, borderRadius: 999, background: "rgba(47,107,255,0.1)", color: C.blue, fontWeight: 600, fontSize: 14, display: "flex", alignItems: "center", padding: "0 14px", whiteSpace: "nowrap", overflow: "hidden" }}>
              {collapse < 0.5 ? "Upd…" : "Update available"}
            </div>
            <div style={{ flex: 1 }} />
            <div style={{ position: "relative", width: btnW, height: 40, borderRadius: 12, background: "#fff", border: `1px solid ${C.line}`, display: "flex", alignItems: "center", gap: 10, padding: "0 12px", overflow: "hidden", color: C.ink2, fontSize: 14.5, fontWeight: 500, boxShadow: "0 1px 2px rgba(0,0,0,0.04)" }}>
              <span style={{ flexShrink: 0, display: "grid" }}><GearIcon size={18} /></span>
              <span style={{ opacity: 1 - prog(g, 150, 14), whiteSpace: "nowrap" }}>Settings</span>
            </div>
            <div
              style={{
                position: "absolute",
                right: -6,
                top: -50,
                opacity: tip,
                transform: `translateY(${(1 - tip) * 8}px) scale(${lerp(0.9, 1, tip)})`,
                background: C.ink,
                color: "#fff",
                fontSize: 13.5,
                fontWeight: 600,
                padding: "6px 12px",
                borderRadius: 9,
              }}
            >
              Settings
            </div>
          </div>
        </div>
        <div style={{ fontFamily: FONT, fontSize: 30, color: C.ink2, marginTop: 28, fontWeight: 500, opacity: prog(g, 176, 20) }}>
          No more collision with the update indicator.
        </div>
      </div>
      <Cursor
        keys={[
          { f: 120, x: 1500, y: 760, mode: "arrow" },
          { f: 180, x: 1740, y: 588 },
        ]}
        opacity={prog(f, 120, 10) * (1 - prog(f, 270, 18))}
      />
    </AbsoluteFill>
  );
};
