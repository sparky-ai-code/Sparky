import type { ScopedThreadRef } from "@sparky/contracts";
import { useMemo } from "react";

import { useRightPanelStore } from "../../rightPanelStore";
import { useThreadShells } from "../../state/entities";
import { getModelProviderPresentation } from "../chat/providerIconUtils";

export interface AgentTabInfo {
  readonly environmentId: string;
  readonly threadId: string;
  readonly title: string;
  readonly modelSlug: string;
  readonly status: "running" | "done" | "idle";
}

/** The live, non-archived subagents spawned by one thread, in creation order. */
export function useSubagentsOf(parent: ScopedThreadRef | null): AgentTabInfo[] {
  const threads = useThreadShells();
  const parentThreadId = parent?.threadId ?? null;
  const parentEnvironmentId = parent?.environmentId ?? null;
  return useMemo(() => {
    if (parentThreadId === null || parentEnvironmentId === null) return [];
    return threads
      .filter(
        (thread) =>
          thread.parentThreadId === parentThreadId &&
          thread.environmentId === parentEnvironmentId &&
          thread.archivedAt === null,
      )
      .map((thread) => ({
        environmentId: thread.environmentId,
        threadId: thread.id,
        title: thread.title,
        modelSlug: thread.modelSelection.model,
        status:
          thread.latestTurn?.state === "running"
            ? ("running" as const)
            : thread.latestTurn?.state === "completed"
              ? ("done" as const)
              : ("idle" as const),
      }));
  }, [parentEnvironmentId, parentThreadId, threads]);
}

const STATUS_LABEL: Record<AgentTabInfo["status"], string> = {
  running: "Running",
  done: "Done",
  idle: "Idle",
};

/** Agents menu: opens a subagent as a tab in this thread's right panel. */
export function AgentsPanel(props: { readonly threadRef: ScopedThreadRef }) {
  const agents = useSubagentsOf(props.threadRef);

  return (
    <div
      className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3"
      data-testid="agents-panel"
    >
      <div className="px-1 text-xs font-medium text-muted-foreground">Agents</div>
      {agents.length === 0 ? (
        <p className="px-1 text-xs text-muted-foreground/70">
          No subagents yet. Ask the agent to use sub-agents.
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {agents.map((agent) => {
            const ProviderIcon =
              getModelProviderPresentation({ slug: agent.modelSlug })?.Icon ?? null;
            return (
              <li key={agent.threadId}>
                <button
                  type="button"
                  data-testid="agents-panel-item"
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-foreground hover:bg-accent"
                  onClick={() =>
                    useRightPanelStore.getState().openAgent(props.threadRef, {
                      environmentId: agent.environmentId,
                      threadId: agent.threadId,
                    })
                  }
                >
                  {ProviderIcon ? (
                    <ProviderIcon className="size-3.5 shrink-0" aria-hidden="true" />
                  ) : null}
                  <span className="flex-1 truncate">{agent.title}</span>
                  <span className="shrink-0 text-[10px] text-muted-foreground/70">
                    {STATUS_LABEL[agent.status]}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
