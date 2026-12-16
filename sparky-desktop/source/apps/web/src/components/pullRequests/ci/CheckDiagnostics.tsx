import type { GitHubCiDiagnostics } from "@sparky/contracts";
import { ciIssue } from "./checkSummary.ts";

const reason = {
  missing:
    "Not reported here. Ask the maintainer to check for a removed workflow or a branch/path filter.",
  "other-app": "Only another app reported this name. Verify the expected provider.",
  unknown: "Not enough evidence to match this requirement.",
  failed: "Reported a failure or cancellation. Inspect the job.",
  action: "Action required. Check whether a maintainer must approve this run.",
  waiting: "Waiting. Check approvals or dependencies.",
  queued: "Queued. Check runner availability and concurrency limits.",
  pending: "In progress or pending.",
  reported: "Reported on the head commit. Eligibility not verified.",
};

export function CheckDiagnostics({
  diagnostics,
  repository,
  openExternal,
}: {
  diagnostics: GitHubCiDiagnostics;
  repository: string;
  openExternal: (url: string) => void;
}) {
  return (
    <section className="space-y-1 border-y border-border py-2">
      <strong>Head comparison against {diagnostics.branch}</strong>
      <p>Branch rules: {ciIssue(diagnostics.rulesIssue)}</p>
      <p>Classic protection: {ciIssue(diagnostics.classicIssue)}</p>
      <p>
        {diagnostics.logJobId === null
          ? "Logs not tested: no completed Actions job identified."
          : `Log access for job #${diagnostics.logJobId}: ${ciIssue(diagnostics.logIssue)}. No logs downloaded.`}
      </p>
      <ul className="max-h-48 space-y-1 overflow-y-auto">
        {diagnostics.contexts.map((c) => (
          <li key={`${c.appId}:${c.name}`} className="break-words">
            <bdi>{c.name}</bdi>
            {c.appId ? ` (app ${c.appId})` : ""}: {reason[c.state]}
          </li>
        ))}
      </ul>
      <p>GitHub may evaluate a test merge or a newer workflow suite instead.</p>
      <button
        className="underline underline-offset-2"
        type="button"
        onClick={() => openExternal(`https://github.com/${repository}/rules`)}
      >
        View repository rules
      </button>
    </section>
  );
}
