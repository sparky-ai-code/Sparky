import type { ProjectEntry } from "@sparky/contracts";

/** Build the tree's paths, selection kinds, and file counter together. */
export function buildFileBrowserTreeInput(entries: readonly ProjectEntry[]) {
  const paths = new Array<string>(entries.length);
  const entryKinds = new Map<string, ProjectEntry["kind"]>();
  let fileCount = 0;
  for (let index = 0; index < entries.length; index += 1) {
    const { path, kind } = entries[index]!;
    entryKinds.set(path, kind);
    if (kind === "file") {
      paths[index] = path;
      fileCount += 1;
    } else {
      paths[index] = `${path}/`;
    }
  }
  return { paths, entryKinds, fileCount };
}
