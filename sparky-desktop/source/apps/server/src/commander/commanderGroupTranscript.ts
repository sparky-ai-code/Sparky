// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFS from "node:fs/promises";
import * as NodePath from "node:path";

import type { CommanderGroupEvent } from "@sparky/contracts";

const GROUP_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const TRANSCRIPT_DIR_NAME = "group-messages";

/**
 * Append-only transcript of each group, one JSON line per event. Files live in
 * `<rootDir>/group-messages/<groupId>.jsonl`. Appends go through one queue, so
 * concurrent replies never interleave lines. A bad line is skipped on read so it
 * cannot hide the rest of the transcript.
 */
export function createCommanderGroupTranscript(input: { readonly rootDir: string }) {
  const dir = NodePath.join(input.rootDir, TRANSCRIPT_DIR_NAME);
  let queue: Promise<unknown> = Promise.resolve();
  const serialize = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => undefined);
    return next;
  };

  const fileFor = (groupId: string): string => {
    if (!GROUP_ID_PATTERN.test(groupId)) {
      throw new Error(`Invalid group id: ${groupId}`);
    }
    return NodePath.join(dir, `${groupId}.jsonl`);
  };

  return {
    append: (event: CommanderGroupEvent): Promise<void> =>
      serialize(async () => {
        await NodeFS.mkdir(dir, { recursive: true });
        await NodeFS.appendFile(fileFor(event.groupId), `${JSON.stringify(event)}\n`, "utf8");
      }),

    list: (groupId: string): Promise<CommanderGroupEvent[]> =>
      serialize(async () => {
        let text: string;
        try {
          text = await NodeFS.readFile(fileFor(groupId), "utf8");
        } catch (cause) {
          if ((cause as NodeJS.ErrnoException).code === "ENOENT") return [];
          throw cause;
        }
        const events: CommanderGroupEvent[] = [];
        for (const line of text.split("\n")) {
          if (line.trim().length === 0) continue;
          try {
            events.push(JSON.parse(line) as CommanderGroupEvent);
          } catch {
            // Skip a damaged line; the rest of the transcript still reads.
          }
        }
        return events;
      }),

    remove: (groupId: string): Promise<void> =>
      serialize(async () => {
        await NodeFS.rm(fileFor(groupId), { force: true });
      }),
  };
}

export type CommanderGroupTranscript = ReturnType<typeof createCommanderGroupTranscript>;
