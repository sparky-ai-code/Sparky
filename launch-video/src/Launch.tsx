import React from "react";
import { AbsoluteFill, Audio, Sequence, staticFile } from "remotion";
import { SCENES, sec } from "./timeline";
import { Fonts } from "./lib/motion";
import { Intro } from "./scenes/Intro";
import { TScene } from "./lib/fx";
import { ClaudeShot } from "./scenes/ClaudeShot";
import { WindowShot } from "./scenes/WindowShot";
import { LanguageShot } from "./scenes/LanguageShot";
import { AlsoShot, BrowserShot, OutroShot } from "./scenes/FinalShots";

const seq = (key: keyof typeof SCENES) => {
  const [a, b] = SCENES[key];
  return { from: sec(a), dur: sec(b) - sec(a) };
};
const T: React.FC<{ k: keyof typeof SCENES; inF?: number; outF?: number; inFrom?: number; outTo?: number; fx?: number; fy?: number; children: (dur: number) => React.ReactNode }> = ({ k, children, ...rest }) => {
  const { from, dur } = seq(k);
  return (
    <Sequence from={from} durationInFrames={dur} layout="none">
      <TScene dur={dur} {...rest}>{children(dur)}</TScene>
    </Sequence>
  );
};

export const Launch: React.FC = () => (
  <AbsoluteFill style={{ background: "#000" }}>
    <Fonts />
    <Audio src={staticFile("music.wav")} />
    <T k="intro" inF={1} outF={40} outTo={9} fx={618} fy={410}>{(d) => <Intro dur={d} />}</T>
    <T k="claude" inF={34} inFrom={0.7} outF={34} outTo={2.2}>{(d) => <ClaudeShot dur={d} />}</T>
    <T k="window" inF={34} inFrom={0.7} outF={34} outTo={2.4} fx={960} fy={540}>{(d) => <WindowShot dur={d} />}</T>
    <T k="language" inF={34} inFrom={0.7} outF={34} outTo={2.2}>{(d) => <LanguageShot dur={d} />}</T>
    <T k="browser" inF={34} inFrom={0.7} outF={34} outTo={2.2}>{(d) => <BrowserShot dur={d} />}</T>
    <T k="also" inF={34} inFrom={0.7} outF={34} outTo={2.2}>{(d) => <AlsoShot dur={d} />}</T>
    <T k="outro" inF={34} inFrom={0.7} outF={1} outTo={1}>{(d) => <OutroShot dur={d} />}</T>
  </AbsoluteFill>
);
