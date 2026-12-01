import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { ARABIC, C, FONT, eBack, eInOut, eMove } from "../theme";
import { Cursor, PaperBG, RiseText, WordCycle, lerp, prog } from "../lib/motion";
import { Camera2, Drift, GatherLine, Ring, SoftField } from "../lib/fx";
import { Orb } from "../lib/ui";

// ── Scene 6 — language settings (PR #160) ────────────────────────────────────
// The settings card is a real two-faced 3D card: English → (flip) Arabic RTL → (flip) Español.
// A cursor picks each language just before the flip; the cycling word, the ghost words and the soft field all travel with it.

type Lang = "en" | "ar" | "es";
const STR = {
  en: { nav: ["General", "Appearance", "Models", "Memory", "Usage"], title: "Language", desc: "Choose the language Sparky uses for its interface.", label: "Interface language", settings: "Settings" },
  ar: { nav: ["عام", "المظهر", "النماذج", "الذاكرة", "الاستخدام"], title: "اللغة", desc: "اختر اللغة التي تستخدمها واجهة Sparky.", label: "لغة الواجهة", settings: "الإعدادات" },
  es: { nav: ["General", "Apariencia", "Modelos", "Memoria", "Uso"], title: "Idioma", desc: "Elige el idioma de la interfaz de Sparky.", label: "Idioma de la interfaz", settings: "Configuración" },
} as const;
const NATIVE: [Lang, string][] = [["en", "English"], ["ar", "العربية"], ["es", "Español"]];
const CW = 800, CH = 600, SB = 236;

const Face: React.FC<{ lang: Lang; sel: Lang; rtl: boolean; pick: number }> = ({ lang, sel, rtl, pick }) => {
  const S = STR[lang];
  const ff = lang === "ar" ? ARABIC : FONT;
  return (
    <div style={{ position: "absolute", inset: 0, background: "#fff", borderRadius: 30, boxShadow: "0 50px 110px rgba(30,40,80,0.2), 0 0 0 1px rgba(15,16,18,0.05)", overflow: "hidden", fontFamily: ff, backfaceVisibility: "hidden", direction: rtl ? "rtl" : "ltr", display: "flex" }}>
      <div style={{ width: SB, background: "#f7f7f6", padding: "28px 20px", borderInlineEnd: `1px solid ${C.line}` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 26 }}><Orb size={28} /><span style={{ fontSize: 22, fontWeight: 650 }}>{S.settings}</span></div>
        {S.nav.map((n, i) => <div key={i} style={{ height: 46, display: "flex", alignItems: "center", padding: "0 14px", borderRadius: 12, fontSize: 18, color: C.ink2, background: i === 0 ? "rgba(15,16,18,0.05)" : "transparent", fontWeight: i === 0 ? 600 : 450 }}>{n}</div>)}
      </div>
      <div style={{ flex: 1, padding: 40, textAlign: rtl ? "right" : "left" }}>
        <div style={{ fontSize: 40, fontWeight: 650, letterSpacing: "-0.02em", marginBottom: 10 }}>{S.title}</div>
        <div style={{ fontSize: 17, color: C.mute, marginBottom: 34 }}>{S.desc}</div>
        <div style={{ fontSize: 15, fontWeight: 650, color: C.ink2, marginBottom: 14 }}>{S.label}</div>
        {NATIVE.map(([k, name]) => {
          const on = sel === k ? 1 : 0;
          return (
            <div key={k} style={{ height: 62, borderRadius: 16, marginBottom: 12, display: "flex", alignItems: "center", gap: 16, padding: "0 20px", border: `1.5px solid ${on ? C.blue : "rgba(15,16,18,0.1)"}`, background: on ? "rgba(47,107,255,0.06)" : "#fff", boxShadow: on ? `0 0 0 ${5 * pick}px rgba(47,107,255,0.1)` : undefined }}>
              <div style={{ width: 24, height: 24, borderRadius: "50%", border: `2px solid ${on ? C.blue : "#c7c9cf"}`, display: "grid", placeItems: "center" }}><div style={{ width: 12, height: 12, borderRadius: "50%", background: C.blue, transform: `scale(${on})` }} /></div>
              <span style={{ fontSize: 21, fontWeight: 550, fontFamily: k === "ar" ? ARABIC : FONT }}>{name}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const LanguageShot: React.FC<{ dur: number }> = ({ dur }) => {
  const f = useCurrentFrame();
  const T1 = 24 + 130; // flip → Arabic
  const T2 = 24 + 262; // flip → Español
  const flip1 = prog(f, T1, 40, eMove);
  const flip2 = prog(f, T2, 40, eMove);
  const rot = 180 * flip1 + 180 * flip2;
  const sway = Math.sin(f / 52) * 5;
  const frontSel: Lang = f >= T1 - 40 && f < T2 - 40 ? "ar" : f >= T2 - 40 ? "es" : "en";
  const backSel: Lang = f >= T2 - 40 ? "es" : "ar";
  const pick1 = prog(f, T1 - 30, 12) * (1 - prog(f, T1 + 20, 12));
  const pick2 = prog(f, T2 - 30, 12) * (1 - prog(f, T2 + 20, 12));
  const frontLang: Lang = f >= T2 + 20 ? "es" : "en";
  const hue = f >= T2 ? 150 : f >= T1 ? 280 : 215;
  const ghosts = [["Settings", 0.05, 0], ["الإعدادات", 0.07, 1], ["Configuración", 0.06, 2]] as const;
  return (
    <AbsoluteFill>
      <PaperBG />
      <SoftField hue={hue} />
      {ghosts.map(([t, o, i]) => (
        <div key={t} style={{ position: "absolute", left: -200 + ((f * (0.6 + i * 0.35)) % 2600), top: 140 + i * 300, fontFamily: i === 1 ? ARABIC : FONT, fontSize: 330, fontWeight: 700, color: C.ink, opacity: o, whiteSpace: "nowrap", letterSpacing: "-0.04em" }}>{t}</div>
      ))}
      <Drift dur={dur} push={0.05} pan={[-18, 8]}>
        <div style={{ position: "absolute", left: 120, top: 250 }}>
          <GatherLine words={["Sparky", "now"]} size={108} weight={600} delay={0} spread={380} seed="l1" />
          <div style={{ marginTop: 6 }}><GatherLine words={["speaks"]} size={108} weight={600} delay={12} spread={380} seed="l2" /></div>
          <div style={{ marginTop: 18 }}>
            <WordCycle words={[{ t: "English", color: C.blue }, { t: "العربية", color: C.blue, family: ARABIC, rtl: true }, { t: "Español", color: C.blue }]} size={170} weight={650} start={24} dwell={130} />
          </div>
        </div>
      </Drift>
      <Camera2 keys={[{ f: 0, px: 1010, py: 540, s: 0.86 }, { f: 190, px: 1000, py: 530, s: 1.0 }, { f: 330, px: 990, py: 520, s: 1.06 }, { f: dur, px: 1000, py: 530, s: 1.14 }]} blurK={0.6}>
        <div style={{ position: "absolute", left: 1000, top: 210, width: CW, height: CH, perspective: 2200, opacity: prog(f, 10, 24), transform: `translateY(${(1 - prog(f, 10, 34)) * 60}px)` }}>
          <div style={{ position: "absolute", inset: 0, transformStyle: "preserve-3d", transform: `rotateY(${rot + sway}deg) rotateX(${Math.sin(f / 71) * 3}deg)` }}>
            <div style={{ position: "absolute", inset: 0, transformStyle: "preserve-3d", backfaceVisibility: "hidden" }}>
              <Face lang={frontLang} sel={frontSel === "ar" ? "en" : frontSel === "es" ? "es" : "en"} rtl={false} pick={pick1} />
            </div>
            <div style={{ position: "absolute", inset: 0, transform: "rotateY(180deg)", transformStyle: "preserve-3d", backfaceVisibility: "hidden" }}>
              <Face lang="ar" sel={backSel} rtl pick={pick2} />
            </div>
          </div>
          <Ring at={T1 + 20} x={CW / 2} y={CH / 2} r={420} color="#a78bfa" />
          <Ring at={T2 + 20} x={CW / 2} y={CH / 2} r={420} color="#34d399" />
        </div>
        <Cursor
          keys={[
            { f: 40, x: 1900, y: 760, mode: "arrow" },
            { f: T1 - 34, x: 1560, y: 520 },
            { f: T1 - 10, x: 1560, y: 520 },
            { f: T1 + 36, x: 1380, y: 640 },
            { f: T2 - 34, x: 1280, y: 590 },
            { f: T2 - 10, x: 1280, y: 590 },
            { f: T2 + 50, x: 1700, y: 700 },
          ]}
          clicks={[T1 - 20, T2 - 20]}
          opacity={prog(f, 40, 10) * (1 - prog(f, T2 + 40, 16))}
        />
      </Camera2>
      <div style={{ position: "absolute", left: 120, top: 880, opacity: prog(f, 60, 22), fontFamily: FONT, fontSize: 28, color: C.mute, fontWeight: 500 }}>Settings navigation in 3 languages · Arabic flips to RTL</div>
    </AbsoluteFill>
  );
};
