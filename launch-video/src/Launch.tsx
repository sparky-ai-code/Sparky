import React from "react";
import { AbsoluteFill, Audio, Sequence, staticFile } from "remotion";
import { SCENES, sec } from "./timeline";
import { Fonts, Scene } from "./lib/motion";
import { Hook, Reveal } from "./scenes/HookReveal";
import { ClaudeScene } from "./scenes/ClaudeScene";
import { NotifyScene, PolishScene } from "./scenes/NotifyPolish";
import { LanguageScene } from "./scenes/LanguageScene";
import { AlsoScene, BrowserScene, OutroScene } from "./scenes/BrowserAlsoOutro";

const seq = (key: keyof typeof SCENES) => {
  const [a, b] = SCENES[key];
  return { from: sec(a), dur: sec(b) - sec(a) };
};
const S: React.FC<{ k: keyof typeof SCENES; inF?: number; outF?: number; children: React.ReactNode }> = ({ k, inF, outF, children }) => {
  const { from, dur } = seq(k);
  return (
    <Sequence from={from} durationInFrames={dur} layout="none">
      <Scene dur={dur} inF={inF} outF={outF}>{children}</Scene>
    </Sequence>
  );
};

export const Launch: React.FC = () => (
  <AbsoluteFill style={{ background: "#000" }}>
    <Fonts />
    <Audio src={staticFile("music.wav")} />
    <S k="hook" inF={1} outF={20}><Hook /></S>
    <S k="reveal" inF={20} outF={26}><Reveal /></S>
    <S k="claude" inF={24} outF={26}><ClaudeScene /></S>
    <S k="notify" inF={24} outF={24}><NotifyScene /></S>
    <S k="polish" inF={24} outF={24}><PolishScene /></S>
    <S k="language" inF={24} outF={24}><LanguageScene /></S>
    <S k="browser" inF={24} outF={24}><BrowserScene /></S>
    <S k="also" inF={24} outF={24}><AlsoScene /></S>
    <S k="outro" inF={24} outF={2}><OutroScene /></S>
  </AbsoluteFill>
);
