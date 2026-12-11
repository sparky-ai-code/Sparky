import { describe, expect, it } from "vite-plus/test";

import { revertCheckpointConfirmCopy } from "./RevertCheckpointDialog";

describe("revertCheckpointConfirmCopy", () => {
  it("keeps the revert wording and interpolates the checkpoint number", () => {
    expect(revertCheckpointConfirmCopy(3)).toEqual({
      title: "Revert this thread to checkpoint 3?",
      description:
        "This will discard newer messages and turn diffs in this thread. This action cannot be undone.",
    });
  });
});
