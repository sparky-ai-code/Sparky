import { ProjectId } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";

import { getLatestThreadForProject, sortThreads, type ThreadSortInput } from "./threadSort.ts";

type TestThread = { readonly id: string } & ThreadSortInput;

function makeThread(overrides: Partial<TestThread> = {}): TestThread {
  return {
    id: "thread-1",
    createdAt: "2026-03-09T10:00:00.000Z",
    updatedAt: "2026-03-09T10:00:00.000Z",
    messages: [],
    latestUserMessageAt: null,
    ...overrides,
  };
}

describe("sortThreads", () => {
  it("falls back to updatedAt and createdAt when latestUserMessageAt is invalid and there are no messages", () => {
    const sorted = sortThreads(
      [
        makeThread({
          id: "thread-1",
          latestUserMessageAt: "not-a-date",
          createdAt: "2026-03-09T10:00:00.000Z",
          updatedAt: "2026-03-09T10:05:00.000Z",
        }),
        makeThread({
          id: "thread-2",
          latestUserMessageAt: "still-not-a-date",
          createdAt: "invalid-created-at",
          updatedAt: "invalid-updated-at",
        }),
        makeThread({
          id: "thread-3",
          latestUserMessageAt: "invalid-latest-user-message-at",
          createdAt: "2026-03-09T10:06:00.000Z",
          updatedAt: "invalid-updated-at",
        }),
      ],
      "updated_at",
    );

    expect(sorted.map((thread) => thread.id)).toEqual(["thread-3", "thread-1", "thread-2"]);
  });

  it("falls back to the latest valid user message when latestUserMessageAt is invalid", () => {
    const sorted = sortThreads(
      [
        makeThread({
          id: "thread-1",
          latestUserMessageAt: "invalid-latest-user-message-at",
          updatedAt: "2026-03-09T10:00:00.000Z",
          messages: [
            { role: "user", createdAt: "2026-03-09T10:05:00.000Z" },
            { role: "assistant", createdAt: "2026-03-09T10:30:00.000Z" },
            { role: "user", createdAt: "2026-03-09T10:20:00.000Z" },
          ],
        }),
        makeThread({
          id: "thread-2",
          createdAt: "2026-03-09T10:15:00.000Z",
          updatedAt: "2026-03-09T10:15:00.000Z",
        }),
      ],
      "updated_at",
    );

    expect(sorted.map((thread) => thread.id)).toEqual(["thread-1", "thread-2"]);
  });

  it("reads message histories once per sort and picks up new activity on the next sort", () => {
    let reads = 0;
    let newest = "thread-b";
    const threads = Object.freeze(
      ["thread-c", "thread-a", "thread-b", "thread-d"].map((id) => ({
        ...makeThread({ id }),
        get messages() {
          reads++;
          return id === newest ? [{ role: "user", createdAt: "2026-03-10T00:00:00Z" }] : [];
        },
      })),
    );

    expect(sortThreads(threads, "updated_at")[0]).toBe(threads[2]);
    expect(reads).toBe(threads.length);
    newest = "thread-a";
    expect(sortThreads(threads, "updated_at")[0]).toBe(threads[1]);
  });
});

describe("getLatestThreadForProject", () => {
  const projectId = ProjectId.make("project");

  it("breaks invalid timestamp ties by descending ID and keeps the first exact tie", () => {
    const base = {
      ...makeThread({ createdAt: "invalid", updatedAt: "invalid" }),
      projectId,
      archivedAt: null,
    };
    const upper = { ...base, id: "A" };
    const first = { ...base, id: "a" };
    const duplicate = { ...first };
    const threads = Object.freeze([upper, first, duplicate]);

    for (const order of ["updated_at", "created_at"] as const) {
      const sorted = sortThreads(threads, order);
      expect(sorted[0]).toBe(first);
      expect(sorted[1]).toBe(duplicate);
      expect(sorted[2]).toBe(upper);
      expect(getLatestThreadForProject(threads, projectId, order)).toBe(first);
    }
  });

  it("skips archived and unrelated threads and respects the selected sort order", () => {
    const active = { ...makeThread(), projectId, archivedAt: null };
    const recent = { ...active, latestUserMessageAt: "2026-03-10T00:00:00Z" };
    const created = { ...active, id: "thread-2", createdAt: "2026-03-09T12:00:00Z" };
    const ignored = [
      { ...active, projectId: ProjectId.make("other"), createdAt: "2026-03-11T00:00:00Z" },
      { ...recent, archivedAt: "2026-03-11T00:00:00Z", id: "thread-3" },
    ];

    expect(getLatestThreadForProject(ignored, projectId, "updated_at")).toBeNull();
    const threads = [created, ...ignored, recent];
    expect(getLatestThreadForProject(threads, projectId, "updated_at")).toBe(recent);
    expect(getLatestThreadForProject(threads, projectId, "created_at")).toBe(created);
  });
});
