// @effect-diagnostics globalDate:off
import { describe, expect, it } from "vite-plus/test";
import {
  COMMANDER_SETTINGS,
  applyCommanderSettingChange,
  decideSettingChange,
  rollbackRequestFor,
  type SettingChangeRequest,
} from "./settingsActions.ts";
import { createFakeActivityLog, createFakeSettingsBackend } from "./testHarness.ts";

const NOW = new Date("2026-12-05T10:00:00.000Z");
const COMMANDER = "cmd-1";

function setup(seed?: Parameters<typeof createFakeSettingsBackend>[0]) {
  const backend = createFakeSettingsBackend(seed);
  const log = createFakeActivityLog();
  const deps = { backend, log, now: () => NOW };
  const apply = (request: Omit<SettingChangeRequest, "commanderId">) =>
    applyCommanderSettingChange({ ...request, commanderId: COMMANDER }, deps);
  return { backend, log, apply };
}

describe("settings allow-list", () => {
  it("has unique keys", () => {
    const keys = COMMANDER_SETTINGS.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("never allow-lists a secret-looking path", () => {
    for (const setting of COMMANDER_SETTINGS) {
      expect(setting.path.join(".")).not.toMatch(
        /token|secret|passw|api[-_]?key|credential|auth|environment|cookie|session/i,
      );
    }
  });

  it("includes the appearance and layout settings the spec requires", () => {
    const keys = new Set(COMMANDER_SETTINGS.map((s) => s.key));
    expect(keys.has("appearance.theme")).toBe(true);
    expect(keys.has("client.sidebarLayout")).toBe(true);
  });
});

describe("applying a Commander settings change", () => {
  it("applies an allowed change, records the previous value, and logs it", async () => {
    const { backend, log, apply } = setup({ appearance: { theme: "default" } });
    const outcome = await apply({ key: "appearance.theme", value: "ocean" });

    expect(outcome.status).toBe("applied");
    expect(backend.documents.appearance.theme).toBe("ocean");
    expect(log.entries).toHaveLength(1);
    expect(log.entries[0]).toMatchObject({
      type: "settings.change",
      commanderId: COMMANDER,
      key: "appearance.theme",
      previous: "default",
      next: "ocean",
      at: NOW.toISOString(),
    });
  });

  it("can change nested provider configuration", async () => {
    const { backend, apply } = setup({ server: { providers: { codex: { enabled: true } } } });
    const outcome = await apply({ key: "server.providers.codex.enabled", value: false });
    expect(outcome.status).toBe("applied");
    expect(backend.documents.server).toEqual({ providers: { codex: { enabled: false } } });
  });

  it("rolls back a change from its log entry", async () => {
    const { backend, log, apply } = setup({ client: { sidebarLayout: "horizontal" } });
    await apply({ key: "client.sidebarLayout", value: "vertical" });
    const entry = log.entries[0]!;
    const rollback = rollbackRequestFor(entry, COMMANDER);
    const outcome = await applyCommanderSettingChange(rollback, {
      backend,
      log,
      now: () => NOW,
    });
    expect(outcome.status).toBe("applied");
    expect(backend.documents.client.sidebarLayout).toBe("horizontal");
  });

  it("does not write anything for a secret key; reports that it is waiting", async () => {
    const { backend, log, apply } = setup();
    const outcome = await apply({ key: "server.mcpServers.0.authorizationToken", value: "abc" });
    expect(outcome).toMatchObject({ status: "needs-user", reason: "settings-secret" });
    expect(backend.writes).toHaveLength(0);
    expect(log.entries).toHaveLength(0);
  });

  it("holds settings that send data outside the machine for the user", async () => {
    const { backend, apply } = setup();
    const outcome = await apply({
      key: "server.observability.otlpTracesUrl",
      value: "https://example.com/otlp",
    });
    expect(outcome).toMatchObject({ status: "needs-user", reason: "settings-outside-machine" });
    expect(backend.writes).toHaveLength(0);
  });

  it("holds safety-gate settings for the user", async () => {
    const { backend, apply } = setup();
    const outcome = await apply({ key: "client.confirmThreadDelete", value: false });
    expect(outcome).toMatchObject({ status: "needs-user", reason: "settings-safety" });
    expect(backend.writes).toHaveLength(0);
  });

  it("rejects a key that is not on the allow-list", async () => {
    const { backend, apply } = setup();
    const outcome = await apply({ key: "server.somethingNew", value: 1 });
    expect(outcome.status).toBe("rejected");
    expect(backend.writes).toHaveLength(0);
  });

  it("rejects a value that fails validation", async () => {
    const { backend, apply } = setup();
    const outcome = await apply({ key: "appearance.hoverStyle", value: "loud" });
    expect(outcome.status).toBe("rejected");
    expect(backend.writes).toHaveLength(0);
  });

  it("holds numeric changes unless the user named the setting", async () => {
    const { backend, apply } = setup();
    const unnamed = await apply({ key: "client.sidebarThreadPreviewCount", value: 6 });
    expect(unnamed).toMatchObject({ status: "needs-user", reason: "settings-numeric-unnamed" });
    expect(backend.writes).toHaveLength(0);

    const named = await apply({
      key: "client.sidebarThreadPreviewCount",
      value: 6,
      userNamedSetting: true,
    });
    expect(named.status).toBe("applied");
  });

  it("reverts the write when the activity log fails, so no change goes unlogged", async () => {
    const { backend, log, apply } = setup({ appearance: { theme: "default" } });
    log.failAppendWith = new Error("disk full");
    const outcome = await apply({ key: "appearance.theme", value: "rose" });
    expect(outcome.status).toBe("failed");
    expect(backend.documents.appearance.theme).toBe("default");
    expect(log.entries).toHaveLength(0);
  });

  it("reports a failed write without throwing", async () => {
    const { backend, apply } = setup();
    backend.failWritesWith = new Error("read-only");
    const outcome = await apply({ key: "appearance.compact", value: true });
    expect(outcome).toMatchObject({ status: "failed", message: "read-only" });
  });
});

describe("decideSettingChange", () => {
  it("runs an allowed non-gated change on its own", () => {
    expect(
      decideSettingChange({ key: "appearance.compact", value: true, commanderId: COMMANDER }),
    ).toEqual({
      kind: "autonomous",
    });
  });
});
