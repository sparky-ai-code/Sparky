import { describe, expect, it, vi } from "vite-plus/test";
import { routeBranchPick, confirmComparedBranchSwitch } from "./BranchComparison.logic";

describe("Branch comparison routing", () => {
  it("routes twenty picks during a live turn exclusively to inspection", () => {
    const inspect = vi.fn();
    const select = vi.fn();
    for (let i = 0; i < 20; i++) {
      routeBranchPick(
        { name: "topic-" + i, current: false, isDefault: false, worktreePath: "/repo/tree-" + i },
        { compare: false, running: true },
        { inspect, select },
      );
    }
    expect(inspect).toHaveBeenCalledTimes(20);
    expect(select).not.toHaveBeenCalled();
  });

  it("keeps idle Compare distinct from switch and ordinary checkout", () => {
    const inspect = vi.fn();
    const select = vi.fn();
    const ref = { name: "topic", current: false, isDefault: false, worktreePath: null };
    routeBranchPick(ref, { compare: true, running: false }, { inspect, select });
    expect(inspect).toHaveBeenCalledWith(ref);
    expect(select).not.toHaveBeenCalled();
    routeBranchPick(ref, { compare: false, running: false }, { inspect, select });
    expect(select).toHaveBeenCalledExactlyOnceWith(ref);
  });

  it("cancels a deferred switch if a new turn starts during confirmation", async () => {
    const select = vi.fn();
    const canSwitch = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    const confirm = vi.fn(async () => true);
    expect(await confirmComparedBranchSwitch({ confirm, canSwitch, select })).toBe(false);
    expect(confirm).toHaveBeenCalledOnce();
    expect(select).not.toHaveBeenCalled();
  });

  it("never switches on dismissal and requires an idle checkout and positive confirmation", async () => {
    const select = vi.fn();
    const canSwitch = vi.fn(() => true);
    const confirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    expect(await confirmComparedBranchSwitch({ confirm, canSwitch, select })).toBe(false);
    expect(select).not.toHaveBeenCalled();
    expect(await confirmComparedBranchSwitch({ confirm, canSwitch, select })).toBe(true);
    expect(select).toHaveBeenCalledOnce();
  });
});
