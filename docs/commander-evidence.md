# Commander verification

Commander activity separates the text judge from independent checks. A matched summary is not proof.
The activity note identifies a partial input, an evaluator error, a worker error, or a goal match.
Legacy activity remains readable. The normal thread stream supplies no test metadata, so existing
threads say **Summary only**. A host can pass trusted, scoped observations on
`ThreadFinishedEvent.evidence`; a worker message cannot grant itself verification. No change to
retries, permissions, turn completion, worktrees, or merges is made here.

## Read a runner report

From `sparky-desktop/source/apps/server` with Node 24, use the actual runner exit code. In Bash:

```sh
rc=0
../../node_modules/.bin/vp test run src/commander/verification --reporter=json > checks.json || rc=$?
node scripts/commander-evidence.ts selection src/commander/verification "$rc" < checks.json
```

Use `suite` only for a complete suite. A complete run, targeted run, empty collection, all-skipped,
partial, truncated, failed or unknown result stays distinct. With a name filter pass the exact
fully-qualified test name as the selector. The reporter cannot reconstruct the invocation, so the
calling host must supply a trustworthy scope and native status, not a pipeline status.

## Read a saved evidence packet

`node scripts/commander-evidence.ts < packet.json` reads one v1 JSON object. Example:

```json
{
  "version": 1,
  "evidence": [
    {
      "requirement": {
        "workerId": "worker-1", "id": "invoice", "eventId": "review-5",
        "dependencies": ["billing"], "check": "human", "claimedPassed": true
      },
      "observation": {
        "workerId": "worker-1", "requirementId": "invoice", "eventId": "review-5",
        "kind": "human", "reviewer": "Lee", "passed": true,
        "start": {"revision":"patch","configuration":"USD","inputs":{"billing":"digest@1"}},
        "end": {"revision":"patch","configuration":"USD","inputs":{"billing":"digest@1"}}
      },
      "current": {"revision":"patch","configuration":"USD","inputs":{"billing":"digest@2"}}
    }
  ],
  "rubrics": [{"version":"invoice-v1","required":[{"workerId":"worker-1","id":"invoice"}]}]
}
```

This example is **stale**, despite the affirmative human review. Bind immutable event IDs and
refresh the current snapshot after changes or reconnect. Each dependency fingerprint must include
the dirty workspace and a per-input edit generation. Missing boundaries do not earn a pass. A
different revision or shared configuration expires every attached pass conservatively. For a
runner observation set the requirement check to `{"scope":"selection","selector":"invoice.test.ts"}`
and replace the human fields with `"kind":"vitest"` and `"run"` containing scope, selector,
runnerExitCode, truncated, and the native JSON report. For blocked or running observations use
just the three identity fields and the kind. Omit the observation when no run exists.

The optional sections are arrays. Types are in
`sparky-desktop/source/apps/server/src/commander/verification/`:

- **rubrics**: add alternative versioned requirement sets. All scores and corresponding event IDs
  are returned together, without rerunning the worker or model. This is deterministic rescoring,
  not a second model opinion.
- **changes** (`CheckChange`): provide an agreed check's path, full before/after text, and a host
  fingerprint of the pair as changeId. Warnings reference lines and sides, not inferred intent.
  This heuristic covers single-line Vitest/Jest matchers, skip/only/todo and .snap files.
  Review other syntax manually. To acknowledge a legitimate change, include acceptance with the
  identical path and changeId, reviewer, and reason. Acknowledgment does not erase the warning.
- **comparisons** (`Comparison`): bind a baseline and patch sample to distinct snapshots and events
  with matching fixture, check, configuration and environment fingerprints. Supply expectedFailure
  to require a specific red-to-green reproduction. Earlier failure means occurrence, not shared cause.
- **studies**: each entry contains a `Study` plan and `Trial[]` trials. Use a fresh study ID per
  experiment and a frozen protocol. A retry counts toward cost and run limits, not independently
  scored attempts. The reader audits existing trials. It never launches them or authorizes spending.

## Compare two attempts

`node scripts/commander-evidence.ts --blind attempts.json` takes two permission-filtered
`Candidate` records in a JSON array. Both need an attemptId, model, task, snapshot, tools, fixture,
rubric, diff, and native check (`TestRun`). Mismatched inputs are refused. Compare the two randomly
ordered, label-masked diffs and results, then enter A, B, tie or neither to reveal their identities.
Masking known labels does not hide recognizable writing styles. No checkout is modified.

All inputs are local, limited to 4 MiB. No command from a file is executed. Output is JSON; status
0 is a completed vote or clean report, 1 means a mismatch or review required, and 2 means invalid
input. Use permission-filtered exports from a trusted source. This tool does not authenticate a
file's provenance, attest to a person's identity, or discover dependencies. It is not a merge gate.
