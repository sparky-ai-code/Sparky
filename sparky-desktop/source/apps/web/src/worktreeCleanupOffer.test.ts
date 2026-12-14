import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { VcsInspectWorktreeResult } from "@sparky/contracts";
import { offerWorktreeCleanup } from "./worktreeCleanupOffer";
import type { StackedThreadToastOptions } from "./components/ui/toastHelpers";

const notices = vi.hoisted(() => [] as StackedThreadToastOptions[]);
vi.mock("./components/ui/toast", () => ({
  stackedThreadToast: (options: StackedThreadToastOptions) => options,
  toastManager: {
    add: (options: StackedThreadToastOptions) => notices.push(options),
    close: vi.fn(),
  },
}));

const clean: VcsInspectWorktreeResult = {
  refName: "fix",
  head: "a".repeat(40),
  staged: 0,
  unstaged: 0,
  untracked: 0,
  ignored: 0,
  conflicts: 0,
  upstream: null,
  ahead: null,
  blocked: null,
};

function makeOffer() {
  return {
    path: "/tmp/project/fix",
    inUse: vi.fn(() => false),
    inspect: vi.fn(async () => clean),
    confirm: vi.fn(async (_message: string) => true),
    remove: vi.fn(async () => {}),
    restore: vi.fn(async () => {}),
  };
}

async function clickAction() {
  const click = notices.at(-1)?.actionProps?.onClick;
  if (!click) throw new Error("Expected a worktree action");
  await click({} as Parameters<typeof click>[0]);
}

describe("Worktree cleanup offer", () => {
  beforeEach(() => {
    notices.length = 0;
  });

  it("keeps the folder without asking for deletion on thread removal", async () => {
    const offer = makeOffer();
    await offerWorktreeCleanup(offer);
    expect(notices[0]?.title).toContain("Worktree kept");
    expect(notices[0]?.description).toContain("Unpushed count unknown");
    expect(offer.confirm).not.toHaveBeenCalled();
    expect(offer.remove).not.toHaveBeenCalled();
  });

  it("does not offer cleanup for unverifiable or locally modified trees", async () => {
    const offer = makeOffer();
    offer.inspect.mockRejectedValueOnce(new Error("offline"));
    await offerWorktreeCleanup(offer);
    offer.inspect.mockResolvedValueOnce({
      ...clean,
      ignored: 1,
      staged: 2,
      upstream: "origin/main",
      ahead: 3,
    });
    await offerWorktreeCleanup(offer);
    expect(notices).toHaveLength(2);
    expect(notices[1]?.description).toContain("2 staged");
    expect(notices[1]?.description).toContain("3 ahead of origin/main (last known)");
    expect(notices.every((notice) => !notice.actionProps)).toBe(true);
    expect(offer.remove).not.toHaveBeenCalled();
  });

  it("cancels cleanup if a live draft appears during confirmation", async () => {
    const offer = makeOffer();
    offer.confirm.mockImplementation(async () => {
      offer.inUse.mockReturnValue(true);
      return true;
    });
    await offerWorktreeCleanup(offer);
    await clickAction();
    expect(offer.remove).not.toHaveBeenCalled();
    expect(notices.at(-1)?.description).toContain("draft");
  });

  it("requires explicit approval and offers undo tied to the inspected revision", async () => {
    const offer = makeOffer();
    offer.confirm.mockResolvedValueOnce(false);
    await offerWorktreeCleanup(offer);
    await clickAction();
    expect(offer.remove).not.toHaveBeenCalled();
    await offerWorktreeCleanup(offer);
    await clickAction();
    expect(offer.confirm).toHaveBeenCalledWith(expect.stringContaining(offer.path));
    expect(offer.remove).toHaveBeenCalledWith({ refName: clean.refName, head: clean.head });
    await clickAction();
    expect(offer.restore).toHaveBeenCalledWith({ refName: clean.refName, head: clean.head });
    expect(notices.at(-1)?.title).toBe("Worktree restored");
  });
});
