import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";
import { Tool } from "effect/unstable/ai";

import {
  HeartbeatClearTool,
  HeartbeatListTool,
  HeartbeatSetTool,
  HeartbeatTools,
} from "./tools.ts";

const decodeSet = Schema.decodeUnknownSync(HeartbeatSetTool.parametersSchema);

describe("heartbeat MCP tool contract", () => {
  it("exposes set, clear, and list under the documented names", () => {
    expect(HeartbeatTools.map((tool) => tool.name)).toEqual([
      "heartbeat_set",
      "heartbeat_clear",
      "heartbeat_list",
    ]);
  });

  it("accepts delays at the 60 and 3600 second bounds", () => {
    expect(decodeSet({ delaySeconds: 60, prompt: "check the build" }).delaySeconds).toBe(60);
    expect(decodeSet({ delaySeconds: 3600, prompt: "check the build" }).delaySeconds).toBe(3600);
  });

  it("rejects delays outside 60 through 3600 and non-integer delays", () => {
    expect(() => decodeSet({ delaySeconds: 59, prompt: "x" })).toThrow();
    expect(() => decodeSet({ delaySeconds: 3601, prompt: "x" })).toThrow();
    expect(() => decodeSet({ delaySeconds: 90.5, prompt: "x" })).toThrow();
    expect(() => decodeSet({ delaySeconds: 0, prompt: "x" })).toThrow();
  });

  it("requires a prompt with non-whitespace text", () => {
    expect(() => decodeSet({ delaySeconds: 60, prompt: "   " })).toThrow();
    expect(() => decodeSet({ delaySeconds: 60 })).toThrow();
  });

  it("makes recurring optional so a set call is one-shot by default", () => {
    const input = decodeSet({ delaySeconds: 120, prompt: "check the review" });
    expect(input.recurring ?? false).toBe(false);
    expect(decodeSet({ delaySeconds: 120, prompt: "x", recurring: true }).recurring).toBe(true);
  });

  it("takes no thread id, so a call can only schedule the caller's own thread", () => {
    for (const tool of [HeartbeatSetTool, HeartbeatClearTool, HeartbeatListTool]) {
      const schema = Tool.getJsonSchema(tool) as {
        readonly properties?: Record<string, unknown>;
      };
      expect(Object.keys(schema.properties ?? {})).not.toContain("threadId");
    }
  });

  it("serialises every heartbeat tool schema as a top-level object", () => {
    for (const tool of HeartbeatTools) {
      const schema = Tool.getJsonSchema(tool) as { readonly type?: unknown };
      expect(schema.type, `schema of ${tool.name}`).toBe("object");
      expect(() => JSON.stringify(schema), `serialising ${tool.name}`).not.toThrow();
    }
  });

  it("tells the model the bounds and that the call targets its own thread", () => {
    const description = Tool.getDescription(HeartbeatSetTool);
    expect(description).toContain("60 to 3600");
    expect(description).toContain("this thread");
    expect(description).toContain("only when the thread is idle");
  });
});
