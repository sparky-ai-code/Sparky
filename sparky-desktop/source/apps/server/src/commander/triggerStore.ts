// @effect-diagnostics nodeBuiltinImport:off globalDate:off
// The default clock is used outside Effect by the promise-based store; callers can inject `now`.
/**
 * Plain-file store for Commander triggers and the background-thread registry.
 *
 * One JSON file (`triggers.json`) under the Commanders root holds both, so
 * writes go through one queue and one atomic replace. Layout:
 *   { version: 1, triggers: Trigger[], background: { [threadId]: commanderId } }
 *
 * A corrupt file is moved aside to `triggers.json.corrupt-<timestamp>` instead
 * of being overwritten, so no data is lost, and the store starts empty.
 *
 * @module commander/triggerStore
 */
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { CommanderError } from "@sparky/contracts";

import type { Trigger } from "./triggerRunner.ts";
import type { TriggerDisplayMode } from "./triggerPolicy.ts";

/** Trigger failures are tagged so callers see a typed CommanderError, not a plain Error. */
const triggerError = (reason: "invalid-input" | "storage" | "not-found", message: string) =>
  new CommanderError({ operation: "trigger", reason, message });

export const TRIGGER_STORE_FILE_NAME = "triggers.json";
export const MAX_TRIGGER_GOAL_CHARS = 4_000;
export const MAX_TRIGGER_NAME_CHARS = 120;

const DISPLAY_MODES: ReadonlySet<string> = new Set(["all", "failures", "none"]);

export interface TriggerCreateInput {
  readonly commanderId: string;
  readonly name: string;
  readonly goal: string;
  readonly threadId: string | null;
  readonly displayMode?: TriggerDisplayMode;
}

export interface TriggerUpdateInput {
  readonly name?: string;
  readonly goal?: string;
  readonly threadId?: string | null;
  readonly displayMode?: TriggerDisplayMode;
  readonly enabled?: boolean;
}

interface StoredFile {
  readonly version: 1;
  readonly triggers: Trigger[];
  readonly background: Record<string, string>;
}

export interface TriggerStore {
  /** All triggers, for the engine to match finished threads against. */
  readonly listAll: () => Promise<ReadonlyArray<Trigger>>;
  readonly listForCommander: (commanderId: string) => Promise<ReadonlyArray<Trigger>>;
  readonly create: (input: TriggerCreateInput) => Promise<Trigger>;
  readonly update: (commanderId: string, triggerId: string, patch: TriggerUpdateInput) => Promise<Trigger>;
  readonly remove: (commanderId: string, triggerId: string) => Promise<boolean>;
  /** Disable every trigger for a Commander (un-command). Rows are kept. */
  readonly disableAllFor: (commanderId: string) => Promise<number>;
  /** Drop every trigger and registry row for a Commander (delete Commander). */
  readonly removeAllFor: (commanderId: string) => Promise<number>;
  /** Hand every trigger and background thread of one Commander to another (re-command). */
  readonly moveCommander: (fromCommanderId: string, toCommanderId: string) => Promise<void>;
  /** Record that a thread was started as a background thread of a Commander. */
  readonly registerBackgroundThread: (threadId: string, commanderId: string) => Promise<void>;
  /** Commander that owns a background thread, or null when the thread is not one of ours. */
  readonly backgroundOwner: (threadId: string) => Promise<string | null>;
  readonly forgetBackgroundThread: (threadId: string) => Promise<void>;
  readonly backgroundThreadsFor: (commanderId: string) => Promise<ReadonlyArray<string>>;
}

export function validateTriggerText(input: { name: string; goal: string }): void {
  const name = input.name.trim();
  const goal = input.goal.trim();
  if (name.length === 0 || name.length > MAX_TRIGGER_NAME_CHARS) {
    throw triggerError("invalid-input", `Trigger name must be 1-${MAX_TRIGGER_NAME_CHARS} characters.`);
  }
  if (goal.length === 0 || goal.length > MAX_TRIGGER_GOAL_CHARS) {
    throw triggerError("invalid-input", `Trigger goal must be 1-${MAX_TRIGGER_GOAL_CHARS} characters.`);
  }
}

function emptyFile(): StoredFile {
  return { version: 1, triggers: [], background: {} };
}

function isDisplayMode(value: unknown): value is TriggerDisplayMode {
  return typeof value === "string" && DISPLAY_MODES.has(value);
}

function parseStoredFile(raw: string): StoredFile {
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null) throw triggerError("storage", "not an object");
  const candidate = parsed as Partial<StoredFile>;
  if (candidate.version !== 1 || !Array.isArray(candidate.triggers)) {
    throw triggerError("storage", "unsupported triggers.json shape");
  }
  const triggers = candidate.triggers.filter(
    (t): t is Trigger =>
      typeof t === "object" &&
      t !== null &&
      typeof t.id === "string" &&
      typeof t.commanderId === "string" &&
      typeof t.name === "string" &&
      typeof t.goal === "string" &&
      (t.threadId === null || typeof t.threadId === "string") &&
      isDisplayMode(t.displayMode) &&
      typeof t.enabled === "boolean",
  );
  const background: Record<string, string> = {};
  if (typeof candidate.background === "object" && candidate.background !== null) {
    for (const [threadId, owner] of Object.entries(candidate.background)) {
      if (typeof owner === "string") background[threadId] = owner;
    }
  }
  return { version: 1, triggers, background };
}

/**
 * Read one atomic registry snapshot without running the writer's recovery/rename
 * path. Only an ownership record can identify a private worker. A trigger against
 * another thread is a watch, not evidence of ownership.
 */
export async function readCommanderTargets(rootDir: string, commanderId: string) {
  let file: StoredFile;
  try {
    file = parseStoredFile(
      await NodeFSP.readFile(NodePath.join(rootDir, TRIGGER_STORE_FILE_NAME), "utf8"),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const targets = new Map<string, "background" | "watched">();
  for (const trigger of file.triggers) {
    if (trigger.commanderId === commanderId && trigger.enabled && trigger.threadId) {
      targets.set(trigger.threadId, "watched");
    }
  }
  for (const [threadId, owner] of Object.entries(file.background)) {
    if (owner === commanderId) targets.set(threadId, "background");
  }
  targets.delete(commanderId);
  return Array.from(targets, ([id, kind]) => ({ id, kind }));
}

export function createTriggerStore(input: {
  readonly rootDir: string;
  readonly now?: () => string;
}): TriggerStore {
  const filePath = NodePath.join(input.rootDir, TRIGGER_STORE_FILE_NAME);
  const now = input.now ?? (() => new Date().toISOString());

  // Every read-modify-write runs through one queue so concurrent events cannot lose updates.
  let queue: Promise<unknown> = Promise.resolve();
  const serialize = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => undefined);
    return next;
  };

  const load = async (): Promise<StoredFile> => {
    let raw: string;
    try {
      raw = await NodeFSP.readFile(filePath, "utf8");
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === "ENOENT") return emptyFile();
      throw cause;
    }
    try {
      return parseStoredFile(raw);
    } catch {
      // Keep the unreadable file for the user instead of overwriting it.
      const aside = `${filePath}.corrupt-${now().replace(/[:.]/g, "-")}`;
      await NodeFSP.rename(filePath, aside).catch(() => undefined);
      return emptyFile();
    }
  };

  const save = async (file: StoredFile): Promise<void> => {
    await NodeFSP.mkdir(input.rootDir, { recursive: true });
    const tmp = `${filePath}.${NodeCrypto.randomUUID()}.tmp`;
    await NodeFSP.writeFile(tmp, JSON.stringify(file, null, 2), "utf8");
    // Rename over the existing file in one step. Removing it first would leave no file at all
    // if the rename failed, and the next load would start from an empty store.
    await NodeFSP.rename(tmp, filePath);
  };

  const mutate = <T>(work: (file: StoredFile) => { file: StoredFile; result: T }): Promise<T> =>
    serialize(async () => {
      const { file, result } = work(await load());
      await save(file);
      return result;
    });

  return {
    listAll: () => serialize(async () => (await load()).triggers),
    listForCommander: (commanderId) =>
      serialize(async () => (await load()).triggers.filter((t) => t.commanderId === commanderId)),

    create: async (createInput) => {
      validateTriggerText({ name: createInput.name, goal: createInput.goal });
      return mutate((file) => {
        const trigger: Trigger = {
          id: NodeCrypto.randomUUID(),
          commanderId: createInput.commanderId,
          name: createInput.name.trim(),
          goal: createInput.goal.trim(),
          threadId: createInput.threadId,
          displayMode: createInput.displayMode ?? "failures",
          enabled: true,
        };
        return { file: { ...file, triggers: [...file.triggers, trigger] }, result: trigger };
      });
    },

    update: (commanderId, triggerId, patch) =>
      mutate((file) => {
        const current = file.triggers.find(
          (t) => t.id === triggerId && t.commanderId === commanderId,
        );
        if (!current) throw triggerError("not-found", `No trigger ${triggerId} for this Commander.`);
        const next: Trigger = {
          ...current,
          ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
          ...(patch.goal !== undefined ? { goal: patch.goal.trim() } : {}),
          ...(patch.threadId !== undefined ? { threadId: patch.threadId } : {}),
          ...(patch.displayMode !== undefined ? { displayMode: patch.displayMode } : {}),
          ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
        };
        validateTriggerText({ name: next.name, goal: next.goal });
        return {
          file: { ...file, triggers: file.triggers.map((t) => (t.id === triggerId ? next : t)) },
          result: next,
        };
      }),

    remove: (commanderId, triggerId) =>
      mutate((file) => {
        const triggers = file.triggers.filter(
          (t) => !(t.id === triggerId && t.commanderId === commanderId),
        );
        return {
          file: { ...file, triggers },
          result: triggers.length !== file.triggers.length,
        };
      }),

    disableAllFor: (commanderId) =>
      mutate((file) => {
        let changed = 0;
        const triggers = file.triggers.map((t) => {
          if (t.commanderId !== commanderId || !t.enabled) return t;
          changed += 1;
          return { ...t, enabled: false };
        });
        return { file: { ...file, triggers }, result: changed };
      }),

    removeAllFor: (commanderId) =>
      mutate((file) => {
        const triggers = file.triggers.filter((t) => t.commanderId !== commanderId);
        const background = Object.fromEntries(
          Object.entries(file.background).filter(([, owner]) => owner !== commanderId),
        );
        return {
          file: { ...file, triggers, background },
          result: file.triggers.length - triggers.length,
        };
      }),

    moveCommander: (fromCommanderId, toCommanderId) =>
      mutate((file) => ({
        file: {
          ...file,
          triggers: file.triggers.map((t) =>
            t.commanderId === fromCommanderId ? { ...t, commanderId: toCommanderId } : t,
          ),
          background: Object.fromEntries(
            Object.entries(file.background).map(([threadId, owner]) => [
              threadId,
              owner === fromCommanderId ? toCommanderId : owner,
            ]),
          ),
        },
        result: undefined,
      })),

    registerBackgroundThread: (threadId, commanderId) =>
      mutate((file) => ({
        file: { ...file, background: { ...file.background, [threadId]: commanderId } },
        result: undefined,
      })),

    backgroundOwner: (threadId) =>
      serialize(async () => (await load()).background[threadId] ?? null),

    forgetBackgroundThread: (threadId) =>
      mutate((file) => {
        const background = { ...file.background };
        delete background[threadId];
        return { file: { ...file, background }, result: undefined };
      }),

    backgroundThreadsFor: (commanderId) =>
      serialize(async () =>
        Object.entries((await load()).background)
          .filter(([, owner]) => owner === commanderId)
          .map(([threadId]) => threadId),
      ),
  };
}
