import { Easing } from "remotion";
export const C = {
  paper: "#f4f3f0",
  paper2: "#ecebe7",
  ink: "#0f1012",
  ink2: "#3a3c41",
  mute: "#8b8d93",
  line: "rgba(15,16,18,0.09)",
  blue: "#2f6bff",
  sky: "#38b6ff",
  cyan: "#7fdcff",
  emerald: "#10b981",
  amber: "#f59e0b",
  violet: "#8b5cf6",
  red: "#ef4444",
  clay: "#d97757",
  dark: "#07080a",
};
export const FONT = '"DM Sans", system-ui, -apple-system, "Segoe UI", sans-serif';
export const ARABIC = '"Segoe UI", "Tahoma", system-ui, sans-serif';
export const MONO = '"Cascadia Code", "Cascadia Mono", Consolas, ui-monospace, monospace';

// Frame-level findings from the reference teardown: nearly everything is ease-out
// with a soft tail; holds are short; nothing is linear.
export const eOut = Easing.bezier(0.16, 1, 0.3, 1);
export const eSoft = Easing.bezier(0.22, 1, 0.36, 1);
export const eInOut = Easing.bezier(0.65, 0, 0.35, 1);
export const eMove = Easing.bezier(0.45, 0, 0.15, 1);
export const eBack = Easing.bezier(0.34, 1.56, 0.64, 1); // slight overshoot (tag slap / pop)
