// @effect-diagnostics nodeBuiltinImport:off preferSchemaOverJson:off
import * as NodeFS from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";
import { createCommanderStore } from "./commanderStore.ts";

it("keeps activity order and limit semantics with mixed endings and a corrupt tail", async () => {
  const root = await NodeFS.mkdtemp(NodePath.join(NodeOS.tmpdir(), "sparky-activity-tail-"));
  try {
    const store = createCommanderStore({ rootDir: root });
    const thread = "fixture-thread";
    const folder = NodePath.join(root, thread);
    await NodeFS.mkdir(folder);
    const rows = Array.from({ length: 520 }, (_, index) => ({
      id: String(index),
      recordedAt: "2026-01-01T00:00:00.000Z",
      request: "Fixture 🪐",
    }));
    const raw = rows
      .map((row, index) => JSON.stringify(row) + (index % 2 ? "\r\n" : "\n"))
      .join("");
    const log = NodePath.join(folder, "activity.jsonl");
    await NodeFS.writeFile(
      log,
      "\n" + raw + "{corrupt}\n   \n" + JSON.stringify({ id: "last-café" }),
    );
    const recent = [{ id: "last-café" }, ...rows.reverse()];
    expect(await store.listActivity(thread, 0)).toEqual(recent.slice(0, 1));
    expect(await store.listActivity(thread, 20.9)).toEqual(recent.slice(0, 20));
    expect(await store.listActivity(thread, 9999)).toEqual(recent.slice(0, 500));
    expect(await store.listActivity(thread, NaN)).toEqual(recent);
    expect(await store.listActivity("unwritten")).toEqual([]);
  } finally {
    await NodeFS.rm(root, { recursive: true, force: true });
  }
});
