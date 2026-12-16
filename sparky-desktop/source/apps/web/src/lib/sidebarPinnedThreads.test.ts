import { scopeThreadRef, scopedThreadKey } from "@sparky/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";

import { sortThreadsWithPinned } from "./sidebarPinnedThreads";

const local = EnvironmentId.make("local");
const remote = EnvironmentId.make("remote");
function row(id: string, day: number, environmentId = local) {
  const timestamp = `2026-01-${String(day).padStart(2, "0")}T00:00:00.000Z`;
  return {
    id: ThreadId.make(id),
    environmentId,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

describe("sidebar pinned thread ordering", () => {
  it("keeps configured pin order and sorts the untouched threads normally", () => {
    const firstPin = row("old", 1);
    const secondPin = row("new", 6);
    const unpinnedFirst = row("plain-new", 4);
    const unpinnedSecond = row("plain-old", 2);
    const input = [firstPin, unpinnedSecond, secondPin, unpinnedFirst];
    const order = [firstPin, secondPin].map(({ environmentId, id }) =>
      scopedThreadKey(scopeThreadRef(environmentId, id)),
    );
    const actual = sortThreadsWithPinned(input, "updated_at", order);
    const expected = [firstPin, secondPin, unpinnedFirst, unpinnedSecond];
    expect(actual.every((thread, index) => thread === expected[index])).toBe(true);
    expect(input).toEqual([firstPin, unpinnedSecond, secondPin, unpinnedFirst]);
  });

  it("matches exact environment keys and keeps the last repeated pin rank", () => {
    const a = row("same-id", 1);
    const b = row("same-id", 3);
    const c = row("other", 2);
    const ssh = row("same-id", 8, remote);
    const sameKey = scopedThreadKey(scopeThreadRef(local, a.id));
    const otherKey = scopedThreadKey(scopeThreadRef(local, c.id));
    const input = [a, c, b, ssh];
    const actual = sortThreadsWithPinned(input, "created_at", [sameKey, otherKey, sameKey]);
    const expected = [c, b, a, ssh];
    expect(actual.every((thread, index) => thread === expected[index])).toBe(true);
  });

  it("returns the usual chronological order if all pin keys are absent", () => {
    const old = row("old", 1);
    const latest = row("new", 2);
    expect(sortThreadsWithPinned([old, latest], "updated_at", ["local:missing"])).toEqual([
      latest,
      old,
    ]);
    expect(sortThreadsWithPinned([], "updated_at", ["local:missing"])).toEqual([]);
  });
});
