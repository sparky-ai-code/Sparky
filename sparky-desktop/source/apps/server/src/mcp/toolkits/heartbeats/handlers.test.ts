import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";
import { Tool } from "effect/unstable/ai";

import { HeartbeatClearTool, HeartbeatListTool, HeartbeatSetTool, HeartbeatTools } from "./tools.ts";

const decodeSet = Schema.decodeUnknownSync(HeartbeatSetTool.parametersSchema);

describe("heartbeat MCP tool contract", () => {
  it("exposes set, clear, and list under the documented names", () => {
    expect(HeartbeatTools.map((tool) => tool.name)).toEqual([
      "heartbeat_set",
      "heartbeat_clear",
      "heartbeat_list",
    ]);
  });

  it("accepts the 60 and 3600 second bounds and rejects values outside them", () => {
    expect(decodeSet({ delaySeconds: 60, prompt: "check" }).delaySeconds).toBe(60);
    expect(decodeSet({ delaySeconds: 3600, prompt: "check" }).delaySeconds).toBe(3600);
    for (const delaySeconds of [0, 59, 3601, 90.5]) {
      expect(() => decodeSet({ delaySeconds, prompt: "x" })).toThrow();
    }
  });

  it("requires a non-blank prompt and makes recurring optional", () => {
    expect(() => decodeSet({ delaySeconds: 60, prompt: "   " })).toThrow();
    expect(() => decodeSet({ delaySeconds: 60 })).toThrow();
    expect(decodeSet({ delaySeconds: 120, prompt: "x" }).recurring ?? false).toBe(false);
  });

  it("takes no thread id, so a call can only schedule the caller's own thread", () => {
    for (const tool of [HeartbeatSetTool, HeartbeatClearTool, HeartbeatListTool]) {
      const schema = Tool.getJsonSchema(tool) as { readonly type?: unknown; readonly properties?: object };
      expect(schema.type, `schema of ${tool.name}`).toBe("object");
      expect(Object.keys(schema.properties ?? {})).not.toContain("threadId");
    }
  });

  it("tells the model the bounds and that the call targets its own thread", () => {
    const description = Tool.getDescription(HeartbeatSetTool);
    expect(description).toContain("60 to 3600");
    expect(description).toContain("this thread");
  });
});
