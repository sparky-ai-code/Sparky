import { describe, expect, it } from "vite-plus/test";

import type { ElevationApprovalRequest } from "@sparky/contracts";

import { applyElevationStreamEvent } from "./server.ts";

const approval = (requestId: string): ElevationApprovalRequest => ({
  requestId,
  file: "C:\Windows\System32\sc.exe",
  arguments: ["query", "Spooler"],
  reason: "Check the spooler",
  createdAt: "2026-12-05T00:00:00.000Z",
});

describe("applyElevationStreamEvent", () => {
  it("adds a requested approval once, even if a snapshot and live event overlap", () => {
    const first = applyElevationStreamEvent([], { type: "requested", request: approval("a") });
    const again = applyElevationStreamEvent(first, { type: "requested", request: approval("a") });
    expect(again.map((request) => request.requestId)).toEqual(["a"]);
  });

  it("removes an approval when it is resolved", () => {
    const pending = [approval("a"), approval("b")];
    expect(
      applyElevationStreamEvent(pending, { type: "resolved", requestId: "a" }).map(
        (request) => request.requestId,
      ),
    ).toEqual(["b"]);
  });

  it("ignores resolving an unknown request", () => {
    const pending = [approval("a")];
    expect(applyElevationStreamEvent(pending, { type: "resolved", requestId: "zzz" })).toEqual(
      pending,
    );
  });
});
