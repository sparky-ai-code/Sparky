import React from "react";
import { C, FONT, MONO } from "../theme";

// Real Sparky UI language: light surfaces, 8%-black borders, DM Sans, sky "Working",
// emerald "Done" pills (colours taken from Sidebar.logic.ts), blue→cyan orb logo.

export const Orb: React.FC<{ size: number; style?: React.CSSProperties }> = ({ size, style }) => (
  <div
    style={{
      width: size,
      height: size,
      borderRadius: "50%",
      flexShrink: 0,
      background: "radial-gradient(circle at 30% 24%, #f2fcff 0%, #8fe3ff 26%, #3aa8ff 62%, #2a6bff 100%)",
      boxShadow: `0 ${size * 0.12}px ${size * 0.3}px rgba(47,107,255,0.28), inset 0 -${size * 0.08}px ${size * 0.16}px rgba(20,60,200,0.25)`,
      ...style,
    }}
  />
);

// Icon artwork copied from apps/web/src/components/Icons.tsx (the app's own provider marks).
export const ClaudeIcon: React.FC<{ size: number }> = ({ size }) => (
  <svg width={size} height={size} viewBox="0 0 256 257" fill={C.clay}>
    <path d="m50.228 170.321 50.357-28.257.843-2.463-.843-1.361h-2.462l-8.426-.518-28.775-.778-24.952-1.037-24.175-1.296-6.092-1.297L0 125.796l.583-3.759 5.12-3.434 7.324.648 16.202 1.101 24.304 1.685 17.629 1.037 26.118 2.722h4.148l.583-1.685-1.426-1.037-1.101-1.037-25.147-17.045-27.22-18.017-14.258-10.37-7.713-5.25-3.888-4.925-1.685-10.758 7-7.713 9.397.649 2.398.648 9.527 7.323 20.35 15.75L94.817 91.9l3.889 3.24 1.555-1.102.195-.777-1.75-2.917-14.453-26.118-15.425-26.572-6.87-11.018-1.814-6.61c-.648-2.723-1.102-4.991-1.102-7.778l7.972-10.823L71.42 0 82.05 1.426l4.472 3.888 6.61 15.101 10.694 23.786 16.591 32.34 4.861 9.592 2.592 8.879.973 2.722h1.685v-1.556l1.36-18.211 2.528-22.36 2.463-28.776.843-8.1 4.018-9.722 7.971-5.25 6.222 2.981 5.12 7.324-.713 4.73-3.046 19.768-5.962 30.98-3.889 20.739h2.268l2.593-2.593 10.499-13.934 17.628-22.036 7.778-8.749 9.073-9.657 5.833-4.601h11.018l8.1 12.055-3.628 12.443-11.342 14.388-9.398 12.184-13.48 18.147-8.426 14.518.778 1.166 2.01-.194 30.46-6.481 16.462-2.982 19.637-3.37 8.88 4.148.971 4.213-3.5 8.62-20.998 5.184-24.628 4.926-36.682 8.685-.454.324.519.648 16.526 1.555 7.065.389h17.304l32.21 2.398 8.426 5.574 5.055 6.805-.843 5.184-12.962 6.611-17.498-4.148-40.83-9.721-14-3.5h-1.944v1.167l11.666 11.406 21.387 19.314 26.767 24.887 1.36 6.157-3.434 4.86-3.63-.518-23.526-17.693-9.073-7.972-20.545-17.304h-1.36v1.814l4.73 6.935 25.017 37.59 1.296 11.536-1.814 3.76-6.481 2.268-7.13-1.297-14.647-20.544-15.1-23.138-12.185-20.739-1.49.843-7.194 77.448-3.37 3.953-7.778 2.981-6.48-4.925-3.436-7.972 3.435-15.749 4.148-20.544 3.37-16.333 3.046-20.285 1.815-6.74-.13-.454-1.49.194-15.295 20.999-23.267 31.433-18.406 19.702-4.407 1.75-7.648-3.954.713-7.064 4.277-6.286 25.47-32.405 15.36-20.092 9.917-11.6-.065-1.686h-.583L44.07 198.125l-12.055 1.555-5.185-4.86.648-7.972 2.463-2.593 20.35-13.999-.064.065Z" />
  </svg>
);
export const OpenAIIcon: React.FC<{ size: number; color?: string }> = ({ size, color = "#000" }) => (
  <svg width={size} height={size} viewBox="0 0 256 260" fill={color}>
    <path d="M239.184 106.203a64.716 64.716 0 0 0-5.576-53.103C219.452 28.459 191 15.784 163.213 21.74A65.586 65.586 0 0 0 52.096 45.22a64.716 64.716 0 0 0-43.23 31.36c-14.31 24.602-11.061 55.634 8.033 76.74a64.665 64.665 0 0 0 5.525 53.102c14.174 24.65 42.644 37.324 70.446 31.36a64.72 64.72 0 0 0 48.754 21.744c28.481.025 53.714-18.361 62.414-45.481a64.767 64.767 0 0 0 43.229-31.36c14.137-24.558 10.875-55.423-8.083-76.483Zm-97.56 136.338a48.397 48.397 0 0 1-31.105-11.255l1.535-.87 51.67-29.825a8.595 8.595 0 0 0 4.247-7.367v-72.85l21.845 12.636c.218.111.37.32.409.563v60.367c-.056 26.818-21.783 48.545-48.601 48.601Zm-104.466-44.61a48.345 48.345 0 0 1-5.781-32.589l1.534.921 51.722 29.826a8.339 8.339 0 0 0 8.441 0l63.181-36.425v25.221a.87.87 0 0 1-.358.665l-52.335 30.184c-23.257 13.398-52.97 5.431-66.404-17.803ZM23.549 85.38a48.499 48.499 0 0 1 25.58-21.333v61.39a8.288 8.288 0 0 0 4.195 7.316l62.874 36.272-21.845 12.636a.819.819 0 0 1-.767 0L41.353 151.53c-23.211-13.454-31.171-43.144-17.804-66.405v.256Zm179.466 41.695-63.08-36.63L161.73 77.86a.819.819 0 0 1 .768 0l52.233 30.184a48.6 48.6 0 0 1-7.316 87.635v-61.391a8.544 8.544 0 0 0-4.4-7.213Zm21.742-32.69-1.535-.922-51.619-30.081a8.39 8.39 0 0 0-8.492 0L99.98 99.808V74.587a.716.716 0 0 1 .307-.665l52.233-30.133a48.652 48.652 0 0 1 72.236 50.391v.205ZM88.061 139.097l-21.845-12.585a.87.87 0 0 1-.41-.614V65.685a48.652 48.652 0 0 1 79.757-37.346l-1.535.87-51.67 29.825a8.595 8.595 0 0 0-4.246 7.367l-.051 72.697Zm11.868-25.58 28.138-16.217 28.188 16.218v32.434l-28.086 16.218-28.188-16.218-.052-32.434Z" />
  </svg>
);

const sv = (size: number, children: React.ReactNode, sw = 1.8, color = "currentColor") => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">{children}</svg>
);
export const GearIcon: React.FC<{ size?: number; color?: string }> = ({ size = 18, color }) =>
  sv(size, <><circle cx="12" cy="12" r="3.2" /><path d="M12 2.8v2.4M12 18.8v2.4M4.6 7.4l2.1 1.2M17.3 15.4l2.1 1.2M4.6 16.6l2.1-1.2M17.3 8.6l2.1-1.2" /></>, 1.7, color);
export const CheckCircle: React.FC<{ size?: number; color?: string }> = ({ size = 16, color }) =>
  sv(size, <><circle cx="12" cy="12" r="9.2" /><path d="M7.9 12.4l2.9 2.9 5.4-6" /></>, 2, color);
export const Chevron: React.FC<{ size?: number; color?: string; dir?: "down" | "right" }> = ({ size = 14, color, dir = "down" }) =>
  sv(size, <path d={dir === "down" ? "M6 9l6 6 6-6" : "M9 6l6 6-6 6"} />, 2, color);
export const LockIcon: React.FC<{ size?: number; color?: string }> = ({ size = 16, color }) =>
  sv(size, <><rect x="5" y="10.5" width="14" height="9.5" rx="2.4" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /></>, 2, color);
export const SearchIcon: React.FC<{ size?: number; color?: string }> = ({ size = 16, color }) =>
  sv(size, <><circle cx="11" cy="11" r="6.4" /><path d="M16 16l4 4" /></>, 1.9, color);
export const PlusIcon: React.FC<{ size?: number; color?: string }> = ({ size = 16, color }) => sv(size, <path d="M12 5v14M5 12h14" />, 1.9, color);
export const ArrowUp: React.FC<{ size?: number; color?: string }> = ({ size = 16, color = "#fff" }) => sv(size, <path d="M12 19V5M6 11l6-6 6 6" />, 2.4, color);
export const SidebarIcon: React.FC<{ size?: number }> = ({ size = 18 }) => sv(size, <><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><path d="M9.5 4.5v15" /></>, 1.6);

// ───────────────────────── status pill (colours from Sidebar.logic.ts) ─────────────────────────
export type PillKind = "working" | "done" | "completed" | "failed";
const PILL = {
  working: { label: "Working", fg: "#0284c7", dot: "#0ea5e9" },
  done: { label: "Done", fg: "#059669", dot: "#10b981" },
  completed: { label: "Completed", fg: "#059669", dot: "#10b981" },
  failed: { label: "Failed", fg: "#dc2626", dot: "#ef4444" },
} as const;
export const StatusPill: React.FC<{ kind: PillKind; label?: string; icon?: boolean; pulse?: number; style?: React.CSSProperties }> = ({ kind, label, icon, pulse = 0, style }) => {
  const p = PILL[kind];
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: p.fg, fontFamily: FONT, fontWeight: 600, fontSize: 13, whiteSpace: "nowrap", ...style }}>
      {icon ? <CheckCircle size={15} /> : <i style={{ width: 7, height: 7, borderRadius: "50%", background: p.dot, boxShadow: `0 0 0 ${pulse * 5}px ${p.dot}22`, display: "inline-block" }} />}
      {label ?? p.label}
    </span>
  );
};

// ───────────────────────── sidebar ─────────────────────────
export type ThreadRowData = { title: string; age: string; pill?: React.ReactNode; active?: boolean };
export const ThreadRow: React.FC<ThreadRowData & { width: number }> = ({ title, age, pill, active, width }) => (
  <div style={{ width, height: 40, display: "flex", alignItems: "center", gap: 8, padding: "0 12px", borderRadius: 10, background: active ? "rgba(15,16,18,0.05)" : "transparent", fontFamily: FONT, fontSize: 14.5, color: C.ink2 }}>
    {pill}
    <span style={{ flex: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontWeight: active ? 500 : 400 }}>{title}</span>
    <span style={{ color: C.mute, fontSize: 12.5 }}>{age}</span>
  </div>
);

export const Sidebar: React.FC<{
  width?: number;
  height: number;
  threads: ThreadRowData[];
  settings?: React.ReactNode;
  rtl?: boolean;
}> = ({ width = 270, height, threads, settings }) => (
  <div style={{ width, height, background: "#f7f7f6", borderRight: `1px solid ${C.line}`, padding: "18px 14px", boxSizing: "border-box", display: "flex", flexDirection: "column", fontFamily: FONT }}>
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 4px 14px" }}>
      <span style={{ color: C.mute }}><SidebarIcon /></span>
      <Orb size={26} />
      <span style={{ fontWeight: 600, fontSize: 18, color: C.ink }}>Sparky</span>
    </div>
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 8px", color: C.mute, fontSize: 14.5 }}>
      <SearchIcon size={16} /> <span style={{ flex: 1 }}>Search</span>
      <span style={{ fontSize: 11.5, border: `1px solid ${C.line}`, borderRadius: 6, padding: "2px 7px" }}>Ctrl+K</span>
    </div>
    <div style={{ fontSize: 11.5, letterSpacing: "0.1em", color: C.mute, fontWeight: 600, padding: "16px 8px 8px" }}>PROJECTS</div>
    <div style={{ fontSize: 14.5, fontWeight: 500, color: C.ink, padding: "6px 8px 6px", display: "flex", gap: 8, alignItems: "center" }}>
      <Chevron size={14} /> Sparky Release Lab
    </div>
    <div style={{ paddingLeft: 10, display: "flex", flexDirection: "column", gap: 2 }}>
      {threads.map((t, i) => (
        <ThreadRow key={i} {...t} width={width - 38} />
      ))}
    </div>
    <div style={{ flex: 1 }} />
    {settings}
  </div>
);

// ───────────────────────── composer ─────────────────────────
export const Composer: React.FC<{
  width: number;
  text?: React.ReactNode;
  placeholder?: string;
  model: React.ReactNode;
  stop?: boolean;
  height?: number;
}> = ({ width, text, placeholder = "Ask anything, @tag files/folders, $use skills, or / for commands", model, height = 132 }) => (
  <div style={{ width, height, borderRadius: 26, background: "#fff", border: `1px solid ${C.line}`, boxShadow: "0 18px 50px rgba(15,16,18,0.10), 0 2px 6px rgba(15,16,18,0.05)", padding: "20px 22px", boxSizing: "border-box", display: "flex", flexDirection: "column", justifyContent: "space-between", fontFamily: FONT }}>
    <div style={{ fontSize: 16, color: text ? C.ink : C.mute, minHeight: 24 }}>{text ?? placeholder}</div>
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      {model}
      <div style={{ flex: 1 }} />
      <div style={{ width: 38, height: 38, borderRadius: "50%", background: "#111", display: "grid", placeItems: "center" }}><ArrowUp size={18} /></div>
    </div>
  </div>
);

export const ModelChip: React.FC<{ icon: React.ReactNode; label: string; width?: number }> = ({ icon, label }) => (
  <div style={{ display: "inline-flex", alignItems: "center", gap: 9, fontSize: 15, color: C.ink2, fontWeight: 500, padding: "6px 10px 6px 8px", borderRadius: 10, background: "rgba(15,16,18,0.04)" }}>
    {icon}
    <span>{label}</span>
    <Chevron size={14} color={C.mute} />
  </div>
);

// ───────────────────────── desktop notification + taskbar ─────────────────────────
export const Toast: React.FC<{ title: string; body: string; width?: number; failed?: boolean }> = ({ title, body, width = 560, failed }) => (
  <div style={{ width, borderRadius: 16, background: "rgba(28,29,33,0.97)", color: "#fff", padding: "20px 24px", boxSizing: "border-box", fontFamily: FONT, boxShadow: "0 30px 70px rgba(10,20,60,0.35), 0 4px 12px rgba(0,0,0,0.25)", border: "1px solid rgba(255,255,255,0.08)" }}>
    <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 15, color: "rgba(255,255,255,0.62)", marginBottom: 12 }}>
      <Orb size={20} /> Sparky <span style={{ opacity: 0.5 }}>·</span> now
      {failed && <span style={{ marginLeft: "auto", color: "#ff8a8a", fontWeight: 600, display: "flex", gap: 6, alignItems: "center" }}><i style={{ width: 8, height: 8, borderRadius: "50%", background: "#ff5b5b", display: "inline-block" }} />Failed</span>}
    </div>
    <div style={{ fontSize: 22, fontWeight: 600, letterSpacing: "-0.01em" }}>{title}</div>
    <div style={{ fontSize: 18, color: "rgba(255,255,255,0.78)", marginTop: 6, lineHeight: 1.35 }}>{body}</div>
  </div>
);

export const Taskbar: React.FC<{ count: number; badgeScale?: number }> = ({ count, badgeScale = 1 }) => (
  <div style={{ width: 420, height: 78, borderRadius: 22, background: "rgba(255,255,255,0.72)", border: "1px solid rgba(15,16,18,0.08)", backdropFilter: "blur(30px)", boxShadow: "0 20px 50px rgba(30,50,120,0.18)", display: "flex", alignItems: "center", justifyContent: "center", gap: 22 }}>
    {[0, 1, 2].map((i) => (
      <div key={i} style={{ width: 46, height: 46, borderRadius: 12, background: i === 1 ? "transparent" : "rgba(15,16,18,0.05)", display: "grid", placeItems: "center", position: "relative" }}>
        {i === 1 ? (
          <>
            <Orb size={42} />
            {count > 0 && (
              <div style={{ position: "absolute", right: -9, bottom: -9, minWidth: 28, height: 28, borderRadius: 14, background: "#e11d48", color: "#fff", fontFamily: FONT, fontWeight: 700, fontSize: 16, display: "grid", placeItems: "center", transform: `scale(${badgeScale})`, border: "2px solid #fff", padding: "0 4px" }}>{count}</div>
            )}
          </>
        ) : (
          <div style={{ width: 22, height: 22, borderRadius: 6, background: "rgba(15,16,18,0.18)" }} />
        )}
      </div>
    ))}
  </div>
);

export const Kbd: React.FC<{ children: React.ReactNode; style?: React.CSSProperties }> = ({ children, style }) => (
  <span style={{ fontFamily: MONO, fontSize: 15, background: "rgba(15,16,18,0.06)", borderRadius: 8, padding: "4px 10px", color: C.ink2, ...style }}>{children}</span>
);

export const Toggle: React.FC<{ on: number; w?: number }> = ({ on, w = 64 }) => {
  const h = w * 0.58;
  return (
    <div style={{ width: w, height: h, borderRadius: h, background: on > 0.5 ? C.blue : "#cfd2d8", position: "relative", boxShadow: "inset 0 1px 3px rgba(0,0,0,0.12)" }}>
      <div style={{ position: "absolute", top: h * 0.09, left: h * 0.09 + on * (w - h), width: h * 0.82, height: h * 0.82, borderRadius: "50%", background: "#fff", boxShadow: "0 2px 6px rgba(0,0,0,0.25)" }} />
    </div>
  );
};

// ───────────────────────── a whole Sparky window (for depth shots) ─────────────────────────
export const SparkyWindow: React.FC<{ width?: number; height?: number; threads: ThreadRowData[]; title?: string }> = ({ width = 1100, height = 640, threads, title = "Run release health tests" }) => {
  const SB = 270;
  return (
    <div style={{ width, height, borderRadius: 22, background: "#fff", overflow: "hidden", boxShadow: "0 50px 110px rgba(30,40,90,0.25), 0 0 0 1px rgba(15,16,18,0.07)", display: "flex", fontFamily: FONT }}>
      <Sidebar width={SB} height={height} threads={threads} settings={<div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 8px", color: C.ink2, fontSize: 14.5 }}><GearIcon size={17} /> Settings</div>} />
      <div style={{ flex: 1, position: "relative", background: "#fff" }}>
        <div style={{ height: 58, borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "center", padding: "0 24px", fontSize: 16, fontWeight: 600, color: C.ink }}>{title}</div>
        <div style={{ padding: "26px 28px" }}>
          <div style={{ marginLeft: "auto", width: 430, background: "#f4f4f3", borderRadius: 16, padding: "14px 18px", fontSize: 15, color: C.ink, lineHeight: 1.45 }}>
            Run the release health test suite and report the exact pass count. Do not change files.
          </div>
          <div style={{ marginTop: 26, fontSize: 15.5, color: C.ink2 }}>All release-health checks passed.</div>
          <div style={{ marginTop: 14, borderRadius: 14, background: "#f6f6f5", border: `1px solid ${C.line}`, padding: "16px 18px", fontFamily: MONO, fontSize: 13.5, color: C.ink2, lineHeight: 1.75 }}>
            ✓ marks a fully tested release as ready<br />✓ flags a release with failing tests<br />✓ blocks an empty test run<br />tests 4 · pass 4 · fail 0
          </div>
        </div>
        <div style={{ position: "absolute", left: 28, right: 28, bottom: 24 }}>
          <Composer width={width - SB - 56} height={96} model={<ModelChip icon={<Orb size={18} />} label="GPT-5.6 Sol" />} />
        </div>
      </div>
    </div>
  );
};
