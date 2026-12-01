import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { C, FONT, MONO, eBack, eInOut, eOut } from "../theme";
import { H, W } from "../timeline";
import { Cursor, PaperBG, lerp, prog } from "../lib/motion";
import { Camera2, Drift, GatherLine, Ring, SoftField, StepWhip } from "../lib/fx";
import { Composer, GearIcon, ModelChip, Orb, Sidebar, StatusPill, Taskbar, Toast } from "../lib/ui";

// ── Scenes 4+5 — ONE shot on one Sparky window (PRs #159, #161, #158) ───────
// toasts stack in → click → camera pushes INTO the window → macro on the sidebar rows (Completed → Done)
// → whip-pan down to the Settings button (label collapses to a gear, update pill gets its width back) → pull back.

const WL = 260, WT = 120, WW = 1400, WH = 840, SB = 300;

const Swap: React.FC<{ g: number; at: number }> = ({ g, at }) => {
  const sw = prog(g, at, 18, eOut);
  const pop = prog(g, at + 4, 24, eBack);
  return (
    <span style={{ position: "relative", display: "inline-block", width: 98, height: 22 }}>
      <span style={{ position: "absolute", left: 0, top: 0, opacity: 1 - sw, transform: `translateY(${-sw * 12}px)`, filter: sw > 0.02 ? `blur(${sw * 6}px)` : undefined }}><StatusPill kind="completed" /></span>
      <span style={{ position: "absolute", left: 0, top: 0, opacity: pop, transform: `translateY(${(1 - pop) * 14}px) scale(${lerp(0.7, 1, pop)})`, transformOrigin: "0 50%" }}><StatusPill kind="done" icon /></span>
    </span>
  );
};

export const WindowShot: React.FC<{ dur: number }> = ({ dur }) => {
  const g = useCurrentFrame();
  const click = 322;
  const opened = prog(g, click, 26, eInOut);
  const row1Done = prog(g, click + 14, 18, eOut);
  const collapse = prog(g, 590, 26, eInOut);
  const tip = prog(g, 630, 16, eBack);
  const winIn = prog(g, 0, 54, eOut);
  const tiltY = lerp(-26, 0, Math.max(opened, 0)) * (1 - 0) + (1 - winIn) * -30;
  const tiltX = lerp(7, 0, opened);

  const rows = [
    { title: "Run release health t…", age: "1h ago", active: true, pill: row1Done > 0.5 ? <StatusPill kind="done" icon /> : <StatusPill kind="working" pulse={0.5 + 0.5 * Math.sin(g / 7)} /> },
    { title: "Verify production build", age: "2h ago", pill: <Swap g={g} at={452} /> },
    { title: "Add coverage edge-cases", age: "2h ago" },
  ];
  const btnW = lerp(150, 44, collapse);
  const settings = (
    <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 10, fontFamily: FONT, width: 272 }}>
      <div style={{ minWidth: 0, flex: "0 1 auto", height: 32, borderRadius: 999, background: "rgba(47,107,255,0.1)", color: C.blue, fontWeight: 600, fontSize: 13.5, display: "flex", alignItems: "center", padding: "0 12px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>Update available</div>
      <div style={{ flex: 1 }} />
      <div style={{ flexShrink: 0, width: btnW, height: 38, borderRadius: 12, background: "#fff", border: `1px solid ${C.line}`, display: "flex", alignItems: "center", gap: 9, padding: "0 12px", overflow: "hidden", color: C.ink2, fontSize: 14.5, fontWeight: 500 }}>
        <span style={{ flexShrink: 0, display: "grid" }}><GearIcon size={17} /></span>
        <span style={{ opacity: 1 - prog(g, 590, 14), whiteSpace: "nowrap" }}>Settings</span>
      </div>
      <div style={{ position: "absolute", right: -4, top: -44, opacity: tip, transform: `translateY(${(1 - tip) * 8}px) scale(${lerp(0.9, 1, tip)})`, background: C.ink, color: "#fff", fontSize: 13, fontWeight: 600, padding: "6px 12px", borderRadius: 9 }}>Settings</div>
    </div>
  );

  // toast stack: newest on top, older ones tuck back
  const toasts = [
    { at: 44, title: "Run release health tests", body: "All release-health checks passed." },
    { at: 122, title: "Verify production build", body: "Production build verified." },
    { at: 200, title: "Add coverage edge-cases", body: "Turn failed: tests exited with code 1.", failed: true },
  ];
  const badge = g < 44 ? 0 : g < 122 ? 1 : g < 200 ? 2 : g < click + 4 ? 3 : 0;
  const marks = [44, 122, 200];
  const pulse = marks.reduce((m, a) => (g >= a ? prog(g, a, 16, eBack) : m), 1);
  const gone = prog(g, click + 2, 26, eInOut);

  const scroll = (g * 0.32) % 120;
  return (
    <AbsoluteFill>
      <PaperBG />
      <SoftField />
      <Camera2
        keys={[
          { f: 0, px: 700, py: 560, s: 0.7 },
          { f: 320, px: 760, py: 540, s: 0.82 },
          { f: 400, px: 960, py: 540, s: 1.02 },
          { f: 428, px: 960, py: 540, s: 1.02 },
          { f: 486, px: 300, py: 350, s: 2.7 },
          { f: 530, px: 300, py: 360, s: 2.8 },
          { f: 560, px: 300, py: 905, s: 2.7 },
          { f: 652, px: 310, py: 900, s: 2.8 },
          { f: 712, px: 960, py: 540, s: 0.98 },
        ]}
      >
        <div style={{ position: "absolute", left: WL, top: WT, perspective: 2600, opacity: winIn }}>
          <div style={{ transform: `rotateY(${tiltY}deg) rotateX(${tiltX}deg)`, transformOrigin: "50% 50%" }}>
            <div style={{ width: WW, height: WH, borderRadius: 24, background: "#fff", overflow: "hidden", boxShadow: "0 60px 130px rgba(30,40,90,0.28), 0 0 0 1px rgba(15,16,18,0.07)", display: "flex", fontFamily: FONT }}>
              <Sidebar width={SB} height={WH} threads={rows} settings={settings} />
              <div style={{ flex: 1, position: "relative", background: "#fff", overflow: "hidden" }}>
                <div style={{ height: 60, borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "center", padding: "0 28px", fontSize: 17, fontWeight: 600, color: C.ink }}>Run release health tests</div>
                <div style={{ padding: "28px 32px", transform: `translateY(${-scroll}px)` }}>
                  <div style={{ marginLeft: "auto", width: 470, background: "#f4f4f3", borderRadius: 18, padding: "16px 20px", fontSize: 16, color: C.ink, lineHeight: 1.45 }}>Run the release health test suite and report the exact pass count. Do not change files.</div>
                  <div style={{ marginTop: 28, fontSize: 16.5, color: C.ink2 }}>All release-health checks passed.</div>
                  <div style={{ marginTop: 14, borderRadius: 14, background: "#f6f6f5", border: `1px solid ${C.line}`, padding: "18px 20px", fontFamily: MONO, fontSize: 14.5, color: C.ink2, lineHeight: 1.8 }}>
                    ✓ marks a fully tested release as ready<br />✓ flags a release with failing tests<br />✓ blocks an empty test run<br />tests 4 · pass 4 · fail 0
                  </div>
                  <div style={{ marginTop: 22, fontSize: 15, color: C.mute }}>No files were changed.</div>
                </div>
                <div style={{ position: "absolute", left: 32, right: 32, bottom: 28 }}>
                  <Composer width={WW - SB - 64} height={104} model={<ModelChip icon={<Orb size={18} />} label="GPT-5.6 Sol" />} />
                </div>
              </div>
            </div>
          </div>
          <Ring at={click + 16} x={70} y={181} r={120} color={C.emerald} w={4} />
        </div>
        <Cursor keys={[{ f: 600, x: 520, y: 1000, mode: "arrow" }, { f: 630, x: 548, y: 930 }]} opacity={prog(g, 600, 10) * (1 - prog(g, 676, 14))} />
      </Camera2>

      {/* screen-space: headline, toasts, taskbar, captions */}
      <div style={{ position: "absolute", left: 110, top: 150, display: "flex", flexDirection: "column", gap: 4 }}>
        <GatherLine words={["Every", "thread"]} size={136} delay={4} spread={420} outAt={296} seed="n1" />
        <GatherLine words={["tells", "you."]} size={136} delay={18} spread={420} hi={{ 0: C.blue, 1: C.blue }} outAt={304} seed="n2" />
      </div>
      {toasts.map((t, i) => {
        const age = toasts.filter((x, j) => j > i && g >= x.at).length; // how many newer toasts sit above
        const p = prog(g, t.at, 30, eBack);
        const tuck = prog(g, t.at + 78, 26, eOut) * (i < 2 ? 1 : 0);
        const slot = age; // 0 = top
        const y = 150 + slot * 205 + (1 - p) * -120;
        const sc = (1.08 - slot * 0.05) * lerp(0.9, 1, p);
        const op = Math.min(1, p * 1.6) * (1 - gone);
        return (
          <div key={i} style={{ position: "absolute", left: 1240, top: y, opacity: op * (1 - 0.1 * slot) * (1 - tuck * 0), transform: `translateX(${gone * 120}px) scale(${sc})`, transformOrigin: "0 0", filter: p < 0.98 ? `blur(${(1 - p) * 12}px)` : gone > 0.02 ? `blur(${gone * 10}px)` : undefined }}>
            <Toast title={t.title} body={t.body} failed={t.failed} />
          </div>
        );
      })}
      <div style={{ position: "absolute", left: 1300, top: 905, opacity: prog(g, 30, 22) * (1 - prog(g, 420, 20)), transform: "scale(1.3)", transformOrigin: "0 0" }}>
        <Taskbar count={badge} badgeScale={0.85 + 0.15 * pulse} />
      </div>
      <Cursor keys={[{ f: 236, x: 1820, y: 880, mode: "arrow" }, { f: 316, x: 1480, y: 560 }]} clicks={[click]} tag="Opens the thread" tagColor={C.blue} opacity={prog(g, 236, 10) * (1 - prog(g, click + 40, 14))} />

      <div style={{ position: "absolute", left: 90, top: 330, opacity: prog(g, 446, 12) * (1 - prog(g, 536, 16)) }}>
        <div style={{ fontFamily: FONT, fontSize: 30, fontWeight: 700, letterSpacing: "0.14em", color: C.mute, marginBottom: 14 }}>THREAD STATUS</div>
        <StepWhip words={["Completed", "→"]} size={96} weight={650} color={C.mute} delay={452} step={8} dist={460} outAt={520} />
        <div style={{ height: 6 }} />
        <StepWhip words={["Done."]} size={150} weight={700} color="#059669" delay={470} step={8} dist={460} outAt={524} />
      </div>
      <div style={{ position: "absolute", left: 90, top: 330, opacity: prog(g, 586, 12) * (1 - prog(g, 706, 10)) }}>
        <div style={{ fontFamily: FONT, fontSize: 30, fontWeight: 700, letterSpacing: "0.14em", color: C.mute, marginBottom: 14 }}>SETTINGS</div>
        <StepWhip words={["No", "more"]} size={110} weight={650} color={C.ink} delay={592} step={8} dist={460} outAt={690} />
        <div style={{ height: 6 }} />
        <StepWhip words={["collision."]} size={130} weight={700} color={C.blue} delay={606} step={8} dist={460} outAt={694} />
      </div>
    </AbsoluteFill>
  );
};
