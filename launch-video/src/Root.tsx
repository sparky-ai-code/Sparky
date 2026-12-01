import React from "react";
import { Composition } from "remotion";
import { Launch } from "./Launch";
import { FPS, H, TOTAL_FRAMES, W } from "./timeline";

export const Root: React.FC = () => (
  <Composition id="Sparky151Launch" component={Launch} durationInFrames={TOTAL_FRAMES} fps={FPS} width={W} height={H} />
);
