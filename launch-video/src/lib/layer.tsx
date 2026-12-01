import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { eInOut, eOut } from "../theme";
import { prog } from "./motion";

/** A layer visible between frames a..b (scene-local), crossfading with a soft blur. */
export const Layer: React.FC<{ a: number; b: number; fin?: number; fout?: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ a, b, fin = 16, fout = 16, children, style }) => {
  const f = useCurrentFrame();
  if (f < a - 1 || f > b + 1) return null;
  const i = prog(f, a, fin, eOut);
  const o = prog(f, b - fout, fout, eInOut);
  const op = i * (1 - o);
  const blur = (1 - i) * 14 + o * 12;
  return <AbsoluteFill style={{ opacity: op, filter: blur > 0.3 ? `blur(${blur}px)` : undefined, ...style }}>{children}</AbsoluteFill>;
};
