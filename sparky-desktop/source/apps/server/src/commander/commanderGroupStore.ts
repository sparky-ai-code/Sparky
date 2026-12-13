// @effect-diagnostics nodeBuiltinImport:off globalDate:off
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs/promises";
import * as NodePath from "node:path";

import {
  COMMANDER_GROUP_MAX_MEMBERS,
  COMMANDER_GROUP_NAME_MAX_CHARS,
  type CommanderGroupRecord,
  CommanderError,
} from "@sparky/contracts";

export const COMMANDER_GROUPS_FILE_NAME = "groups.json";
const THREAD_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

type GroupEntry = {
  id: string;
  name: string;
  commanderIds: string[];
};

type GroupsFile = { version: 1; groups: GroupEntry[] };

/**
 * Plain-file store for Commander groups. One file: `<rootDir>/groups.json`.
 * Groups are kept in creation order. A group's members are Commander thread ids;
 * a Commander may sit in several groups. Every write goes through one queue, so
 * concurrent RPCs cannot lose updates.
 */
export function createCommanderGroupStore(input: { readonly rootDir: string }) {
  const filePath = NodePath.join(input.rootDir, COMMANDER_GROUPS_FILE_NAME);

  let queue: Promise<unknown> = Promise.resolve();
  const serialize = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => undefined);
    return next;
  };

  const readFile = async (operation: string): Promise<GroupsFile> => {
    let text: string;
    try {
      text = await NodeFS.readFile(filePath, "utf8");
    } catch (cause) {
      if (isNotFound(cause)) return { version: 1, groups: [] };
      throw storageError(operation, cause);
    }
    let parsed: GroupsFile;
    try {
      parsed = JSON.parse(text) as GroupsFile;
    } catch (cause) {
      // Do not overwrite a corrupt file: that would lose the user's groups.
      throw new CommanderError({
        operation,
        reason: "storage",
        message:
          `The Commander groups file is unreadable. Fix or remove ${filePath}.` +
          ` (${errorText(cause)})`,
      });
    }
    if (parsed?.version !== 1 || !Array.isArray(parsed.groups)) {
      throw new CommanderError({
        operation,
        reason: "storage",
        message: "The Commander groups file has an unsupported shape.",
      });
    }
    return parsed;
  };

  const writeFile = async (file: GroupsFile): Promise<void> => {
    await writeFileAtomic(filePath, `${JSON.stringify(file, null, 2)}\n`);
  };

  const toRecord = (group: GroupEntry): CommanderGroupRecord => ({
    id: group.id,
    name: group.name,
    commanderIds: [...group.commanderIds],
  });

  const findGroup = (file: GroupsFile, groupId: string, operation: string): GroupEntry => {
    const group = file.groups.find((candidate) => candidate.id === groupId);
    if (!group) {
      throw new CommanderError({
        operation,
        reason: "not-found",
        message: "That group no longer exists.",
      });
    }
    return group;
  };

  return {
    list: (): Promise<CommanderGroupRecord[]> =>
      serialize(async () => (await readFile("list")).groups.map(toRecord)),

    create: (request: {
      name: string;
      commanderIds: readonly string[];
    }): Promise<CommanderGroupRecord> =>
      serialize(async () => {
        const name = normalizeName("create", request.name);
        const commanderIds = normalizeMemberIds("create", request.commanderIds);
        const file = await readFile("create");
        const group: GroupEntry = { id: NodeCrypto.randomUUID(), name, commanderIds };
        await writeFile({ ...file, groups: [...file.groups, group] });
        return toRecord(group);
      }),

    rename: (groupId: string, name: string): Promise<CommanderGroupRecord> =>
      serialize(async () => {
        const nextName = normalizeName("rename", name);
        const file = await readFile("rename");
        const group = findGroup(file, groupId, "rename");
        group.name = nextName;
        await writeFile(file);
        return toRecord(group);
      }),

    /** Adding a commander that is already a member is a no-op. */
    addMembers: (
      groupId: string,
      commanderIds: readonly string[],
    ): Promise<CommanderGroupRecord> =>
      serialize(async () => {
        const ids = normalizeMemberIds("addMembers", commanderIds);
        const file = await readFile("addMembers");
        const group = findGroup(file, groupId, "addMembers");
        const merged = [...new Set([...group.commanderIds, ...ids])];
        if (merged.length > COMMANDER_GROUP_MAX_MEMBERS) {
          throw invalidMembers("addMembers");
        }
        group.commanderIds = merged;
        await writeFile(file);
        return toRecord(group);
      }),

    /** Removing a commander that is not a member is a no-op. */
    removeMembers: (
      groupId: string,
      commanderIds: readonly string[],
    ): Promise<CommanderGroupRecord> =>
      serialize(async () => {
        const ids = new Set(normalizeMemberIds("removeMembers", commanderIds));
        const file = await readFile("removeMembers");
        const group = findGroup(file, groupId, "removeMembers");
        group.commanderIds = group.commanderIds.filter((id) => !ids.has(id));
        await writeFile(file);
        return toRecord(group);
      }),

    /** Returns false when no group has that id. Deleting twice is not an error. */
    remove: (groupId: string): Promise<boolean> =>
      serialize(async () => {
        const file = await readFile("delete");
        const groups = file.groups.filter((group) => group.id !== groupId);
        if (groups.length === file.groups.length) return false;
        await writeFile({ ...file, groups });
        return true;
      }),

    /**
     * Drop one Commander from every group. Called when the Commander is deleted, so
     * no group keeps a dangling member id. Returns how many groups changed.
     */
    removeCommanderFromAllGroups: (commanderId: string): Promise<number> =>
      serialize(async () => {
        const file = await readFile("delete");
        let changed = 0;
        for (const group of file.groups) {
          if (!group.commanderIds.includes(commanderId)) continue;
          group.commanderIds = group.commanderIds.filter((id) => id !== commanderId);
          changed += 1;
        }
        if (changed > 0) await writeFile(file);
        return changed;
      }),
  };
}

export type CommanderGroupStore = ReturnType<typeof createCommanderGroupStore>;

function normalizeName(operation: string, raw: string): string {
  const name = raw.trim();
  if (name.length === 0) {
    throw invalidInput(operation, "A group needs a name.");
  }
  if (name.length > COMMANDER_GROUP_NAME_MAX_CHARS) {
    throw invalidInput(
      operation,
      `A group name can be at most ${COMMANDER_GROUP_NAME_MAX_CHARS} characters.`,
    );
  }
  return name;
}

/** Drops duplicates, keeps the first occurrence order, and rejects malformed ids. */
function normalizeMemberIds(operation: string, raw: readonly string[]): string[] {
  const ids = [...new Set(raw)];
  for (const id of ids) {
    if (!THREAD_ID_PATTERN.test(id)) {
      throw invalidInput(operation, "A commander id is not valid.");
    }
  }
  if (ids.length > COMMANDER_GROUP_MAX_MEMBERS) {
    throw invalidMembers(operation);
  }
  return ids;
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

function invalidInput(operation: string, message: string): CommanderError {
  return new CommanderError({ operation, reason: "invalid-input", message });
}

function invalidMembers(operation: string): CommanderError {
  return invalidInput(
    operation,
    `A group can hold at most ${COMMANDER_GROUP_MAX_MEMBERS} commanders.`,
  );
}

function storageError(operation: string, cause: unknown): CommanderError {
  return new CommanderError({
    operation,
    reason: "storage",
    message: `Commander groups could not be ${operation === "list" ? "read" : "updated"}: `
      + errorText(cause),
  });
}

function isNotFound(cause: unknown): boolean {
  return (
    typeof cause === "object" && cause !== null && (cause as { code?: string }).code === "ENOENT"
  );
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
