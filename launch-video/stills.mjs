// usage: node stills.mjs <outPrefix> <frame> <frame> ...   (bundles once, renders many stills)
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";
import path from "node:path";
import fs from "node:fs";
const [prefix, ...frames] = process.argv.slice(2);
const entry = path.resolve("src/index.ts");
const serveUrl = await bundle({ entryPoint: entry, onProgress: () => {} });
const comp = await selectComposition({ serveUrl, id: "Sparky151Launch" });
fs.mkdirSync("out/stills", { recursive: true });
for (const fr of frames) {
  const output = `out/stills/${prefix}_${String(fr).padStart(4, "0")}.png`;
  await renderStill({ composition: comp, serveUrl, frame: Number(fr), output, imageFormat: "png" });
}
console.log("rendered", frames.length, "stills");
