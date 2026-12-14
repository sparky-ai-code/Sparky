import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { registerHooks } from "node:module";
import assert from "node:assert/strict";

const root = process.env.BASE ?? process.cwd();
const src = resolve(root, "sparky-desktop/source");
const variants = process.argv.slice(2);
const paths = execFileSync("git", ["-C", root, "ls-files", "-z"], { encoding: "utf8" })
  .split("\0").filter(Boolean);
const entries = paths.map(path => ({ kind: "file", path }));
const skills = Array.from({ length: 1000 }, (_,i) => {
  const stem = ["build-native-ui", "gh-fix-ci", "repo-search", "markdown-export", "browser-automation", "review-chat", "design-check", "agent-stats", "日本語-設定", "outil-équipe"][i % 10];
  return {
    name: stem + "-" + i,
    displayName: stem.replaceAll("-", " ") + " " + i,
    shortDescription: "Use " + stem + " on projects",
    description: "Analyze the active repository, report results and store metadata for " + stem,
    scope: "project", enabled: i % 17 !== 0,
  };
});
const models = Array.from({ length: 500 }, (_,i) => ({
  name: ["Opus", "Codex", "Claude", "Qwen", "GPT"][i % 5] + " " + i,
  driverKind: ["codex", "claudeAgent", "opencode"][i % 3],
  providerDisplayName: ["GitHub Copilot", "Codex Personal", "OpenAI", "Cloud"][i%4],
  isFavorite: i%13 === 0,
}));
const queries = ["c", "chat", "cht hdr", "index", "provider", "xyznotfound"];
const skillQueries = ["ui", "gh-fix", "gfc", "repo", "review", "設定", "missing"];
const modelQueries = ["op", "coplt op", "codex", "personal", "qwn", "missing"];
const expanded = new Set();
registerHooks({
  resolve(specifier, context, next) {
    if(specifier === "@sparky/shared/searchRanking") {
      const variant = new URL(context.parentURL).searchParams.get("variant");
      return { shortCircuit: true, url: pathToFileURL(resolve(variant)).href };
    }
    if(specifier === "./providerSkillPresentation") return next("./providerSkillPresentation.ts", context);
    return next(specifier, context);
  }
});
const runs = [];
for (const variant of variants) {
  const get = path => import(pathToFileURL(resolve(src, "apps", path)).href+"?variant="+encodeURIComponent(variant));
  const { buildFileTree, flattenFileTree } = await get("mobile/src/features/files/fileTree.ts");
  const { searchProviderSkills } = await get("web/src/providerSkillSearch.ts");
  const { scoreModelPickerSearch } = await get("web/src/components/chat/modelPickerSearch.ts");
  const nodes = buildFileTree(entries);
  runs.push({
    file: () => queries.map(searchQuery => flattenFileTree({ nodes, expanded, searchQuery })),
    skill: () => skillQueries.map(query => searchProviderSkills(skills, query, 20)),
    model: () => modelQueries.map(query => models.map(model => scoreModelPickerSearch(model,query))),
  });
}
console.log(process.version, paths.length, "paths", variants);
let sink = 0;
for (const name of Object.keys(runs[0])) {
  const values = runs.map(() => []);
  const expected = runs[0][name]();
  console.log(name, "row counts", expected.map(group => group.filter(x=>x!==null).length));
  for (const run of runs.slice(1)) assert.deepStrictEqual(run[name](),expected);
  const warmups = Number(process.env.WARMUPS ?? 10), samples = Number(process.env.SAMPLES ?? 31);
  for (let i=0; i< warmups + samples; i++) {
    for (let j=0; j<runs.length; j++) {
      const k = (i+j) % runs.length;
      const start = performance.now();
      const out = runs[k][name]();
      const elapsed = performance.now()-start;
      sink += out.reduce((n,r) => n + r.length,0);
      if(i>=warmups) values[k].push(elapsed);
    }
  }
  const ms = values.map(v=>v.sort((a,b)=>a-b)[Math.floor(v.length/2)]);
  console.log(name, ms.map(t=>+t.toFixed(3)), "ms; improvement",ms.map(t=>+(ms[0]/t).toFixed(2)));
}
console.log("sink", sink);
