import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { ARABIC, C, FONT, eBack, eInOut, eOut } from "../theme";
import { PaperBG, RiseText, WordCycle, lerp, prog } from "../lib/motion";
import { Orb } from "../lib/ui";

// ── Scene 6 — language settings (PR #160) ────────────────────────────────────
// Technique: word cycle with blur+width tween (Lindy), and the whole settings page mirrors for RTL —
// sidebar travels across, text swaps with blur. All strings are the real catalogue from language.ts.

type Lang = "en" | "ar" | "es";
const STR = {
  en: { nav: ["General", "Appearance", "Models", "Memory", "Usage"], title: "Language", desc: "Choose the language Sparky uses for its interface.", label: "Interface language", settings: "Settings" },
  ar: { nav: ["عام", "المظهر", "النماذج", "الذاكرة", "الاستخدام"], title: "اللغة", desc: "اختر اللغة التي تستخدمها واجهة Sparky.", label: "لغة الواجهة", settings: "الإعدادات" },
  es: { nav: ["General", "Apariencia", "Modelos", "Memoria", "Uso"], title: "Idioma", desc: "Elige el idioma de la interfaz de Sparky.", label: "Idioma de la interfaz", settings: "Configuración" },
} as const;
const NATIVE: [Lang, string][] = [["en", "English"], ["ar", "العربية"], ["es", "Español"]];

/** Cross-blur a changing string. */
const Swap: React.FC<{ a: string; b: string; t: number; rtlB?: boolean; rtlA?: boolean; style?: React.CSSProperties }> = ({ a, b, t, rtlA, rtlB, style }) => (
  <span style={{ position: "relative", display: "inline-block", ...style }}>
    <span style={{ opacity: 1 - t, filter: t > 0.02 ? `blur(${t * 8}px)` : undefined, direction: rtlA ? "rtl" : "ltr", display: "inline-block", fontFamily: rtlA ? ARABIC : FONT }}>{a}</span>
    <span style={{ position: "absolute", left: rtlB ? undefined : 0, right: rtlB ? 0 : undefined, top: 0, opacity: t, filter: t < 0.98 ? `blur(${(1 - t) * 8}px)` : undefined, direction: rtlB ? "rtl" : "ltr", whiteSpace: "nowrap", fontFamily: rtlB ? ARABIC : FONT }}>{b}</span>
  </span>
);

export const LanguageScene: React.FC = () => {
  const f = useCurrentFrame();
  const T1 = 24 + 130; // → Arabic
  const T2 = 24 + 260; // → Spanish
  const ar = prog(f, T1, 30, eInOut);
  const es = prog(f, T2, 30, eInOut);
  const flip = ar * (1 - es); // layout is mirrored only while Arabic
  const cur: Lang = f >= T2 + 12 ? "es" : f >= T1 + 12 ? "ar" : "en";
  const prev: Lang = f >= T2 + 12 ? "ar" : f >= T1 + 12 ? "en" : "en";
  const tt = f >= T2 ? es : f >= T1 ? ar : 0;
  const A = STR[prev];
  const B = STR[cur];
  const CW = 800;
  const CH = 600;
  const SB = 236;
  const selIdx = f >= T2 + 12 ? 2 : f >= T1 + 12 ? 1 : 0;
  const rtl = flip > 0.5;
  return (
    <AbsoluteFill>
      <PaperBG />
      <div style={{ position: "absolute", left: 130, top: 270 }}>
        <RiseText text="Sparky now" size={104} weight={600} delay={0} stagger={1.2} drift={0.02} />
        <div style={{ marginTop: 6 }}>
          <RiseText text="speaks" size={104} weight={600} delay={12} stagger={1.2} drift={0.02} />
        </div>
        <div style={{ marginTop: 18, opacity: prog(f, 20, 20) }}>
          <WordCycle
            words={[
              { t: "English", color: C.blue },
              { t: "العربية", color: C.blue, family: ARABIC, rtl: true },
              { t: "Español", color: C.blue },
            ]}
            size={170}
            weight={650}
            start={24}
            dwell={130}
          />
        </div>
      </div>
      {/* settings card */}
      <div style={{ position: "absolute", left: 1000, top: 210, width: CW, height: CH, opacity: prog(f, 14, 24), transform: `translateY(${(1 - prog(f, 14, 30)) * 50}px)` }}>
        <div style={{ position: "absolute", inset: 0, background: "#fff", borderRadius: 30, boxShadow: "0 50px 110px rgba(30,40,80,0.16), 0 0 0 1px rgba(15,16,18,0.05)", overflow: "hidden", fontFamily: FONT }}>
          {/* sidebar travels across */}
          <div style={{ position: "absolute", top: 0, bottom: 0, width: SB, left: lerp(0, CW - SB, flip), background: "#f7f7f6", borderLeft: flip > 0.5 ? `1px solid ${C.line}` : undefined, borderRight: flip > 0.5 ? undefined : `1px solid ${C.line}`, padding: "28px 20px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 26, flexDirection: rtl ? "row-reverse" : "row" }}>
              <Orb size={28} />
              <span style={{ fontSize: 22, fontWeight: 650 }}><Swap a={A.settings} b={B.settings} t={tt} rtlA={prev === "ar"} rtlB={cur === "ar"} /></span>
            </div>
            {A.nav.map((_, i) => {
              return (
                <div key={i} style={{ height: 46, display: "flex", alignItems: "center", justifyContent: rtl ? "flex-end" : "flex-start", padding: "0 14px", borderRadius: 12, fontSize: 18, color: C.ink2, background: i === 0 ? "rgba(15,16,18,0.05)" : "transparent", fontWeight: i === 0 ? 600 : 450 }}>
                  <Swap a={A.nav[i]} b={B.nav[i]} t={tt} rtlA={prev === "ar"} rtlB={cur === "ar"} />
                </div>
              );
            })}
          </div>
          {/* main */}
          <div style={{ position: "absolute", top: 0, bottom: 0, width: CW - SB, left: lerp(SB, 0, flip), padding: "40px 40px", textAlign: rtl ? "right" : "left", direction: rtl ? "rtl" : "ltr" }}>
            <div style={{ fontSize: 40, fontWeight: 650, letterSpacing: "-0.02em", marginBottom: 10 }}>
              <Swap a={A.title} b={B.title} t={tt} rtlA={prev === "ar"} rtlB={cur === "ar"} />
            </div>
            <div style={{ fontSize: 17, color: C.mute, marginBottom: 34, minHeight: 24 }}>
              <Swap a={A.desc} b={B.desc} t={tt} rtlA={prev === "ar"} rtlB={cur === "ar"} />
            </div>
            <div style={{ fontSize: 15, fontWeight: 650, color: C.ink2, marginBottom: 14 }}>
              <Swap a={A.label} b={B.label} t={tt} rtlA={prev === "ar"} rtlB={cur === "ar"} />
            </div>
            {NATIVE.map(([k, name], i) => {
              const on = selIdx === i ? 1 : 0;
              return (
                <div key={k} style={{ height: 62, borderRadius: 16, marginBottom: 12, display: "flex", alignItems: "center", gap: 16, padding: "0 20px", border: `1.5px solid ${on > 0.5 ? C.blue : "rgba(15,16,18,0.1)"}`, background: on > 0.5 ? "rgba(47,107,255,0.06)" : "#fff", boxShadow: on > 0.5 ? "0 0 0 5px rgba(47,107,255,0.1)" : undefined, flexDirection: rtl ? "row-reverse" : "row" }}>
                  <div style={{ width: 24, height: 24, borderRadius: "50%", border: `2px solid ${on > 0.5 ? C.blue : "#c7c9cf"}`, display: "grid", placeItems: "center" }}>
                    <div style={{ width: 12, height: 12, borderRadius: "50%", background: C.blue, transform: `scale(${on > 0.5 ? 1 : 0})` }} />
                  </div>
                  <span style={{ fontSize: 21, fontWeight: 550, fontFamily: k === "ar" ? ARABIC : FONT }}>{name}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div style={{ position: "absolute", left: 1000, top: 850, fontFamily: FONT, fontSize: 28, color: C.mute, fontWeight: 500, opacity: prog(f, 60, 22) }}>
        Settings navigation in 3 languages · Arabic flips to RTL
      </div>
    </AbsoluteFill>
  );
};
