export type FileStat = { path: string; insertions: number; deletions: number };

export function addNumstatEntries(stdout: string, filesByPath: Map<string, FileStat>): void {
  let nextTab = stdout.indexOf("\t");
  for (let start = 0, end = 0; start < stdout.length && nextTab >= 0; start = end + 1) {
    end = stdout.indexOf("\n", start);
    if (end === -1) end = stdout.length;
    if (nextTab >= end) continue;
    const firstTab = nextTab;
    nextTab = stdout.indexOf("\t", firstTab + 1);
    if (nextTab === -1 || nextTab >= end) continue;
    const secondTab = nextTab;

    // Only scan forward; remember the tab found in the next row instead of
    // rescanning large tab-free stretches for every row.
    let lastTab = secondTab;
    while ((nextTab = stdout.indexOf("\t", lastTab + 1)) !== -1 && nextTab < end) {
      lastTab = nextTab;
    }
    // Keep the last field when Git reports separate source and destination paths.
    const rawPath = stdout.slice(lastTab + 1, end).trim();
    if (rawPath.length === 0) continue;
    const renameArrowIndex = rawPath.indexOf(" => ");
    const normalizedPath =
      renameArrowIndex >= 0 ? rawPath.slice(renameArrowIndex + " => ".length).trim() : rawPath;
    const path = normalizedPath || rawPath;
    let stat = filesByPath.get(path);
    if (!stat) {
      stat = { path, insertions: 0, deletions: 0 };
      filesByPath.set(path, stat);
    }

    const added = Number.parseInt(stdout.slice(start, firstTab), 10);
    const deleted = Number.parseInt(stdout.slice(firstTab + 1, secondTab), 10);
    if (Number.isFinite(added)) stat.insertions += added;
    if (Number.isFinite(deleted)) stat.deletions += deleted;
  }
}
