type FileIdentity = { name: string; platform?: string };

// A stable draft has at most 20 files. Match by platform as well as name when
// supplied; old clients can omit the platform only for unambiguous names.
export function matchDraftUploads<T extends FileIdentity>(draft: FileIdentity[], uploads: T[]): T[] {
  if (uploads.length !== draft.length) throw new Error("Every selected file must finish uploading.");
  const matched = new Map<FileIdentity, T>();
  for (const upload of uploads) {
    const candidates = draft.filter(
      (file) => file.name === upload.name && (upload.platform === undefined || upload.platform === file.platform),
    );
    if (candidates.length === 0) throw new Error(`No matching release file for ${upload.name}.`);
    if (candidates.length > 1) throw new Error(`Specify a platform for ${upload.name}.`);
    const [file] = candidates;
    if (matched.has(file)) throw new Error(`Duplicate upload for ${file.name}.`);
    matched.set(file, upload);
  }
  // Equal counts and distinct matches guarantee every draft file was assigned.
  return draft.map((file) => matched.get(file)!);
}
