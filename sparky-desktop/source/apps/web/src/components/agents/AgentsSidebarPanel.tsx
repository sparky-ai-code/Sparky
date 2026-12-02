import { useNavigate } from "@tanstack/react-router";
import { useCallback, useMemo } from "react";
import { scopeThreadRef } from "@sparky/client-runtime/environment";

import { useThreadShells } from "../../state/entities";
import { buildThreadRouteParams } from "../../threadRoutes";
import { getModelProviderPresentation } from "../chat/providerIconUtils";
import {
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "../ui/sidebar";

/**
 * Shows the subagents that are running right now. Subagents are kept out of the
 * thread list, so this panel is the only place they appear in the sidebar.
 */
export function AgentsSidebarPanel() {
  const threads = useThreadShells();
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebar();

  const runningSubagents = useMemo(
    () =>
      threads.filter(
        (thread) =>
          Boolean(thread.parentThreadId) &&
          thread.archivedAt === null &&
          thread.latestTurn?.state === "running",
      ),
    [threads],
  );

  const openSubagent = useCallback(
    (thread: (typeof threads)[number]) => {
      if (isMobile) setOpenMobile(false);
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(scopeThreadRef(thread.environmentId, thread.id)),
      });
    },
    [isMobile, navigate, setOpenMobile],
  );

  return (
    <SidebarGroup className="px-2 pt-1 pb-1" data-testid="agents-sidebar-panel">
      <div className="mb-1 flex items-center justify-between pl-2 pr-1.5">
        <span className="text-[10px] font-medium tracking-wider text-muted-foreground/60">
          Agents
        </span>
        <span className="text-[10px] text-muted-foreground/60">{runningSubagents.length}</span>
      </div>
      {runningSubagents.length === 0 ? (
        <p className="pl-2 text-xs text-muted-foreground/70">No subagents running</p>
      ) : (
        <SidebarMenu>
          {runningSubagents.map((thread) => {
            // A subagent shows the provider icon of the model it runs on.
            const ProviderIcon =
              getModelProviderPresentation({ slug: thread.modelSelection.model })?.Icon ?? null;
            return (
              <SidebarMenuItem key={`${thread.environmentId}:${thread.id}`}>
                <SidebarMenuButton
                  size="sm"
                  className="gap-2 px-2 py-1.5 text-muted-foreground/80 hover:bg-accent hover:text-foreground focus-visible:ring-0"
                  data-testid="agents-sidebar-item"
                  aria-label={`Open subagent ${thread.title}`}
                  onClick={() => openSubagent(thread)}
                >
                  {ProviderIcon ? (
                    <ProviderIcon className="size-3.5 shrink-0" aria-hidden="true" />
                  ) : null}
                  <span className="flex-1 truncate text-left text-xs">{thread.title}</span>
                  <span
                    aria-label="Running"
                    className="size-1.5 shrink-0 animate-pulse rounded-full bg-emerald-500"
                  />
                </SidebarMenuButton>
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      )}
    </SidebarGroup>
  );
}
