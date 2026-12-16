/** Read-only review of agreed Jest/Vitest checks, not a verdict about the author's intent. */
type WarningKind =
  | "assertion-removed"
  | "expectation-changed"
  | "skipped"
  | "narrowed"
  | "snapshot-changed";

export interface CheckChange {
  /** Host fingerprint covering the full old/new file pair, including uncommitted changes. */
  readonly changeId: string;
  readonly path: string;
  readonly before: string;
  readonly after: string;
  readonly acceptance?: {
    readonly changeId: string;
    readonly path: string;
    readonly reviewer: string;
    readonly reason: string;
  };
}

interface Location {
  readonly side: "before" | "after";
  readonly line: number;
}

interface Warning extends Location {
  readonly kind: WarningKind;
  readonly path: string;
  readonly previousLine?: number;
}

interface Assertion {
  readonly line: number;
  readonly signature: string;
  readonly group: string;
}

function scan(lines: readonly string[]) {
  const assertions: Assertion[] = [];
  const markers = new Map<string, { kind: "skipped" | "narrowed"; line: number }[]>();
  let group = "";
  let unsupported = 0;
  for (const [index, source] of lines.entries()) {
    const line = index + 1;
    const trimmed = source.trim();
    if (trimmed.length > 4096) {
      unsupported++;
      continue;
    }
    const declaration =
      /^(?:it|test|describe)(?:\.(skip|only|todo))?\s*\(\s*["']([^"']+)["']/u.exec(trimmed);
    if (declaration) {
      group = declaration[2] ?? "";
      if (declaration[1]) {
        const key = declaration[1] + ":" + group;
        const bucket = markers.get(key) ?? [];
        bucket.push({ kind: declaration[1] === "only" ? "narrowed" : "skipped", line });
        markers.set(key, bucket);
      }
    }
    if (!/^(?:await\s+)?expect\s*\(/u.test(trimmed)) continue;
    // Compare the matcher and expected value, ignoring renames on the actual side.
    const matcher = /\)\s*(\.(?:(?:not|resolves|rejects)\.)*to[A-Z]\w*\(.*\))\s*;?$/u.exec(trimmed);
    if (matcher?.[1]) assertions.push({ line, signature: matcher[1], group });
    else unsupported++;
  }
  return { assertions, markers, unsupported };
}

export function reviewCheckChange(change: CheckChange) {
  const { path, before, after, acceptance, changeId } = change;
  if (
    typeof path !== "string" ||
    !path.trim() ||
    typeof changeId !== "string" ||
    !changeId.trim()
  ) {
    throw new Error("Missing check-change identity.");
  }
  const previous = before.split(/\r?\n/u);
  const next = after.split(/\r?\n/u);
  const warnings: Warning[] = [];
  let unsupported = 0;
  if (path.endsWith(".snap")) {
    if (before.trim() && before !== after) {
      const index = previous.findIndex((line, i) => line !== next[i]);
      const line = index === -1 ? previous.length + 1 : index + 1;
      warnings.push({
        path,
        kind: "snapshot-changed",
        side: line > next.length ? "before" : "after",
        line,
      });
    }
  } else {
    const oldChecks = scan(previous);
    const newChecks = scan(next);
    unsupported = oldChecks.unsupported + newChecks.unsupported;
    for (const [key, markers] of newChecks.markers) {
      for (const marker of markers.slice(oldChecks.markers.get(key)?.length ?? 0)) {
        warnings.push({ path, side: "after", ...marker });
      }
    }
    // Multisets preserve duplicate assertions. Cancel exact matches before looking for edits.
    const bySignature = new Map<string, Assertion[]>();
    const key = (a: Assertion) => JSON.stringify([a.group, a.signature]);
    for (const assertion of newChecks.assertions) {
      const bucket = bySignature.get(key(assertion)) ?? [];
      bucket.push(assertion);
      bySignature.set(key(assertion), bucket);
    }
    const missing = oldChecks.assertions.filter((a) => !bySignature.get(key(a))?.pop());
    const unmatched = new Map<string, Assertion[]>();
    for (const bucket of bySignature.values()) {
      for (const assertion of bucket) {
        const group = unmatched.get(assertion.group) ?? [];
        group.push(assertion);
        unmatched.set(assertion.group, group);
      }
    }
    for (const removed of missing) {
      const replacement = unmatched.get(removed.group)?.pop();
      warnings.push(
        replacement
          ? {
              path,
              kind: "expectation-changed",
              side: "after",
              line: replacement.line,
              previousLine: removed.line,
            }
          : { path, kind: "assertion-removed", side: "before", line: removed.line },
      );
    }
  }
  const accepted =
    warnings.length > 0 &&
    changeId.trim() &&
    acceptance?.changeId === changeId &&
    acceptance.path === path &&
    acceptance.reviewer.trim() &&
    acceptance.reason.trim()
      ? { changeId, path, reviewer: acceptance.reviewer, reason: acceptance.reason }
      : null;
  return {
    warnings,
    unsupported,
    accepted,
    needsReview: unsupported > 0 || (warnings.length > 0 && !accepted),
  };
}
