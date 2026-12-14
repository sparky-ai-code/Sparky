import { execFileSync } from "node:child_process";
import { deepStrictEqual } from "node:assert";
import { stripTypeScriptTypes } from "node:module";
import { readFileSync } from "node:fs";

const base = "44982c1865138478140ebaf91faa00670187b9b1";
const file = "sparky-desktop/source/apps/web/src/lib/turnDiffTree.ts";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
const load = async source => (await import("data:text/javascript;base64," + Buffer.from(stripTypeScriptTypes(source)).toString("base64"))).buildTurnDiffTree;
const oldTree = await load(git("show", base + ":" + file));
const newTree = await load(readFileSync(file, "utf8"));
const paths = git("ls-tree","-r","-z","--name-only", base).split("\0").filter(Boolean);
const webPaths = paths.filter(p => p.startsWith("sparky-desktop/source/apps/web/src/"));
const libPaths = webPaths.filter(p => p.includes("/web/src/lib/"));
const row = (path, i) => ({path, kind: "modified", additions: (i * 13) % 73, deletions: (i * 17) % 29});
const median = v => v.toSorted((a,b)=>a-b)[Math.floor(v.length/2)];
let checksum = 0;
const times = (tree, files, count) => {
  const start = performance.now();
  for (let i=0; i<count; i++) checksum += tree(files).length;
  return (performance.now()-start) / count;
};
for (const [name, sample, batch] of [
  ["Small: web library", libPaths.slice(0, 12), 100],
  ["Web sources", webPaths, 3],
  ["Whole tree", paths, 1],
]) {
  const files = sample.map(row);
  deepStrictEqual(newTree(files), oldTree(files));
  const measurements = [[], []];
  for(let j=-5;j<21;j++) {
    for(const id of j%2 ? [0,1] : [1,0]) {
      const ms=times(id?newTree:oldTree, files, batch);
      if(j>=0) measurements[id].push(ms);
    }
  }
  const [before,after] = measurements.map(median);
  console.log(name,files.length, "files", before.toFixed(4),"ms ->",after.toFixed(4),"ms", (before/after).toFixed(2)+"x");
}
console.log("Node",process.version,"locale",new Intl.Collator().resolvedOptions().locale,"checksum",checksum);
