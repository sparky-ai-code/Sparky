import { describe, expect, it } from "vite-plus/test";

import { runTriggerWiring } from "./triggerWiring.ts";

describe("runTriggerWiring", () => {
  it("registers hooks, skips a failing event, and keeps consuming", async () => {
    const handled: string[] = [];
    const registered: unknown[] = [];
    const errors: Array<[string, string]> = [];
    const engine = {
      hooks: { stopAutomation: () => undefined },
      handleOrchestrationEvent: async (event: { id: string }) => {
        if (event.id === "bad") throw new Error("boom");
        handled.push(event.id);
      },
    };
    async function* events() {
      yield { id: "a" };
      yield { id: "bad" };
      yield { id: "c" };
    }

    await runTriggerWiring({
      // The test engine only implements the fields the loop uses.
      engine: engine as never,
      events: events() as never,
      registerHooks: (hooks) => {
        registered.push(hooks);
      },
      onError: (cause, event) => {
        errors.push([(cause as Error).message, (event as unknown as { id: string }).id]);
      },
    });

    expect(registered).toHaveLength(1);
    expect(handled).toEqual(["a", "c"]);
    expect(errors).toEqual([["boom", "bad"]]);
  });
});
