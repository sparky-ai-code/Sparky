#!/usr/bin/env node
// @effect-diagnostics nodeBuiltinImport:off - This offline CLI reads a bounded stream and one local ballot.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeReadlinePromises from "node:readline/promises";
import { evidenceReport, type ReportInput } from "../src/commander/verification/report.ts";
import { blindComparison, type Candidate } from "../src/commander/verification/studies.ts";
import { readTestRun } from "../src/commander/verification/testReport.ts";

const MAX_BYTES = 4 * 1024 * 1024;

async function readJson(stream: AsyncIterable<Buffer>): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new Error("Oversize report.");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function print(value: unknown) {
  process.stdout.write(JSON.stringify(value, null, 2) + "\n");
}

async function main(args: string[]) {
  const [mode, selector, exit] = args;
  if (mode === "--help") {
    process.stdout.write(
      [
        "node scripts/commander-evidence.ts < evidence.json",
        "node scripts/commander-evidence.ts suite|selection SELECTOR RUNNER_EXIT_CODE < vitest.json",
        "node scripts/commander-evidence.ts --blind two-attempts.json",
        "Read only. See docs/commander-evidence.md for the v1 format.",
      ].join("\n") + "\n",
    );
    return;
  }
  if (mode === "--blind" && selector && args.length === 2) {
    if (!NodeFS.statSync(selector).isFile()) throw new Error("Expected a ballot file.");
    const pair = await readJson(NodeFS.createReadStream(selector, { end: MAX_BYTES }));
    if (!Array.isArray(pair) || pair.length !== 2) throw new Error("Expected two candidates.");
    const ballot = blindComparison(
      pair[0] as Candidate,
      pair[1] as Candidate,
      NodeCrypto.randomInt(2) === 1,
    );
    if (ballot.kind === "mismatch") {
      print(ballot);
      process.exitCode = 1;
      return;
    }
    print(ballot.choices);
    const reader = NodeReadlinePromises.createInterface({
      input: process.stdin,
      output: process.stderr,
    });
    try {
      const vote = (await reader.question("Choose A, B, tie or neither: ")).trim();
      if (vote !== "A" && vote !== "B" && vote !== "tie" && vote !== "neither") {
        throw new Error("Invalid vote.");
      }
      print(ballot.vote(vote));
    } finally {
      reader.close();
    }
    return;
  }
  if (
    (mode === "suite" || mode === "selection") &&
    selector?.trim() &&
    exit &&
    /^\d{1,3}$/u.test(exit) &&
    args.length === 3
  ) {
    const result = readTestRun({
      scope: mode,
      selector,
      runnerExitCode: Number(exit),
      truncated: false,
      report: await readJson(process.stdin),
    });
    print(result);
    if (result.state !== "passed" && result.state !== "targeted") process.exitCode = 1;
    return;
  }
  if (args.length) throw new Error("Unknown mode.");
  const report = evidenceReport((await readJson(process.stdin)) as ReportInput);
  print(report);
  // Report construction is not a CI pass. Never downgrade inconclusive evidence to green.
  if (
    report.results.some((r) => r.status !== "passed") ||
    report.changes.some((r) => r.needsReview) ||
    report.comparisons.some((r) =>
      r.reproductionRequested
        ? r.reproduction !== "reproduced-and-fixed"
        : r.attribution !== "resolved" && r.attribution !== "unchanged-pass",
    ) ||
    report.studies.some((s) => s.cases.some((c) => c.failed || c.unscored || c.missing))
  ) {
    process.exitCode = 1;
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).catch(() => {
    // Never echo raw input, evaluator output, filesystem paths, or exception text.
    process.stderr.write(
      "Invalid or incomplete evidence. Use --help for the input format (4 MiB limit).\n",
    );
    process.exitCode = 2;
  });
}
