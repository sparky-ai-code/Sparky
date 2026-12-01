# Sparky 1.5.1 launch film

A 56 s, 1920×1080, 60 fps [Remotion](https://www.remotion.dev) film covering the eight PRs merged in the 7 days before 1.5.1
(#151 Claude Code provider, #153 Ask tool removed, #154 browser tools, #158 settings gear, #159 notifications,
#160 languages, #161 Completed→Done, #162 auto-scroll setting).

This folder is standalone: it is not part of the app build and nothing in the app imports it.

```bash
cd launch-video
npm ci
npm run assets     # copies font/logo/hero from sparky-website/ into public/
npm run audio      # generates + masters the soundtrack (needs ffmpeg)
npm run studio     # live preview
npm run render     # → out/sparky-1.5.1-launch.mp4
```

CI renders it on every PR touching this folder and uploads the MP4 as the `sparky-1.5.1-launch` artifact.

Facts on screen (UI strings, tool names, language strings, line counts) were read from the merged code / `gh pr view`.
The totals in `src/timeline.ts` (`STATS`) are the sums over those eight PRs.
