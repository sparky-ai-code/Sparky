import { expect, it } from "@effect/vitest";
import * as Context from "effect/Context";
import { Tool } from "effect/unstable/ai";

import { PreviewToolkit } from "./tools.ts";

const schemaHasDescription = (schema: unknown): boolean => {
  if (!schema || typeof schema !== "object") return false;
  const record = schema as Record<string, unknown>;
  if (typeof record.description === "string" && record.description.length > 0) return true;
  return [record.anyOf, record.oneOf, record.allOf]
    .filter(Array.isArray)
    .some((members) => members.some(schemaHasDescription));
};

it("exports provider-compatible object schemas with described parameters", () => {
  for (const tool of Object.values(PreviewToolkit.tools)) {
    const schema = Tool.getJsonSchema(tool) as {
      readonly type?: unknown;
      readonly properties?: Readonly<Record<string, unknown>>;
      readonly anyOf?: unknown;
      readonly oneOf?: unknown;
    };
    expect(
      tool.description?.length ?? 0,
      `${tool.name} should have a useful description`,
    ).toBeGreaterThan(40);
    expect(schema.type, `${tool.name} must export a top-level object schema`).toBe("object");
    expect(schema.anyOf, `${tool.name} must not export a root anyOf`).toBeUndefined();
    expect(schema.oneOf, `${tool.name} must not export a root oneOf`).toBeUndefined();
    expect(
      schema.properties?.tabId,
      `${tool.name} must allow an explicit collaborative browser tab target`,
    ).toBeDefined();
    expect(
      schema.properties?.timeoutMs,
      `${tool.name} must accept a timeoutMs bound`,
    ).toBeDefined();
    for (const [field, fieldSchema] of Object.entries(schema.properties ?? {})) {
      expect(
        schemaHasDescription(fieldSchema),
        `${tool.name}.${field} should explain what data the agent must pass`,
      ).toBe(true);
    }
  }
});

it("applies one annotation policy to every browser tool", () => {
  const observeTools = new Set(["preview_status", "preview_snapshot", "preview_wait_for"]);
  const interactTools = new Set([
    "preview_click",
    "preview_type",
    "preview_press",
    "preview_evaluate",
  ]);
  for (const tool of Object.values(PreviewToolkit.tools)) {
    const get = <A>(key: Context.Key<never, A>) => Context.get(tool.annotations, key);
    expect(get(Tool.OpenWorld), `${tool.name} openWorld`).toBe(true);
    expect(get(Tool.Readonly), `${tool.name} readonly`).toBe(observeTools.has(tool.name));
    expect(get(Tool.Destructive), `${tool.name} destructive`).toBe(interactTools.has(tool.name));
    expect(get(Tool.Idempotent), `${tool.name} idempotent`).toBe(
      observeTools.has(tool.name) || tool.name === "preview_resize",
    );
  }
});
