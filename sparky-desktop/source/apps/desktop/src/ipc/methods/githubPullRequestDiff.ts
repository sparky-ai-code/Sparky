// @effect-diagnostics globalFetch:off - GitHub diff retrieval is a small Electron main-process HTTP boundary.
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import * as IpcChannels from "../channels.ts";
import * as DesktopIpc from "../DesktopIpc.ts";
import { getGitHubOAuthToken, parseGitHubRepository } from "./githubCli.ts";

const GetPullRequestDiffInputSchema = Schema.Struct({
  repository: Schema.String,
  number: Schema.Number,
});

const PullRequestDiffResultSchema = Schema.Struct({
  diff: Schema.NullOr(Schema.String),
  headSha: Schema.NullOr(Schema.String),
  baseSha: Schema.optional(Schema.String),
  changedFiles: Schema.optional(Schema.Number),
  error: Schema.NullOr(Schema.String),
});

function commitId(ref: unknown): string | null {
  if (typeof ref !== "object" || !ref || !("sha" in ref) || typeof ref.sha !== "string") {
    return null;
  }
  return /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(ref.sha) ? ref.sha : null;
}

function readRange(value: unknown) {
  const pull = typeof value === "object" && value !== null ? value : {};
  const changed = "changed_files" in pull ? pull.changed_files : null;
  return {
    headSha: commitId("head" in pull ? pull.head : null),
    baseSha: commitId("base" in pull ? pull.base : null),
    changedFiles:
      typeof changed === "number" && Number.isSafeInteger(changed) && changed >= 0 ? changed : null,
  };
}

async function getPullRequestDiff(input: {
  repository: string;
  number: number;
}): Promise<typeof PullRequestDiffResultSchema.Type> {
  const token = await getGitHubOAuthToken();
  if (!token) {
    return { diff: null, headSha: null, error: "GitHub OAuth authentication is required." };
  }

  const repository = parseGitHubRepository(input.repository);
  if (!repository || !Number.isSafeInteger(input.number) || input.number < 1) {
    return { diff: null, headSha: null, error: "Invalid GitHub pull request." };
  }
  const { owner, repo } = repository;

  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${input.number}`;
  try {
    const pullRequestResponse = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "Sparky-Desktop",
      },
    });
    if (!pullRequestResponse.ok) {
      const detail = await pullRequestResponse.text().catch(() => "");
      return {
        diff: null,
        headSha: null,
        error: `Could not load pull request ${input.repository}#${input.number}. GitHub API ${pullRequestResponse.status}: ${detail || pullRequestResponse.statusText}`,
      };
    }
    const { headSha, baseSha, changedFiles } = readRange(await pullRequestResponse.json());
    if (!headSha) {
      return {
        diff: null,
        headSha: null,
        error: "GitHub did not provide the pull request head commit.",
      };
    }

    const diffResponse = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github.v3.diff",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "Sparky-Desktop",
      },
    });
    if (!diffResponse.ok) {
      const detail = await diffResponse.text().catch(() => "");
      return {
        diff: null,
        headSha: null,
        error: `Could not load code changes for ${input.repository}#${input.number}. GitHub API ${diffResponse.status}: ${detail || diffResponse.statusText}`,
      };
    }
    const diff = await diffResponse.text();
    const headCheckResponse = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "Sparky-Desktop",
      },
    });
    if (!headCheckResponse.ok) {
      const detail = await headCheckResponse.text().catch(() => "");
      return {
        diff: null,
        headSha: null,
        error: `Could not verify the pull request head for ${input.repository}#${input.number}. GitHub API ${headCheckResponse.status}: ${detail || headCheckResponse.statusText}`,
      };
    }
    // A retarget or rebase can change this patch without changing the head.
    const latest = readRange(await headCheckResponse.json());
    if (
      latest.headSha !== headSha ||
      latest.baseSha !== baseSha ||
      latest.changedFiles !== changedFiles
    ) {
      return {
        diff: null,
        headSha: null,
        error:
          "The pull request changed while its code changes were loading. Reload the pull request and try again.",
      };
    }
    // An incomplete provider response can still be read as raw text. It must
    // not be reused as a known comparison range or as proof of file coverage.
    return {
      diff,
      headSha,
      ...(baseSha !== null ? { baseSha } : {}),
      ...(changedFiles !== null ? { changedFiles } : {}),
      error: null,
    };
  } catch (error) {
    return {
      diff: null,
      headSha: null,
      error: `Could not load code changes for ${input.repository}#${input.number}. ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

export const getPullRequestDiffMethod = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.GITHUB_CLI_GET_PULL_REQUEST_DIFF_CHANNEL,
  payload: GetPullRequestDiffInputSchema,
  result: PullRequestDiffResultSchema,
  handler: (input) => Effect.tryPromise(() => getPullRequestDiff(input)),
});
