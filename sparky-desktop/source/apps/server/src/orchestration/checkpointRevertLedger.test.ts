import { describe, expect, it } from "vite-plus/test";

import {
  abandonQueuedCheckpointRevert,
  claimCheckpointRevert,
  releaseCheckpointRevert,
} from "./checkpointRevertLedger.ts";

describe("checkpoint revert ledger", () => {
  it("abandons a queued revert so the reactor skips it", () => {
    expect(abandonQueuedCheckpointRevert("cmd-queued")).toBe(true);
    expect(claimCheckpointRevert("cmd-queued")).toBe(false);
  });

  it("runs a revert the caller did not abandon", () => {
    expect(claimCheckpointRevert("cmd-runs")).toBe(true);
    releaseCheckpointRevert("cmd-runs");
  });

  it("refuses to abandon a revert the reactor already started", () => {
    expect(claimCheckpointRevert("cmd-started")).toBe(true);
    // The caller must wait for the outcome: the revert cannot be stopped now.
    expect(abandonQueuedCheckpointRevert("cmd-started")).toBe(false);
    releaseCheckpointRevert("cmd-started");
  });

  it("does not leave an abandoned revert behind after the reactor skips it", () => {
    expect(abandonQueuedCheckpointRevert("cmd-once")).toBe(true);
    expect(claimCheckpointRevert("cmd-once")).toBe(false);
    // A second claim for the same command runs normally.
    expect(claimCheckpointRevert("cmd-once")).toBe(true);
    releaseCheckpointRevert("cmd-once");
  });
});
