// @effect-diagnostics cryptoRandomUUID:off
import { useCallback, useEffect, useRef } from "react";
import {
  CommandId,
  DEFAULT_PROVIDER_INTERACTION_MODE,
  DEFAULT_RUNTIME_MODE,
  EnvironmentId,
  MessageId,
  ThreadId,
  UNSCOPED_CHAT_PROJECT_ID,
  type ClientOrchestrationCommand,
  type RuntimeMode,
  type ModelSelection,
} from "@sparky/contracts";
import type { LeaderConfig } from "@sparky/contracts/settings";
import { scopeThreadRef } from "@sparky/client-runtime/environment";
import { squashAtomCommandFailure } from "@sparky/client-runtime/state/runtime";

import {
  getClientSettings,
  useClientSettings,
  useUpdateClientSettings,
} from "../../hooks/useSettings";
import { useAtomCommand } from "../../state/use-atom-command";
import { useThread } from "../../state/entities";
import { threadRelayDispatch } from "../preview/threadCollaborationCommands";
import {
  isLeaderReorganizeDue,
  LEADER_REORGANIZE_PROMPT,
  LEADER_MEMORY_FILE,
  LEADER_THREAD_TITLE,
} from "./leaderModel";

/** How often each leader checks whether its memory is due for reorganizing. */
const REORGANIZE_CHECK_INTERVAL_MS = 10 * 60 * 1000;
/** Ignore a repeated model-lock sync for this long while the first one is in flight. */
const MODEL_LOCK_RETRY_MS = 15_000;

const LEADER_INTRO_PROMPT = [
  "You are this user's Sparky leader: a long-running coordinator that stays available across their projects.",
  `Keep durable notes about the user, their projects and their preferences in ${LEADER_MEMORY_FILE} in your workspace.`,
  "Ask before any destructive action.",
  "Reply with one short line confirming you are ready.",
].join(" ");

function newId(): string {
  return crypto.randomUUID();
}

function sameModel(a: ModelSelection | null | undefined, b: ModelSelection | null | undefined) {
  if (!a || !b) {
    return a === b;
  }
  return a.instanceId === b.instanceId && a.model === b.model;
}

function userTurnCommand(input: {
  readonly threadId: ThreadId;
  readonly text: string;
  readonly modelSelection: ModelSelection;
  readonly runtimeMode: RuntimeMode;
}): ClientOrchestrationCommand {
  return {
    type: "thread.turn.start",
    commandId: CommandId.make(newId()),
    threadId: input.threadId,
    message: {
      messageId: MessageId.make(newId()),
      role: "user",
      text: input.text,
      attachments: [],
    },
    modelSelection: input.modelSelection,
    runtimeMode: input.runtimeMode,
    interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
    createdAt: new Date().toISOString(),
  };
}

/** Throws the failure from a dispatch result so callers can surface it. */
function requireSuccess(result: { readonly _tag: string }): void {
  if (result._tag === "Failure") {
    const error = squashAtomCommandFailure(result as never);
    throw error instanceof Error ? error : new Error("The leader command failed.");
  }
}

/**
 * Actions on the configured leaders. Each one reads the current list from
 * settings before writing, so two actions in a row never overwrite each other.
 */
export function useLeaderActions() {
  const dispatch = useAtomCommand(threadRelayDispatch, { reportFailure: false });
  const updateClientSettings = useUpdateClientSettings();

  const updateLeader = useCallback(
    (id: string, patch: Partial<Omit<LeaderConfig, "id">>) => {
      const leaders = getClientSettings().leaders.map((leader) =>
        leader.id === id ? { ...leader, ...patch } : leader,
      );
      updateClientSettings({ leaders });
    },
    [updateClientSettings],
  );

  /** Creates a leader thread on the chosen model, then adds it to the list. */
  const createLeader = useCallback(
    async (input: {
      readonly environmentId: EnvironmentId;
      readonly name: string;
      readonly mascotId: string;
      readonly modelSelection: ModelSelection;
    }) => {
      const threadId = ThreadId.make(newId());
      const createdAt = new Date().toISOString();
      requireSuccess(
        await dispatch({
          environmentId: input.environmentId,
          input: {
            type: "thread.create",
            commandId: CommandId.make(newId()),
            threadId,
            projectId: UNSCOPED_CHAT_PROJECT_ID,
            title: input.name || LEADER_THREAD_TITLE,
            modelSelection: input.modelSelection,
            runtimeMode: DEFAULT_RUNTIME_MODE,
            interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
            branch: null,
            worktreePath: null,
            createdAt,
          },
        }),
      );
      requireSuccess(
        await dispatch({
          environmentId: input.environmentId,
          input: userTurnCommand({
            threadId,
            text: LEADER_INTRO_PROMPT,
            modelSelection: input.modelSelection,
            runtimeMode: DEFAULT_RUNTIME_MODE,
          }),
        }),
      );
      const leader: LeaderConfig = {
        id: newId(),
        name: input.name || LEADER_THREAD_TITLE,
        mascotId: input.mascotId,
        thread: { environmentId: input.environmentId, threadId },
        modelSelection: input.modelSelection,
        // Reorganizing starts 48 hours after creation, not immediately.
        lastReorganizedAt: createdAt,
      };
      updateClientSettings({ leaders: [...getClientSettings().leaders, leader] });
    },
    [dispatch, updateClientSettings],
  );

  /** Stops tracking a leader. Its thread stays in the chats list like any other thread. */
  const removeLeader = useCallback(
    (id: string) => {
      updateClientSettings({
        leaders: getClientSettings().leaders.filter((leader) => leader.id !== id),
      });
    },
    [updateClientSettings],
  );

  /** Sends a memory pass now, outside the 48-hour schedule. */
  const requestReorganize = useCallback(
    async (leader: LeaderConfig, fallback: { readonly runtimeMode: RuntimeMode }) => {
      if (!leader.modelSelection) {
        throw new Error("Choose a model for this leader first.");
      }
      requireSuccess(
        await dispatch({
          environmentId: EnvironmentId.make(leader.thread.environmentId),
          input: userTurnCommand({
            threadId: ThreadId.make(leader.thread.threadId),
            text: LEADER_REORGANIZE_PROMPT,
            modelSelection: leader.modelSelection,
            runtimeMode: fallback.runtimeMode,
          }),
        }),
      );
      updateLeader(leader.id, { lastReorganizedAt: new Date().toISOString() });
    },
    [dispatch, updateLeader],
  );

  return { createLeader, removeLeader, updateLeader, requestReorganize };
}

/** Mounts one runtime per configured leader. Renders nothing. */
export function LeaderRuntimes() {
  const enabled = useClientSettings((settings) => settings.leaderEnabled);
  const leaders = useClientSettings((settings) => settings.leaders);
  if (!enabled) {
    return null;
  }
  return (
    <>
      {leaders.map((leader) => (
        <LeaderRuntime key={leader.id} leader={leader} />
      ))}
    </>
  );
}

/**
 * Keeps one leader alive while the app runs: pins its thread to the locked
 * model and triggers its memory reorganize whenever one is due.
 */
function LeaderRuntime({ leader }: { readonly leader: LeaderConfig }) {
  const dispatch = useAtomCommand(threadRelayDispatch, { reportFailure: false });
  const { updateLeader } = useLeaderActions();
  const threadEnvironmentId = leader.thread.environmentId;
  const threadId = leader.thread.threadId;
  const lockedModel = leader.modelSelection;
  const lastReorganizedAt = leader.lastReorganizedAt;

  const threadRef = scopeThreadRef(
    EnvironmentId.make(threadEnvironmentId),
    ThreadId.make(threadId),
  );
  const thread = useThread(threadRef);
  const busy = thread?.latestTurn?.state === "running";
  const lastModelSyncAt = useRef(0);

  // Lock: if this leader's thread drifted from its locked model, set it back.
  useEffect(() => {
    if (!thread || !lockedModel) {
      return;
    }
    if (sameModel(thread.modelSelection, lockedModel)) {
      return;
    }
    if (Date.now() - lastModelSyncAt.current < MODEL_LOCK_RETRY_MS) {
      return;
    }
    lastModelSyncAt.current = Date.now();
    void dispatch({
      environmentId: EnvironmentId.make(threadEnvironmentId),
      input: {
        type: "thread.meta.update",
        commandId: CommandId.make(newId()),
        threadId: ThreadId.make(threadId),
        modelSelection: lockedModel,
      },
    });
  }, [dispatch, lockedModel, thread, threadEnvironmentId, threadId]);

  // Reorganize: a memory pass when due and idle. The timestamp is written when
  // the pass is sent, so a failed pass is retried only after the next interval.
  useEffect(() => {
    if (!thread) {
      return;
    }
    const check = () => {
      if (!isLeaderReorganizeDue(lastReorganizedAt, Date.now(), busy)) {
        return;
      }
      const sentAt = new Date().toISOString();
      void dispatch({
        environmentId: EnvironmentId.make(threadEnvironmentId),
        input: userTurnCommand({
          threadId: thread.id,
          text: LEADER_REORGANIZE_PROMPT,
          modelSelection: lockedModel ?? thread.modelSelection,
          runtimeMode: thread.runtimeMode,
        }),
      });
      updateLeader(leader.id, { lastReorganizedAt: sentAt });
    };
    check();
    const timer = window.setInterval(check, REORGANIZE_CHECK_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [
    busy,
    dispatch,
    lastReorganizedAt,
    leader.id,
    lockedModel,
    thread,
    threadEnvironmentId,
    updateLeader,
  ]);

  return null;
}
