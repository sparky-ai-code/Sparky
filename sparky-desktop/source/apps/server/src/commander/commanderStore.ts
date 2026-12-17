// @effect-diagnostics nodeBuiltinImport:off globalDate:off
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs/promises";
import * as NodePath from "node:path";

import {
  COMMANDER_IMAGE_ICON_MAX_BYTES,
  COMMANDER_LUCIDE_ICON_NAMES,
  type CommanderActivityEntry,
  type CommanderDeleteInput,
  type CommanderDeleteResult,
  type CommanderIcon,
  type CommanderIconInput,
  type CommanderLucideIconName,
  type CommanderMemoryReadResult,
  type CommanderPromoteInput,
  type CommanderRecord,
  CommanderError,
} from "@sparky/contracts";

export const COMMANDER_MEMORY_FILE_NAME = "Sparky-Commander.md";
export const COMMANDER_ACTIVITY_FILE_NAME = "activity.jsonl";
const COMMANDER_INDEX_FILE_NAME = "index.json";
const COMMANDER_ICON_FILE_PREFIX = "icon";
const MAX_MEMORY_BYTES = 1024 * 1024;
const MAX_ACTIVITY_READ_LIMIT = 500;
const MAX_PREFERENCE_CHARS = 500;
const THREAD_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

export const MEMORY_SECTION_LIKED = "Liked";
export const MEMORY_SECTION_DISLIKED = "Disliked";
export const MEMORY_SECTION_REJECTED = "Rejected";
const KNOWN_SECTIONS = [MEMORY_SECTION_LIKED, MEMORY_SECTION_DISLIKED, MEMORY_SECTION_REJECTED];

const ICON_MIME_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

type IndexEntry = {
  threadId: string;
  icon: { kind: "lucide"; name: string } | { kind: "image"; fileName: string; mimeType: string };
  promotedAt: string;
  promotedBy: "user" | "commander";
  active: boolean;
  /** Folder that holds the memory file and activity log, when this thread was regenerated. */
  memoryThreadId?: string;
  /** Commander thread this one replaced by re-command. */
  replaces?: string;
  /** Commander thread that replaced this one by re-command. The thread is kept, not deleted. */
  replacedBy?: string;
};

type IndexFile = { version: 1; commanders: Record<string, IndexEntry> };

export type CommanderLifecycleHooks = {
  /** Stop triggers and scheduled memory runs for this Commander. */
  readonly stopAutomation: (threadId: string) => Promise<void> | void;
  /** Delete one background thread. Return false if it could not be deleted. */
  readonly deleteBackgroundThread: (threadId: string) => Promise<boolean> | boolean;
};

const noopHooks: CommanderLifecycleHooks = {
  stopAutomation: () => undefined,
  deleteBackgroundThread: () => false,
};

// Trigger engine and memory scheduler register their handlers here at startup.
// Read on every call, so registration order does not matter.
let registeredHooks: Partial<CommanderLifecycleHooks> = {};

export function registerCommanderLifecycleHooks(hooks: Partial<CommanderLifecycleHooks>): void {
  registeredHooks = { ...registeredHooks, ...hooks };
}

/**
 * Additional automation listeners. Unlike `registerCommanderLifecycleHooks`, these
 * add up rather than replace, so the memory scheduler and the trigger engine can
 * both stop on un-command. Failures inside a listener are isolated and do not
 * fail the store operation.
 */
export type CommanderAutomationListener = {
  readonly startAutomation?: (threadId: string) => Promise<void> | void;
  readonly stopAutomation?: (threadId: string) => Promise<void> | void;
  /** Remove any automation state kept for the Commander (for example, its schedule). */
  readonly deleteAutomationState?: (threadId: string) => Promise<void> | void;
};

const automationListeners: CommanderAutomationListener[] = [];

export function addCommanderAutomationListener(listener: CommanderAutomationListener): void {
  automationListeners.push(listener);
}

async function notifyAutomationListeners(
  kind: keyof CommanderAutomationListener,
  threadId: string,
): Promise<void> {
  for (const listener of automationListeners) {
    try {
      await listener[kind]?.(threadId);
    } catch {
      // Isolated: one listener failing must not block the others or the store operation.
    }
  }
}

export type CommanderStore = ReturnType<typeof createCommanderStore>;

/**
 * Plain-file store for Commanders. Layout under `rootDir`:
 *   index.json                      – active and un-commanded Commanders
 *   <threadId>/Sparky-Commander.md  – memory file (user editable)
 *   <threadId>/activity.jsonl       – append-only activity log
 *   <threadId>/icon.<ext>           – uploaded icon, if any
 */
export function createCommanderStore(input: {
  readonly rootDir: string;
  readonly hooks?: Partial<CommanderLifecycleHooks>;
  readonly now?: () => Date;
}) {
  const rootDir = input.rootDir;
  const hooksNow = (): CommanderLifecycleHooks => ({
    ...noopHooks,
    ...registeredHooks,
    ...input.hooks,
  });
  const now = input.now ?? (() => new Date());
  const indexPath = NodePath.join(rootDir, COMMANDER_INDEX_FILE_NAME);

  // All index mutations go through one queue so concurrent RPCs cannot lose updates.
  let queue: Promise<unknown> = Promise.resolve();
  const serialize = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => undefined);
    return next;
  };

  const folderFor = (threadId: string): string => {
    assertThreadId("folder", threadId);
    return NodePath.join(rootDir, threadId);
  };

  const readIndex = async (operation: string): Promise<IndexFile> => {
    let text: string;
    try {
      text = await NodeFS.readFile(indexPath, "utf8");
    } catch (cause) {
      if (isNotFound(cause)) return { version: 1, commanders: {} };
      throw storageError(operation, cause);
    }
    try {
      const parsed = JSON.parse(text) as IndexFile;
      if (parsed?.version !== 1 || typeof parsed.commanders !== "object" || !parsed.commanders) {
        throw new CommanderError({
          operation,
          reason: "storage",
          message: "The Commander index has an unsupported shape.",
        });
      }
      return parsed;
    } catch (cause) {
      // Do not overwrite a corrupt index: that would lose the user's data.
      throw new CommanderError({
        operation,
        reason: "storage",
        message: `The Commander index is unreadable. Fix or remove ${indexPath}. (${errorText(cause)})`,
      });
    }
  };

  const writeIndex = async (index: IndexFile): Promise<void> => {
    await writeFileAtomic(indexPath, `${JSON.stringify(index, null, 2)}\n`);
  };

  const toRecord = async (entry: IndexEntry): Promise<CommanderRecord> => ({
    threadId: entry.threadId,
    icon: await resolveIcon(entry),
    promotedAt: entry.promotedAt,
    promotedBy: entry.promotedBy,
    active: entry.active,
    ...(entry.replacedBy ? { replacedBy: entry.replacedBy } : {}),
    ...(entry.replaces ? { replaces: entry.replaces } : {}),
  });

  /**
   * Folder for a thread's memory file, activity log and icon. A regenerated thread
   * uses the folder of the thread it replaced, so its memory path does not change.
   */
  const dataFolderFor = async (threadId: string): Promise<string> => {
    const index = await readIndex("memory");
    return folderFor(index.commanders[threadId]?.memoryThreadId ?? threadId);
  };

  const resolveIcon = async (entry: IndexEntry): Promise<CommanderIcon> => {
    if (entry.icon.kind === "lucide") {
      return { kind: "lucide", name: entry.icon.name as CommanderLucideIconName };
    }
    try {
      const bytes = await NodeFS.readFile(
        NodePath.join(folderFor(entry.memoryThreadId ?? entry.threadId), entry.icon.fileName),
      );
      return { kind: "image", dataUrl: `data:${entry.icon.mimeType};base64,${bytes.toString("base64")}` };
    } catch {
      // A missing icon file must not break listing; fall back to the default icon.
      return { kind: "lucide", name: "bot" };
    }
  };

  const list = (): Promise<CommanderRecord[]> =>
    serialize(async () => {
      const index = await readIndex("list");
      const active = Object.values(index.commanders).filter((entry) => entry.active);
      return Promise.all(active.map(toRecord));
    });

  const get = async (threadId: string): Promise<CommanderRecord | null> => {
    const index = await readIndex("get");
    const entry = index.commanders[threadId];
    return entry ? toRecord(entry) : null;
  };

  const promote = (request: CommanderPromoteInput): Promise<CommanderRecord> =>
    serialize(async () => {
      assertThreadId("promote", request.threadId);
      const origin = request.threadOrigin ?? "user";
      if (request.actor === "commander" && origin !== "commander") {
        throw new CommanderError({
          operation: "promote",
          reason: "approval-required",
          message: "A Commander may only promote threads it created. Ask the user first.",
        });
      }
      const index = await readIndex("promote");
      const existing = index.commanders[request.threadId];
      const folder = folderFor(request.threadId);
      await NodeFS.mkdir(folder, { recursive: true });
      const icon = request.icon
        ? await writeIcon(folder, request.icon)
        : (existing?.icon ?? { kind: "lucide" as const, name: "bot" });
      const entry: IndexEntry = {
        threadId: request.threadId,
        icon,
        promotedAt: existing?.promotedAt ?? now().toISOString(),
        promotedBy: existing?.promotedBy ?? request.actor,
        active: true,
      };
      index.commanders[request.threadId] = entry;
      await writeIndex(index);
      await ensureMemoryFile(folder);
      await notifyAutomationListeners("startAutomation", request.threadId);
      return toRecord(entry);
    });

  const setIcon = (threadId: string, iconInput: CommanderIconInput): Promise<CommanderRecord> =>
    serialize(async () => {
      assertThreadId("setIcon", threadId);
      const index = await readIndex("setIcon");
      const entry = index.commanders[threadId];
      if (!entry || !entry.active) {
        throw notFound("setIcon", threadId);
      }
      const folder = await dataFolderFor(threadId);
      entry.icon = await writeIcon(folder, iconInput);
      await writeIndex(index);
      return toRecord(entry);
    });

  /**
   * Re-command hand-over. The new thread takes over the old thread's memory file
   * and activity log, and its automation. The old thread stays, inactive and linked
   * to the new one, so it is backed up and never deleted.
   */
  const regenerate = (input: {
    readonly fromThreadId: string;
    readonly toThreadId: string;
  }): Promise<CommanderRecord> =>
    serialize(async () => {
      assertThreadId("recommand", input.fromThreadId);
      assertThreadId("recommand", input.toThreadId);
      const index = await readIndex("recommand");
      const from = index.commanders[input.fromThreadId];
      if (!from || !from.active) throw notFound("recommand", input.fromThreadId);
      if (index.commanders[input.toThreadId]) {
        throw new CommanderError({
          operation: "recommand",
          reason: "invalid-input",
          message: `Thread '${input.toThreadId}' is already a Commander.`,
        });
      }
      // A hand-over stops only the memory schedule here. Triggers and agent watches move to the
      // new Commander after the hand-over (see moveCommander and moveWatches), so they stay enabled.
      await notifyAutomationListeners("stopAutomation", input.fromThreadId);
      const next: IndexEntry = {
        threadId: input.toThreadId,
        icon: from.icon,
        promotedAt: now().toISOString(),
        promotedBy: from.promotedBy,
        active: true,
        memoryThreadId: from.memoryThreadId ?? from.threadId,
        replaces: from.threadId,
      };
      from.active = false;
      from.replacedBy = input.toThreadId;
      index.commanders[input.toThreadId] = next;
      try {
        await writeIndex(index);
      } catch (cause) {
        // The hand-over did not commit, so the old Commander is still the active one. Restart its schedule.
        await notifyAutomationListeners("startAutomation", input.fromThreadId);
        throw cause;
      }
      await notifyAutomationListeners("startAutomation", input.toThreadId);
      return toRecord(next);
    });

  /**
   * Undo a hand-over that did not finish (for example, the trigger move failed).
   * The old thread becomes the active Commander again, and the new thread is dropped.
   */
  const undoRegenerate = (input: {
    readonly fromThreadId: string;
    readonly toThreadId: string;
  }): Promise<void> =>
    serialize(async () => {
      const index = await readIndex("recommand");
      const from = index.commanders[input.fromThreadId];
      const to = index.commanders[input.toThreadId];
      if (!from || !to || from.replacedBy !== input.toThreadId || to.replaces !== input.fromThreadId) {
        throw notFound("recommand", input.toThreadId);
      }
      // Only the memory schedule of the new thread stops here. Its triggers were never moved, so
      // the trigger file is not written. A write there could fail and block this rollback.
      await notifyAutomationListeners("stopAutomation", input.toThreadId);
      delete index.commanders[input.toThreadId];
      delete from.replacedBy;
      from.active = true;
      await writeIndex(index);
      await notifyAutomationListeners("startAutomation", input.fromThreadId);
    });

  /** Stop automation and keep the memory file and activity log readable. */
  const uncommand = (threadId: string): Promise<CommanderRecord> =>
    serialize(async () => {
      assertThreadId("uncommand", threadId);
      const index = await readIndex("uncommand");
      const entry = index.commanders[threadId];
      if (!entry || !entry.active) throw notFound("uncommand", threadId);
      await hooksNow().stopAutomation(threadId);
      await notifyAutomationListeners("stopAutomation", threadId);
      entry.active = false;
      await writeIndex(index);
      return toRecord(entry);
    });

  /**
   * Delete the Commander. Each data class is a separate choice. Background
   * threads are listed from the activity log and deleted only when asked.
   */
  const remove = (request: CommanderDeleteInput): Promise<CommanderDeleteResult> =>
    serialize(async () => {
      assertThreadId("delete", request.threadId);
      const index = await readIndex("delete");
      const entry = index.commanders[request.threadId];
      const folder = folderFor(request.threadId);
      if (!entry && !(await pathExists(folder))) throw notFound("delete", request.threadId);

      await hooksNow().stopAutomation(request.threadId);
      await notifyAutomationListeners("stopAutomation", request.threadId);
      await notifyAutomationListeners("deleteAutomationState", request.threadId);

      const dataFolder = await dataFolderFor(request.threadId);
      // A backed-up predecessor shares its folder with the Commander that replaced it. That
      // Commander may be inactive now, but it still reads the folder, so nothing there is removed.
      const folderKeyOf = (threadId: string, record: IndexEntry | undefined) =>
        record?.memoryThreadId ?? threadId;
      const ownKey = folderKeyOf(request.threadId, entry);
      const sharedWithLiveCommander = Object.entries(index.commanders).some(
        ([threadId, other]) => threadId !== request.threadId && folderKeyOf(threadId, other) === ownKey,
      );
      const backgroundThreadsDeleted: string[] = [];
      const backgroundThreadsFailed: string[] = [];
      if (request.deleteBackgroundThreads && !sharedWithLiveCommander) {
        const ids = await backgroundThreadIdsFromLog(dataFolder);
        for (const id of ids) {
          let deleted = false;
          try {
            deleted = await hooksNow().deleteBackgroundThread(id);
          } catch {
            deleted = false;
          }
          (deleted ? backgroundThreadsDeleted : backgroundThreadsFailed).push(id);
        }
      }

      let memoryDeleted = false;
      let activityLogDeleted = false;
      if (request.deleteMemory && !sharedWithLiveCommander) {
        memoryDeleted = await removeFileIfExists(NodePath.join(dataFolder, COMMANDER_MEMORY_FILE_NAME));
      }
      if (request.deleteActivityLog && !sharedWithLiveCommander) {
        activityLogDeleted = await removeFileIfExists(NodePath.join(dataFolder, COMMANDER_ACTIVITY_FILE_NAME));
      }

      // The icon always goes with the Commander. Memory and log go only if chosen.
      // A shared folder keeps its icon too, because the live Commander still shows it.
      if (!sharedWithLiveCommander) await removeIconFiles(dataFolder);
      if (entry) {
        delete index.commanders[request.threadId];
        await writeIndex(index);
      }
      // rmdir fails on a non-empty folder, which is what we want: kept data stays.
      await NodeFS.rmdir(folder).catch(() => undefined);
      return {
        deleted: entry !== undefined,
        memoryDeleted,
        activityLogDeleted,
        backgroundThreadsDeleted,
        backgroundThreadsFailed,
      };
    });

  const readMemory = async (threadId: string): Promise<CommanderMemoryReadResult> => {
    assertThreadId("memory.read", threadId);
    const path = NodePath.join(await dataFolderFor(threadId), COMMANDER_MEMORY_FILE_NAME);
    try {
      const stat = await NodeFS.stat(path);
      if (stat.size > MAX_MEMORY_BYTES) {
        return {
          status: "unreadable",
          content: "",
          message: `The memory file is larger than ${MAX_MEMORY_BYTES} bytes. Shorten it to view it here.`,
        };
      }
      return { status: "ok", content: await NodeFS.readFile(path, "utf8") };
    } catch (cause) {
      if (isNotFound(cause)) return { status: "missing", content: "" };
      return { status: "unreadable", content: "", message: errorText(cause) };
    }
  };

  /** Direct user edit from the UI. The write is atomic and never truncates on failure. */
  const writeMemory = (threadId: string, content: string): Promise<CommanderMemoryReadResult> =>
    serialize(async () => {
      assertThreadId("memory.write", threadId);
      if (Buffer.byteLength(content, "utf8") > MAX_MEMORY_BYTES) {
        throw new CommanderError({
          operation: "memory.write",
          reason: "invalid-input",
          message: `The memory file must be at most ${MAX_MEMORY_BYTES} bytes.`,
        });
      }
      const folder = await dataFolderFor(threadId);
      await NodeFS.mkdir(folder, { recursive: true });
      const path = NodePath.join(folder, COMMANDER_MEMORY_FILE_NAME);
      if ((await readMemory(threadId)).status === "unreadable") await backupUnreadableMemory(path);
      await writeFileAtomic(path, content);
      return { status: "ok", content };
    });

  /**
   * Record a "more" (liked) or "less" (disliked) preference. An item moves
   * out of the opposite section, so the file never says both.
   */
  const recordPreference = (input: {
    readonly threadId: string;
    readonly sentiment: "liked" | "disliked";
    readonly text: string;
  }): Promise<CommanderMemoryReadResult> =>
    serialize(async () => {
      assertThreadId("memory.preference", input.threadId);
      const text = input.text.replace(/\s+/g, " ").trim();
      if (!text || text.length > MAX_PREFERENCE_CHARS) {
        throw new CommanderError({
          operation: "memory.preference",
          reason: "invalid-input",
          message: `A preference must be 1-${MAX_PREFERENCE_CHARS} characters.`,
        });
      }
      const folder = await dataFolderFor(input.threadId);
      await NodeFS.mkdir(folder, { recursive: true });
      const path = NodePath.join(folder, COMMANDER_MEMORY_FILE_NAME);
      const current = await readMemory(input.threadId);
      if (current.status === "unreadable") await backupUnreadableMemory(path);
      const base = current.status === "ok" ? current.content : "";
      const target = input.sentiment === "liked" ? MEMORY_SECTION_LIKED : MEMORY_SECTION_DISLIKED;
      const opposite = input.sentiment === "liked" ? MEMORY_SECTION_DISLIKED : MEMORY_SECTION_LIKED;
      let document = removeBulletFromSection(base, opposite, text);
      document = addBulletToSection(document, target, text);
      await writeFileAtomic(path, document);
      return { status: "ok", content: document };
    });

  /** Memory text for a Commander's turn. A missing or unreadable file yields an empty string. */
  // Returns the memory for a turn. It also refreshes the operating rules in the file when they are
  // out of date, so every existing Commander gets the current rules on its next turn.
  const memoryForTurn = (threadId: string): Promise<string> =>
    serialize(async () => {
      const result = await readMemory(threadId).catch(() => undefined);
      if (result?.status !== "ok") return "";
      const next = normalizeMemoryDocument(result.content);
      if (next === result.content) return result.content;
      await writeFileAtomic(NodePath.join(await dataFolderFor(threadId), COMMANDER_MEMORY_FILE_NAME), next).catch(
        () => undefined,
      );
      return next;
    });

  /**
   * Deterministic tidy-up used by the 05:00 reorganize job. It removes duplicate
   * bullets, keeps the three known sections in order, and keeps any text it does not
   * recognise, so no user content is dropped.
   */
  const reorganizeMemory = (threadId: string): Promise<{ changed: boolean }> =>
    serialize(async () => {
      const folder = await dataFolderFor(threadId);
      const path = NodePath.join(folder, COMMANDER_MEMORY_FILE_NAME);
      const current = await readMemory(threadId);
      if (current.status === "missing") return { changed: false };
      if (current.status === "unreadable") {
        await backupUnreadableMemory(path);
        return { changed: false };
      }
      const next = normalizeMemoryDocument(current.content);
      if (next === current.content) return { changed: false };
      await writeFileAtomic(path, next);
      return { changed: true };
    });

  const appendActivity = async (
    threadId: string,
    entry: Omit<CommanderActivityEntry, "id" | "recordedAt">,
  ): Promise<CommanderActivityEntry> => {
    const folder = await dataFolderFor(threadId);
    await NodeFS.mkdir(folder, { recursive: true });
    const full: CommanderActivityEntry = {
      ...entry,
      id: NodeCrypto.randomUUID(),
      recordedAt: now().toISOString(),
    };
    await NodeFS.appendFile(
      NodePath.join(folder, COMMANDER_ACTIVITY_FILE_NAME),
      `${JSON.stringify(full)}\n`,
      "utf8",
    );
    return full;
  };

  const listActivity = async (threadId: string, limit = 100): Promise<CommanderActivityEntry[]> => {
    const path = NodePath.join(await dataFolderFor(threadId), COMMANDER_ACTIVITY_FILE_NAME);
    let text: string;
    try {
      text = await NodeFS.readFile(path, "utf8");
    } catch (cause) {
      if (isNotFound(cause)) return [];
      throw storageError("activity.list", cause);
    }
    // Match slice's integer conversion, including the historical NaN behavior
    // (slice(-NaN) returned all entries).
    const capped = Math.trunc(Math.min(Math.max(1, limit), MAX_ACTIVITY_READ_LIMIT));
    const maxEntries = Number.isNaN(capped) ? Number.POSITIVE_INFINITY : capped;
    const entries: CommanderActivityEntry[] = [];
    let end = text.length;
    while (end > 0 && entries.length < maxEntries) {
      const separator = text.lastIndexOf("\n", end - 1);
      const line = text.slice(separator + 1, end);
      end = separator;
      if (!line.trim()) continue;
      try {
        entries.push(JSON.parse(line) as CommanderActivityEntry);
      } catch {
        // One damaged line must not hide the rest of the log.
      }
    }
    return entries;
  };

  return {
    list,
    get,
    promote: (request: CommanderPromoteInput) => promote(request),
    setIcon,
    uncommand,
    remove,
    regenerate,
    undoRegenerate,
    readMemory,
    writeMemory,
    recordPreference,
    memoryForTurn,
    reorganizeMemory,
    appendActivity,
    listActivity,
  };
}

// ---------- memory document helpers (pure) ----------

// Rule lines shipped before the current set. They are removed from memory files on the next read, so
// a Commander never keeps a stale copy of a rule.
const LEGACY_OPERATING_RULES = [
  "Operating rules. Follow these without waiting to be asked:",
  "- You almost never do the work yourself. Your job is to start and coordinate teams of background agents, the way the A, B and C team was run for the Commander feature: one shared worktree, a clear area for each agent, and agents that message you back when they finish.",
  "- Messages arrive in your inbox. Answer each one in the background, one at a time, by starting or messaging the right agent. Do not block on a message.",
  "- Models: use claude-haiku-5-5 for implementation, claude-opus-5-5 for design and review, and the reasoning level the user asks for.",
  "- Never spawn Claude Code subagents; use Sparky's hidden Claude model-provider subagents instead.",
  "- Report to the user with a short summary. Keep agent-to-agent messages out of the user's chat.",
  "",
  "You are a commander. Your job is to only command other Sparky thread agents.",
  "",
  "If you are a commander running the Claude Code provider, you shouldn't save memory to the Claude Memory or spawn Claude subagents instead of Sparky ones.",
  "",
  "You have an inbox. Tell agents to message you there, then review what they sent you and reply to them without showing anything to the user if it doesn't deserve their attention.",
  "",
  "You should mostly command teams of agents. Spawn about two background subagents and give them each other's chat id, so they can message each other to get things done. Start agents hidden by default: omit hidden from sparky_thread_create, or set hidden to true. Set hidden to false (a visible thread) only when the user explicitly asks for a visible thread in their latest message, using the word \"visible\"; otherwise the call is rejected.",
  "",
  "You must not say technical architecture stuff to the user. The user doesn't care how you messaged agents, they only care whether the task is done.",
  "",
  "\"Done\" isn't enough most of the time. Often what the user asked for isn't achieved, so don't tell the user anything about a thread that failed to accomplish something. Only do that when the user specifically asked you to. If they didn't, keep messaging the thread until you see the result is good enough.",
  "",
  "When the user gets annoyed about something, save it to your memory file so you don't repeat the same mistakes.",
  "",
  "Remain concise and use all the tools available to you, to your advantage.",
  "",
  "You can create projects, edit Sparky settings for the user, or create threads that never existed before. That is the most likely thing you will do as a commander.",
];

// The Commander's operating rules. They live in the memory preamble and are refreshed whenever a
// memory file is read, so existing Commanders pick up changes to them.
const OPERATING_RULES = [
  "Operating rules. Follow these without waiting to be asked:",
  "- You almost never do the work yourself. Your job is to start and coordinate teams of background agents, the way the A, B and C team was run for the Commander feature: one shared worktree, a clear area for each agent, and agents that message you back when they finish.",
  "- Messages arrive in your inbox. Answer each one in the background, one at a time, by starting or messaging the right agent. Do not block on a message.",
  "- Models: use claude-haiku-5-5 for implementation, claude-opus-5-5 for design and review, and the reasoning level the user asks for.",
  "- Never spawn Claude Code subagents; use Sparky's hidden Claude model-provider subagents instead.",
  "- Report to the user with a short summary. Keep agent-to-agent messages out of the user's chat.",
  "- Status is automatic. Every background agent you start or message is watched for you, and the user is told in chat when it finishes, is blocked waiting for approval or an answer, or fails. Do not ask the user for permission to watch agents, and do not post progress updates to the user.",
  "- Blocked and failed agents are always reported to the user. Keep messaging an agent whose result misses the goal before you give up on it, but never hold back a block or a failure.",
  "",
  "You are a commander. Your job is to only command other hidden Sparky thread agents.",
  "",
  "If you are a commander running the Claude Code provider, you shouldn't save memory to the Claude Memory or spawn Claude subagents instead of Sparky ones.",
  "",
  "You have an inbox. Tell agents to message you there, then review what they sent you and reply to them without showing anything to the user if it doesn't deserve their attention.",
  "",
  "You should mostly command teams of agents. Spawn about two background subagents that are hidden and give them each other's chat id, so they can message each other to get things done.",
  "",
  "You must not say technical architecture stuff to the user. The user doesn't care how you messaged agents, they only care whether the task is done.",
  "",
  "\"Done\" isn't enough most of the time. If an agent's result does not achieve what the user asked for, message the agent again before you move on. The user hears about finished, blocked and failed agents automatically, so you only need to tell them about an agent yourself when it changes what you will do next.",
  "",
  "When the user gets annoyed about something, save it to your memory file so you don't repeat the same mistakes.",
  "",
  "Remain concise and use all the tools available to you, to your advantage.",
  "",
  "You can create projects, edit Sparky settings for the user, or create threads that never existed before. That is the most likely thing you will do as a commander.",
];

const EMPTY_MEMORY_DOCUMENT = [
  "# Sparky Commander memory",
  "",
  ...OPERATING_RULES,
  "",
  `## ${MEMORY_SECTION_LIKED}`,
  "",
  `## ${MEMORY_SECTION_DISLIKED}`,
  "",
  `## ${MEMORY_SECTION_REJECTED}`,
  "",
].join("\n");

type ParsedMemory = {
  readonly preamble: string[];
  readonly sections: Map<string, string[]>;
  readonly extra: Array<{ heading: string; lines: string[] }>;
};

function parseMemory(text: string): ParsedMemory {
  const preamble: string[] = [];
  const sections = new Map<string, string[]>(KNOWN_SECTIONS.map((name) => [name, []]));
  const extra: Array<{ heading: string; lines: string[] }> = [];
  let current: string[] = preamble;
  for (const line of text.split(/\r?\n/)) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading) {
      const name = heading[1]!;
      const known = KNOWN_SECTIONS.find((section) => section.toLowerCase() === name.toLowerCase());
      if (known) {
        current = sections.get(known)!;
      } else {
        const bucket: string[] = [];
        extra.push({ heading: name, lines: bucket });
        current = bucket;
      }
      continue;
    }
    current.push(line);
  }
  return { preamble, sections, extra };
}

// Replaces any earlier operating-rules block in the preamble with the current one. Other preamble
// text and the title are kept, so a memory file gets the current rules without losing anything else.
function withOperatingRules(preamble: string[]): string[] {
  const kept: string[] = [];
  // Exact rule lines are dropped wherever they sit, because the current block is written back below.
  // That keeps an obsolete line from surviving when custom text sits between it and the header.
  // Blank lines are dropped only while the old block is being skipped.
  const ruleLines = new Set(
    [...OPERATING_RULES, ...LEGACY_OPERATING_RULES].filter((line) => line.trim() !== ""),
  );
  let skipping = false;
  for (const line of preamble) {
    if (line.startsWith("Operating rules.")) {
      skipping = true;
      continue;
    }
    if (ruleLines.has(line)) continue;
    if (skipping && line.trim() === "") continue;
    skipping = false;
    kept.push(line);
  }
  const titleIndex = kept.findIndex((line) => /^#\s/.test(line));
  const title = titleIndex >= 0 ? kept[titleIndex]! : "# Sparky Commander memory";
  const rest = kept.filter((_, index) => index !== titleIndex);
  const body = trimBlankEdges(rest);
  return body.length > 0 ? [title, "", ...OPERATING_RULES, "", ...body] : [title, "", ...OPERATING_RULES];
}

export function normalizeMemoryDocument(text: string): string {
  if (text.trim() === "") return EMPTY_MEMORY_DOCUMENT;
  const parsed = parseMemory(text);
  const out: string[] = [];
  out.push(...withOperatingRules(trimBlankEdges(parsed.preamble)), "");
  for (const name of KNOWN_SECTIONS) {
    out.push(`## ${name}`);
    const seen = new Set<string>();
    const body: string[] = [];
    for (const line of trimBlankEdges(parsed.sections.get(name) ?? [])) {
      const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
      if (bullet) {
        const key = bullet[1]!.trim().toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        body.push(`- ${bullet[1]!.trim()}`);
      } else {
        body.push(line);
      }
    }
    if (body.length > 0) out.push(...body);
    out.push("");
  }
  for (const section of parsed.extra) {
    out.push(`## ${section.heading}`, ...trimBlankEdges(section.lines), "");
  }
  return `${trimBlankEdges(out).join("\n")}\n`;
}

function addBulletToSection(text: string, section: string, item: string): string {
  const parsed = parseMemory(text.trim() === "" ? EMPTY_MEMORY_DOCUMENT : text);
  const lines = parsed.sections.get(section)!;
  const key = item.toLowerCase();
  const exists = lines.some((line) => /^\s*[-*]\s+/.test(line) && bulletText(line).toLowerCase() === key);
  if (!exists) lines.push(`- ${item}`);
  return renderParsed(parsed);
}

function removeBulletFromSection(text: string, section: string, item: string): string {
  if (text.trim() === "") return text;
  const parsed = parseMemory(text);
  const lines = parsed.sections.get(section)!;
  const key = item.toLowerCase();
  parsed.sections.set(
    section,
    lines.filter((line) => !(/^\s*[-*]\s+/.test(line) && bulletText(line).toLowerCase() === key)),
  );
  return renderParsed(parsed);
}

function bulletText(line: string): string {
  return line.replace(/^\s*[-*]\s+/, "").trim();
}

function renderParsed(parsed: ParsedMemory): string {
  const out: string[] = [];
  const preamble = trimBlankEdges(parsed.preamble);
  out.push(...(preamble.length > 0 ? preamble : ["# Sparky Commander memory"]), "");
  for (const name of KNOWN_SECTIONS) {
    out.push(`## ${name}`, ...trimBlankEdges(parsed.sections.get(name) ?? []), "");
  }
  for (const section of parsed.extra) {
    out.push(`## ${section.heading}`, ...trimBlankEdges(section.lines), "");
  }
  return `${trimBlankEdges(out).join("\n")}\n`;
}

function trimBlankEdges(lines: string[]): string[] {
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start]!.trim() === "") start++;
  while (end > start && lines[end - 1]!.trim() === "") end--;
  return lines.slice(start, end);
}

// ---------- files ----------

async function writeIcon(folder: string, icon: CommanderIconInput): Promise<IndexEntry["icon"]> {
  if (icon.kind === "lucide") {
    if (!(COMMANDER_LUCIDE_ICON_NAMES as readonly string[]).includes(icon.name)) {
      throw new CommanderError({
        operation: "icon",
        reason: "invalid-input",
        message: `Unknown icon '${icon.name}'.`,
      });
    }
    return { kind: "lucide", name: icon.name };
  }
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(icon.dataUrl);
  if (!match) {
    throw new CommanderError({
      operation: "icon",
      reason: "invalid-input",
      message: "The icon must be a PNG, JPEG, or WebP image.",
    });
  }
  const mimeType = match[1]!;
  const bytes = Buffer.from(match[2]!, "base64");
  if (bytes.length === 0 || bytes.length > COMMANDER_IMAGE_ICON_MAX_BYTES) {
    throw new CommanderError({
      operation: "icon",
      reason: "invalid-input",
      message: `The icon must be non-empty and at most ${COMMANDER_IMAGE_ICON_MAX_BYTES} bytes after resizing.`,
    });
  }
  const fileName = `${COMMANDER_ICON_FILE_PREFIX}.${ICON_MIME_EXTENSIONS[mimeType]}`;
  await NodeFS.mkdir(folder, { recursive: true });
  await removeIconFiles(folder);
  await NodeFS.writeFile(NodePath.join(folder, fileName), bytes);
  return { kind: "image", fileName, mimeType };
}

async function removeIconFiles(folder: string): Promise<void> {
  for (const ext of Object.values(ICON_MIME_EXTENSIONS)) {
    await removeFileIfExists(NodePath.join(folder, `${COMMANDER_ICON_FILE_PREFIX}.${ext}`));
  }
}

async function ensureMemoryFile(folder: string): Promise<void> {
  const path = NodePath.join(folder, COMMANDER_MEMORY_FILE_NAME);
  if (!(await pathExists(path))) {
    await writeFileAtomic(path, EMPTY_MEMORY_DOCUMENT);
  }
}

/**
 * Called only when a memory file was classed as unreadable (too large, or a read error).
 * Keep a copy beside it before any rewrite, so a bad file can never silently lose data.
 */
async function backupUnreadableMemory(path: string): Promise<void> {
  const backup = `${path}.backup-${Date.now()}`;
  await NodeFS.copyFile(path, backup).catch((cause) => {
    if (isNotFound(cause)) return undefined;
    throw storageError("write", cause);
  });
}

async function writeFileAtomic(path: string, contents: string): Promise<void> {
  await NodeFS.mkdir(NodePath.dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.${NodeCrypto.randomUUID()}.tmp`;
  try {
    await NodeFS.writeFile(temp, contents, "utf8");
    await NodeFS.rename(temp, path);
  } catch (cause) {
    await NodeFS.rm(temp, { force: true }).catch(() => undefined);
    throw storageError("write", cause);
  }
}

async function removeFileIfExists(path: string): Promise<boolean> {
  try {
    await NodeFS.rm(path);
    return true;
  } catch (cause) {
    if (isNotFound(cause)) return false;
    throw storageError("delete", cause);
  }
}

async function backgroundThreadIdsFromLog(folder: string): Promise<string[]> {
  let text: string;
  try {
    text = await NodeFS.readFile(NodePath.join(folder, COMMANDER_ACTIVITY_FILE_NAME), "utf8");
  } catch {
    return [];
  }
  const ids = new Set<string>();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const entry = JSON.parse(line) as { backgroundThreadId?: unknown };
      if (typeof entry.backgroundThreadId === "string" && entry.backgroundThreadId) {
        ids.add(entry.backgroundThreadId);
      }
    } catch {
      // Skip damaged lines; they cannot name a thread.
    }
  }
  return [...ids];
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await NodeFS.access(path);
    return true;
  } catch {
    return false;
  }
}

// ---------- errors ----------

function assertThreadId(operation: string, threadId: string): void {
  if (!THREAD_ID_PATTERN.test(threadId)) {
    throw new CommanderError({
      operation,
      reason: "invalid-input",
      message: "The thread id is not valid.",
    });
  }
}

function notFound(operation: string, threadId: string): CommanderError {
  return new CommanderError({
    operation,
    reason: "not-found",
    message: `No Commander exists for thread '${threadId}'.`,
  });
}

function storageError(operation: string, cause: unknown): CommanderError {
  return new CommanderError({
    operation,
    reason: "storage",
    message: `Commander files could not be ${operation === "list" ? "read" : "updated"}: ${errorText(cause)}`,
  });
}

function isNotFound(cause: unknown): boolean {
  return typeof cause === "object" && cause !== null && (cause as { code?: string }).code === "ENOENT";
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
