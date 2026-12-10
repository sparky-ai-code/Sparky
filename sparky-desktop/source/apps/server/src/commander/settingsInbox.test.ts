// @effect-diagnostics globalDate:off
import { describe, expect, it } from "vite-plus/test";
import { createSettingsInbox } from "./settingsInbox.ts";
import { createFakeActivityLog, createFakeSettingsBackend } from "./testHarness.ts";

describe("settings inbox", () => {
  it("runs settings changes one at a time, each logged before the next reads", async () => {
    const backend = createFakeSettingsBackend({ appearance: { theme: "default", compact: false } });
    const log = createFakeActivityLog();
    const inbox = createSettingsInbox({ backend, log, now: () => new Date(0) });

    const [first, second] = await Promise.all([
      inbox.send({ key: "appearance.theme", value: "ocean", commanderId: "c" }),
      inbox.send({ key: "appearance.theme", value: "rose", commanderId: "c" }),
    ]);

    expect(first).toMatchObject({ status: "applied", previous: "default", next: "ocean" });
    // The second change sees the first one's result as its previous value.
    expect(second).toMatchObject({ status: "applied", previous: "ocean", next: "rose" });
    expect(log.entries.map((e) => e.previous)).toEqual(["default", "ocean"]);
  });

  it("keeps gated outcomes as normal results rather than rejections", async () => {
    const backend = createFakeSettingsBackend();
    const log = createFakeActivityLog();
    const inbox = createSettingsInbox({ backend, log, now: () => new Date(0) });
    await expect(
      inbox.send({ key: "server.mcpServers.0.authorizationToken", value: "x", commanderId: "c" }),
    ).resolves.toMatchObject({ status: "needs-user" });
  });
});
