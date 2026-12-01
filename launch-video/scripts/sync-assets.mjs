// Brand assets already live in sparky-website/; copy them into public/ instead of committing duplicates.
import fs from "node:fs";
import path from "node:path";
const site = path.resolve("..", "sparky-website");
const map = {
  "assets/dm-sans-latin.woff2": "dm-sans.woff2",
  "hero-iridescent.png": "hero.png",
  "assets/sparky-symbol.png": "symbol.png",
  "assets/sparky-favicon.png": "orb.png",
};
fs.mkdirSync("public", { recursive: true });
for (const [from, to] of Object.entries(map)) fs.copyFileSync(path.join(site, from), path.join("public", to));
console.log("synced", Object.keys(map).length, "assets");
