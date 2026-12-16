import { scopedThreadKey } from "@sparky/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";
import { quietCompletionKey, silenceFocusedCompletion } from "./focusedCompletion";

const ref = { environmentId: EnvironmentId.make("home"), threadId: ThreadId.make("A") };
const other = { ...ref, threadId: ThreadId.make("B") };
const focused = {
  enabled: true,
  ref,
  current: { kind: "server" as const, threadRef: ref },
  viewedThreadKey: scopedThreadKey(ref),
  focused: true,
  visible: true,
  covered: false,
};

describe("Background chat completion preference", () => {
  it("silences only the exact focused chat at delivery and lets delayed replies follow a tab switch", () => {
    expect(silenceFocusedCompletion(focused)).toBe(true);
    expect(silenceFocusedCompletion({ ...focused, ref: other })).toBe(false);
    const switched = {
      ...focused,
      current: { kind: "server" as const, threadRef: other },
      viewedThreadKey: scopedThreadKey(other),
    };
    expect(silenceFocusedCompletion(switched)).toBe(false);
    expect(silenceFocusedCompletion({ ...switched, ref: other })).toBe(true);
    expect(silenceFocusedCompletion({ ...focused, focused: false })).toBe(false);
    expect(silenceFocusedCompletion({ ...focused, enabled: false })).toBe(false);
  });

  it("leaves banners enabled for hidden tabs, retained chats, covered chats and same-ID remotes", () => {
    expect(silenceFocusedCompletion({ ...focused, visible: false })).toBe(false);
    expect(silenceFocusedCompletion({ ...focused, current: null })).toBe(false);
    expect(silenceFocusedCompletion({ ...focused, covered: true })).toBe(false);
    expect(silenceFocusedCompletion({ ...focused, viewedThreadKey: null })).toBe(false);
    const remote = { ...ref, environmentId: EnvironmentId.make("office") };
    expect(
      silenceFocusedCompletion({
        ...focused,
        current: { kind: "server", threadRef: remote },
      }),
    ).toBe(false);
    expect(quietCompletionKey(null)).not.toBe(quietCompletionKey("local"));
    expect(quietCompletionKey("user1")).not.toBe(quietCompletionKey("user2"));
  });
});
