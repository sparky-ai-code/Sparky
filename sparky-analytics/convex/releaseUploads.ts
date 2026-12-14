type FileIdentity = { name: string; platform?: string };

// A draft has at most 20 files. Prefer an exact identity, including an
// untagged legacy file when it coexists with tagged files in a beta release.
function matchingFiles<T extends FileIdentity>(files: T[], { name, platform }: FileIdentity): T[] {
  const named = files.filter((file) => file.name === name);
  const exact = named.filter((file) => file.platform === platform);
  return platform === undefined && exact.length === 0 ? named : exact;
}

// An ambiguous public lookup must not serve the first architecture by accident.
export function findReleaseAsset<T extends FileIdentity>(files: T[], identity: FileIdentity): T | undefined {
  const candidates = matchingFiles(files, identity);
  return candidates.length === 1 ? candidates[0] : undefined;
}

export function matchDraftUploads<T extends FileIdentity>(draft: FileIdentity[], uploads: T[]): T[] {
  if (uploads.length !== draft.length) throw new Error("Every selected file must finish uploading.");
  const matched = new Map<FileIdentity, T>();
  for (const upload of uploads) {
    const candidates = matchingFiles(draft, upload);
    if (candidates.length === 0) throw new Error(`No matching release file for ${upload.name}.`);
    if (candidates.length > 1) throw new Error(`Specify a platform for ${upload.name}.`);
    const [file] = candidates;
    if (matched.has(file)) throw new Error(`Duplicate upload for ${file.name}.`);
    matched.set(file, upload);
  }
  // Equal counts and distinct matches guarantee every draft file was assigned.
  return draft.map((file) => matched.get(file)!);
}
