// Pure data: shared by the visuals (React) and the audio generator (node).
export const FPS = 60;
export const W = 1920;
export const H = 1080;

// [start, end] in seconds. Scenes overlap ~0.5s so hand-offs are blur/bloom, never hard cuts.
export const SCENES = {
  hook: [0, 4.4],
  reveal: [3.9, 8.6],
  claude: [8.2, 19.8],
  notify: [19.3, 26.8],
  polish: [26.3, 31.3],
  language: [30.8, 37.9],
  browser: [37.4, 44.0],
  also: [43.5, 48.2],
  outro: [47.7, 56.0],
} as const;

export const TOTAL_SECONDS = 56.0;
export const TOTAL_FRAMES = Math.round(TOTAL_SECONDS * FPS);
export const sec = (s: number) => Math.round(s * FPS);

// Facts, all taken from the eight PRs merged to main in the last 7 days (gh pr view).
export const STATS = { prs: 8, files: 108, added: 6273, removed: 677 };
