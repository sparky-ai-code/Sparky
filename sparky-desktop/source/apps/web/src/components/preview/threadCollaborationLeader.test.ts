import { describe, expect, it, vi } from "vite-plus/test";
import type { ClientOrchestrationCommand } from "@sparky/contracts";

import { runThreadCollaboration, type ThreadCollaborationTransport } from "./threadCollaborationRelay";

const unused = () => {
  throw new Error("not used by leader actions");
};

const source = {
  environmentId: "source-env",
  threadId: "leader-thread",
  runtimeMode: "full-access",
  interactionMode: "default",
  modelSelection: { instanceId: "codex", model: "gpt-6" },
} as const;

function makeTransport(options: { readonly isLeader: boolean; readonly withLeader?: boolean }) {
  const dispatch = vi.fn(async (_environment: string, _command: ClientOrchestrationCommand) => ({
    sequence: 1,
  }));
  const updateSettings = vi.fn();
  const transport = {
    environmentIds: ["source-env"],
    shell: unused,
    thread: unused,
    serverConfig: unused,
    refs: unused,
    status: unused,
    createWorktree: unused,
    removeWorktree: unused,
    dispatch,
    ...(options.withLeader === false
      ? {}
      : {
          leader: {
            isLeaderThread: vi.fn(() => options.isLeader),
            updateSettings,
          },
        }),
  } as unknown as ThreadCollaborationTransport;
  return { transport, dispatch, updateSettings };
}

const leaderRequest = (payload: unknown) => ({
  operation: "leader",
  source,
  payload,
});

describe("leader relay actions", () => {
  it("refuses leader actions from any thread that is not the leader", async () => {
    const { transport, dispatch, updateSettings } = makeTransport({ isLeader: false });
    await expect(
      runThreadCollaboration(
        leaderRequest({ action: "set_setting", key: "wordWrap", enabled: false }),
        transport,
      ),
    ).rejects.toThrow("Only the Sparky leader thread");
    expect(updateSettings).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("refuses leader actions when the desktop has no leader channel", async () => {
    const { transport } = makeTransport({ isLeader: true, withLeader: false });
    await expect(
      runThreadCollaboration(
        leaderRequest({ action: "set_setting", key: "wordWrap", enabled: false }),
        transport,
      ),
    ).rejects.toThrow("not available");
  });

  it("turns an allowlisted setting on or off for the leader", async () => {
    const { transport, updateSettings } = makeTransport({ isLeader: true });
    const result = await runThreadCollaboration(
      leaderRequest({ action: "set_setting", key: "autoScrollThreads", enabled: false }),
      transport,
    );
    expect(updateSettings).toHaveBeenCalledWith({ autoScrollThreads: false });
    expect(result).toEqual({ key: "autoScrollThreads", enabled: false, status: "updated" });
  });

  it("rejects settings outside the allowlist without touching anything", async () => {
    const { transport, updateSettings } = makeTransport({ isLeader: true });
    await expect(
      runThreadCollaboration(
        leaderRequest({ action: "set_setting", key: "persistentBrowserProfileEnabled", enabled: true }),
        transport,
      ),
    ).rejects.toThrow();
    expect(updateSettings).not.toHaveBeenCalled();
  });

  it("creates a project in a folder name taken from the path", async () => {
    const { transport, dispatch } = makeTransport({ isLeader: true });
    const result = (await runThreadCollaboration(
      leaderRequest({ action: "create_project", title: "Site", workspaceRoot: "/work/site-one" }),
      transport,
    )) as { projectId: string; status: string };
    expect(result.status).toBe("created");
    const command = dispatch.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(command.type).toBe("project.create");
    expect(command.title).toBe("Site");
    expect(command.workspaceRoot).toBe("/work/site-one");
    expect(command.createWorkspaceRootIfMissing).toBe(true);
  });

  it("registers an existing folder without creating it", async () => {
    const { transport, dispatch } = makeTransport({ isLeader: true });
    await runThreadCollaboration(
      leaderRequest({ action: "add_project", workspaceRoot: "/work/existing" }),
      transport,
    );
    const command = dispatch.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(command.type).toBe("project.create");
    expect(command.title).toBe("existing");
    expect(command.createWorkspaceRootIfMissing).toBe(false);
  });
});
