import { EnvironmentId, UNSCOPED_CHAT_PROJECT_ID } from "@sparky/contracts";
import { scopeProjectRef } from "@sparky/client-runtime/environment";
import { useCallback, useEffect, useMemo, useRef } from "react";

import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { usePrimaryEnvironmentId } from "../state/environments";
import { serverEnvironment } from "../state/server";
import { useAtomCommand as useWebAtomCommand } from "../state/use-atom-command";
import {
  BUILTIN_FEATURE_IDS,
  isFeatureEnabled,
  findMember,
  type Team,
  type TeamThread,
} from "./teamsModel";
import { useTeamsStore } from "./teamsStore";

/**
 * Starts a queued team thread on this machine: opens a real Sparky draft
 * thread with the prompt prefilled, then marks the assignment `started`.
 * The user still presses send, so nothing runs without them.
 */
export function useStartTeamThread() {
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const handleNewThread = useNewThreadHandler();
  const setThreadStatus = useTeamsStore((state) => state.setThreadStatus);
  const projectRef = useMemo(
    () =>
      scopeProjectRef(
        primaryEnvironmentId ?? EnvironmentId.make("local"),
        UNSCOPED_CHAT_PROJECT_ID,
      ),
    [primaryEnvironmentId],
  );
  return useCallback(
    async (team: Team, thread: TeamThread, username: string) => {
      const prompt = [
        // No "@": the composer treats @name as a file mention.
        `[Team: ${team.name}] Requested by ${thread.createdBy}`,
        "",
        thread.prompt,
      ].join("\n");
      await handleNewThread(projectRef, { envMode: "local", initialPrompt: prompt });
      setThreadStatus(team.id, thread.id, username, "started");
    },
    [handleNewThread, projectRef, setThreadStatus],
  );
}

const SYNCED_KEY = "sparky:teams:memory-synced:v1";

function readSynced(): Set<string> {
  try {
    const raw = window.localStorage.getItem(SYNCED_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

/**
 * Team projects (GitHub repos) become part of *this* member's Sparky memory,
 * so Sparky knows them in every thread. Idempotent per `team:repo` on this
 * machine, and only for teams where project memory is switched on.
 */
export function useSyncTeamProjectsToMemory(username: string | null): void {
  const environmentId = usePrimaryEnvironmentId();
  const teams = useTeamsStore((state) => state.teams);
  const addMemory = useWebAtomCommand(serverEnvironment.memoryAdd, { reportFailure: false });
  const inFlight = useRef(new Set<string>());

  useEffect(() => {
    if (!username || environmentId === null) return;
    const synced = readSynced();
    for (const team of teams) {
      if (!findMember(team, username)) continue;
      if (!isFeatureEnabled(team, BUILTIN_FEATURE_IDS.projectContext)) continue;
      for (const project of team.projects) {
        const key = `${team.id}:${project.repo.toLowerCase()}`;
        if (synced.has(key) || inFlight.current.has(key)) continue;
        inFlight.current.add(key);
        void addMemory({
          environmentId,
          input: {
            scope: "global",
            title: `Team project: ${project.repo}`,
            content: `Team "${team.name}" works on github.com/${project.repo} (added by @${project.addedBy}). Treat it as a known project when the user mentions the team or this repo.`,
            category: "team",
            importance: 3,
          },
        }).then((result) => {
          inFlight.current.delete(key);
          if (result._tag !== "Success") return;
          const next = readSynced();
          next.add(key);
          window.localStorage.setItem(SYNCED_KEY, JSON.stringify([...next]));
        });
      }
    }
  }, [addMemory, environmentId, teams, username]);
}
