import { useMemo, useState } from "react";

import { cn } from "../../../lib/utils";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import {
  comparePatch,
  findFiles,
  indexPatch,
  nextUnread,
  pinPatch,
  type PatchFile,
  type PatchIndex,
} from "./patchIndex.ts";
import {
  bindRange,
  rememberReading,
  resumeReading,
  toggleHunk,
  type ReadingRange,
  type ReadingSession,
} from "./readingSession.ts";

function RawDiff({ diff }: { diff: string }) {
  const lines = diff.split("\n");
  let offset = 0;
  return (
    <div className="min-w-0 overflow-x-auto font-mono text-[12px] leading-5">
      {lines.map((source) => {
        const line = source.endsWith("\r") ? source.slice(0, -1) : source;
        const start = offset;
        offset += source.length + 1;
        const added = line.startsWith("+") && !line.startsWith("+++");
        const removed = line.startsWith("-") && !line.startsWith("---");
        const hunk = line.startsWith("@@");
        const fileHeader = line.startsWith("diff --git ");
        return (
          <div
            key={start}
            className={cn(
              "min-h-5 min-w-max whitespace-pre px-4",
              fileHeader &&
                "mt-3 border-y border-border bg-muted/70 py-1 font-semibold text-foreground",
              hunk && "bg-accent/50 text-accent-foreground",
              added && "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
              removed && "bg-destructive/10 text-destructive",
              !fileHeader && !hunk && !added && !removed && "text-foreground/80",
            )}
          >
            {line || " "}
          </div>
        );
      })}
    </div>
  );
}

interface ReaderProps {
  readonly account: string | null;
  readonly pullRequest: string;
  readonly baseSha: string | undefined;
  readonly headSha: string | null;
  readonly changedFiles: number | undefined;
  readonly diff: string;
}

export function PatchReader(props: ReaderProps) {
  const index = useMemo(() => indexPatch(props.diff), [props.diff]);
  const range = bindRange({ ...props, indexedFiles: index.files.length });
  if (!range) {
    return (
      <>
        <p role="status" className="px-4 pt-3 text-xs text-muted-foreground">
          Unverified range or incomplete file list. Showing the available patch without read marks.
        </p>
        <RawDiff diff={props.diff} />
      </>
    );
  }
  return <BoundReader range={range} index={index} />;
}

function fileProgress(file: PatchFile, read: ReadonlySet<number>) {
  if (!file.hunks.length) return "Raw only";
  const completed = file.hunks.filter((_, offset) => read.has(file.first + offset)).length;
  return `${completed}/${file.hunks.length} read`;
}

function BoundReader({ range, index }: { range: ReadingRange; index: PatchIndex }) {
  const [saved, setSaved] = useState(() => resumeReading(range));
  const [search, setSearch] = useState("");
  const [changedOnly, setChangedOnly] = useState(false);
  const [manualOnly, setManualOnly] = useState(false);
  const [limit, setLimit] = useState(40);
  const [full, setFull] = useState(false);
  const session = resumeReading(range, saved);
  const { read, pin } = session;
  const current = useMemo(
    () => pinPatch(index, range.base, range.head),
    [index, range.base, range.head],
  );
  const comparison = useMemo(() => pin && comparePatch(pin, current), [pin, current]);
  const manualTotal = index.files.filter((entry) => entry.manualReason !== null).length;
  const visible = findFiles(index, search).filter(
    (file) =>
      (!changedOnly || !comparison?.matches.has(file.title)) &&
      (!manualOnly || !manualTotal || file.manualReason !== null),
  );
  const selected = index.files[session.file];
  const file = selected && visible.includes(selected) ? selected : visible[0];
  const hunk = file === selected ? session.hunk : 0;
  const selectedId = file && file.hunks.length ? file.first + hunk : -1;
  const next = nextUnread(visible, read, selectedId);
  const rawCount = index.files.filter((entry) => !entry.hunks.length).length;

  function save(nextSession: ReadingSession) {
    rememberReading(nextSession);
    setSaved(nextSession);
  }
  function go(target: PatchFile, at = 0) {
    save({ ...session, file: index.files.indexOf(target), hunk: at });
  }
  function jumpUnread() {
    if (next === undefined) return;
    const target = visible.find(
      (entry) => entry.first <= next && next < entry.first + entry.hunks.length,
    );
    if (target) go(target, next - target.first);
  }
  function delta(entry: PatchFile) {
    if (!comparison) return null;
    if (comparison.matches.has(entry.title)) return "Same patch";
    return comparison.uncertain.has(entry.title) ? "Check manually" : "New or edited";
  }
  return (
    <section aria-label="Review code changes">
      <div className="space-y-2 border-b border-border px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span aria-live="polite" className="font-medium tabular-nums">
            {read.size} of {index.hunkCount} text hunks read
          </span>
          {rawCount > 0 && <span>{rawCount} raw only</span>}
          <span className="font-mono text-muted-foreground" title={`${range.base}…${range.head}`}>
            {range.base.slice(0, 7)}…{range.head.slice(0, 7)}
          </span>
          <Button size="xs" variant="outline" className="ml-auto" onClick={() => setFull(!full)}>
            {full ? "Hunk view" : "Full diff"}
          </Button>
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              save({ ...session, pin: pin ? null : current });
              setChangedOnly(false);
            }}
          >
            {pin ? "Clear pin" : "Pin for comparison"}
          </Button>
        </div>
        <p className="text-muted-foreground">
          Local to this window. Reading never stages code or approves a PR.
        </p>
        {comparison && pin && (
          <div className="space-y-1">
            <p>
              Compared with {pin.base.slice(0, 7)}…{pin.head.slice(0, 7)}: {comparison.matches.size}{" "}
              identical file patches · {comparison.uncertain.size} uncertain.
            </p>
            {comparison.baseMoved && (
              <p className="font-medium">Base changed. Identical patches may behave differently.</p>
            )}
            {comparison.absent.size > 0 && (
              <details>
                <summary className="cursor-pointer">
                  {comparison.absent.size} path{comparison.absent.size === 1 ? "" : "s"} no longer
                  in this diff
                </summary>
                {[...comparison.absent].map((name) => (
                  <p className="break-all font-mono" key={name}>
                    {name}
                  </p>
                ))}
              </details>
            )}
            {!full && (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={changedOnly}
                  onChange={(event) => setChangedOnly(event.currentTarget.checked)}
                />
                Show only new, edited or uncertain files
              </label>
            )}
          </div>
        )}
        {!full && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-40 flex-1">
                <Input
                  type="search"
                  nativeInput
                  size="sm"
                  aria-label="Find changed files"
                  placeholder="Find a file…"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.currentTarget.value);
                    setLimit(40);
                  }}
                />
              </div>
              <Button
                size="xs"
                variant="outline"
                onClick={jumpUnread}
                disabled={next === undefined || next === selectedId}
              >
                Next unread
              </Button>
            </div>
            {manualTotal > 0 && (
              <div className="space-y-1">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={manualOnly}
                    onChange={(event) => setManualOnly(event.currentTarget.checked)}
                  />
                  Only files without a verified inline target ({manualTotal})
                </label>
                <p className="text-muted-foreground">
                  AI findings need an added line. This shows eligibility, not whether a review ran.
                </p>
              </div>
            )}
            <details className="group">
              <summary className="cursor-pointer truncate py-1">
                {visible.length} file{visible.length === 1 ? "" : "s"}
                {file && (
                  <>
                    {" "}
                    · <span className="font-mono">{file.title}</span> · {fileProgress(file, read)}{" "}
                    {delta(file)} {file.manualReason}
                  </>
                )}
              </summary>
              <div className="my-1 max-h-52 overflow-y-auto rounded-md border border-border">
                {visible.slice(0, limit).map((entry) => (
                  <button
                    key={entry.offset}
                    type="button"
                    aria-current={entry === file ? "true" : undefined}
                    className="flex w-full items-center gap-3 px-2 py-1.5 text-left hover:bg-muted aria-current:bg-accent"
                    onClick={(event) => {
                      go(entry);
                      event.currentTarget.closest("details")?.removeAttribute("open");
                    }}
                  >
                    <span className="min-w-0 flex-1 break-all font-mono">{entry.title}</span>
                    <span>
                      {delta(entry)} {entry.manualReason}
                    </span>
                    <span>{fileProgress(entry, read)}</span>
                  </button>
                ))}
                {visible.length > limit && (
                  <Button size="xs" variant="ghost" onClick={() => setLimit(limit + 40)}>
                    Show more files
                  </Button>
                )}
              </div>
            </details>
            {!file ? (
              <p role="status">No files match. Clear the filter or open the full diff.</p>
            ) : selectedId < 0 ? (
              <p role="status">No complete text hunks. Inspect this file manually.</p>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1">
                  Hunk
                  <select
                    className="rounded border border-border bg-background p-1"
                    value={hunk}
                    onChange={(event) => go(file, Number(event.currentTarget.value))}
                  >
                    {file.hunks.map((part, offset) => (
                      <option key={part.offset} value={offset}>
                        {offset + 1} of {file.hunks.length}
                        {read.has(file.first + offset) ? " · Read" : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={() =>
                    save(
                      toggleHunk({ ...session, file: index.files.indexOf(file), hunk }, selectedId),
                    )
                  }
                >
                  {read.has(selectedId) ? "Mark unread" : "Mark read"}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
      {full ? (
        <RawDiff diff={range.diff} />
      ) : (
        file && <RawDiff diff={file.hunks[hunk] ? file.header + file.hunks[hunk].text : file.raw} />
      )}
    </section>
  );
}
