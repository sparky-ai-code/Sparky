import {
  AVAILABLE_CONNECTION_STATE,
  BearerConnectionTarget,
  ConnectionBlockedError,
  ConnectionTransientError,
  PrimaryConnectionTarget,
  RelayConnectionTarget,
  SshConnectionTarget,
  type SupervisorConnectionState,
} from "@sparky/client-runtime/connection";
import type { EnvironmentShellState } from "@sparky/client-runtime/state/shell";
import { EnvironmentId } from "@sparky/contracts";
import * as Option from "effect/Option";
import { renderToStaticMarkup } from "react-dom/server";
import { ConnectionRecoveryRow } from "./ConnectionRecoveryRow";
import { describe, expect, it } from "vite-plus/test";
import { desktopLocalConnectionId } from "../../connection/desktopLocal";
import { forgetConnectionPrompt, presentConnectionRecovery } from "./ConnectionRecovery.logic";

const relay = new RelayConnectionTarget({
  environmentId: EnvironmentId.make("relay"),
  label: "Studio",
});
const ssh = new SshConnectionTarget({
  environmentId: EnvironmentId.make("ssh"),
  label: "Server",
  connectionId: "ssh-id",
});
const shell: EnvironmentShellState = {
  snapshot: Option.some({
    snapshotSequence: 1,
    projects: [],
    threads: [],
    updatedAt: "2025-09-01T13:54:00Z",
  }),
  error: Option.none(),
  status: "live",
};
const backingOff: SupervisorConnectionState = {
  ...AVAILABLE_CONNECTION_STATE,
  desired: true,
  network: "online",
  phase: "backoff",
  attempt: 3,
  retryAt: 5000,
  lastFailure: new ConnectionTransientError({
    reason: "relay-unavailable",
    detail: "Sensitive transport details",
    traceId: "private-id",
  }),
  observations: {
    networkObservedAt: 1000,
    preparedAt: 100,
    serverRespondedAt: 200,
    failure: { stage: "connected", at: 1000 },
  },
};

describe("Connection recovery in settings", () => {
  it("renders distinct retry, pause and forget controls with a dated next attempt", () => {
    const view = presentConnectionRecovery(relay, backingOff, "online", shell);
    const html = renderToStaticMarkup(
      <ConnectionRecoveryRow
        label={relay.label}
        view={view}
        busy={false}
        error={null}
        onAction={() => {}}
      />,
    );
    expect(html).toContain("Retry now: Studio");
    expect(html).toContain("Pause connection: Studio");
    expect(html).toContain("Forget connection: Studio");
    expect(html).toContain("Next retry");
    expect(html).toContain(new Date(5000).toISOString());
    expect(html).not.toMatch(/Sensitive|private-id/);
  });

  it("renders resume instead of a bypassing retry on a paused saved target", () => {
    const view = presentConnectionRecovery(
      new RelayConnectionTarget({ ...relay, paused: true }),
      backingOff,
      "online",
      shell,
    );
    const html = renderToStaticMarkup(
      <ConnectionRecoveryRow
        label={relay.label}
        view={view}
        busy={false}
        error={null}
        onAction={() => {}}
      />,
    );
    expect(html).toContain("Resume connection: Studio");
    expect(html).toContain("Forget connection: Studio");
    expect(html).not.toContain("Retry now");
    expect(html).not.toContain("Next retry");
  });

  it("distinguishes relay loss from a dead host and labels previously live threads as cached", () => {
    const view = presentConnectionRecovery(relay, backingOff, "online", shell);
    expect(view).toMatchObject({
      saved: true,
      route: "Relay",
      retryAt: 5000,
      failedAt: 1000,
      canRetry: true,
    });
    expect(view.summary).toContain("status is unknown");
    expect(view.details).toEqual([
      { label: "Device network", value: "Reports online", at: 1000 },
      { label: "Relay setup", value: "Last prepared", at: 100 },
      { label: "Server", value: "Last confirmed response", at: 200 },
      { label: "Thread list", value: "Cached snapshot", at: Date.parse("2025-09-01T13:54:00Z") },
    ]);
    expect(JSON.stringify(view)).not.toMatch(/Sensitive|private-id/);
  });

  it("does not imply a server is down or show an old retry when this device is offline", () => {
    const view = presentConnectionRecovery(relay, backingOff, "offline", shell);
    expect(view.summary).toContain("this device");
    expect(view.canRetry).toBe(false);
    expect(view.retryAt).toBeNull();
    expect(view.details[0]).toMatchObject({ value: "Reports offline", at: null });
  });

  it("pausing wins over stale retry timers and suppresses live status", () => {
    const paused = new RelayConnectionTarget({ ...relay, paused: true });
    const view = presentConnectionRecovery(paused, backingOff, "online", shell);
    expect(view).toMatchObject({
      paused: true,
      saved: true,
      retryAt: null,
      canRetry: false,
      failedAt: null,
    });
    expect(view.details[3]?.value).toBe("Cached snapshot");
    expect(view.summary).toContain("Paused");
  });

  it("recommends sign-in after an authentication block without echoing credentials", () => {
    const view = presentConnectionRecovery(
      ssh,
      {
        ...backingOff,
        phase: "blocked",
        lastFailure: new ConnectionBlockedError({
          reason: "authentication",
          detail: "secret-token",
        }),
      },
      "online",
      shell,
    );
    expect(view.summary).toContain("Sign in again");
    expect(JSON.stringify(view)).not.toContain("secret-token");
    expect(view.retryAt).toBeNull();
    expect(view.canRetry).toBe(true);
  });

  it("keeps platform-managed WSL distinct from the primary even when labels match", () => {
    const primary = new PrimaryConnectionTarget({
      environmentId: EnvironmentId.make("primary"),
      label: "Desktop",
      httpBaseUrl: "http://localhost",
      wsBaseUrl: "ws://localhost",
    });
    const wsl = new BearerConnectionTarget({
      environmentId: EnvironmentId.make("secondary"),
      label: primary.label,
      connectionId: desktopLocalConnectionId("wsl:Ubuntu"),
    });
    const lost: SupervisorConnectionState = {
      ...backingOff,
      lastFailure: new ConnectionTransientError({
        reason: "endpoint-unavailable",
        detail: "Test failure",
      }),
      observations: {
        networkObservedAt: 1000,
        preparedAt: null,
        serverRespondedAt: null,
        failure: { stage: "preparing", at: 1000 },
      },
    };
    const host = presentConnectionRecovery(
      primary,
      { ...AVAILABLE_CONNECTION_STATE, phase: "connected" },
      "online",
      shell,
    );
    const secondary = presentConnectionRecovery(wsl, lost, "online", shell);
    expect(host).toMatchObject({
      saved: false,
      route: "Primary",
      summary: "Connected",
      canRetry: false,
    });
    expect(secondary).toMatchObject({ saved: false, route: "Local WSL", canRetry: true });
    expect(secondary.summary).toContain("Local WSL setup failed");
    expect(secondary.details[2]?.value).toBe("No confirmed response");
  });

  it("reports interrupted thread-list sync separately from a connected server and clears after recovery", () => {
    const ready: SupervisorConnectionState = { ...AVAILABLE_CONNECTION_STATE, phase: "connected" };
    const interrupted = presentConnectionRecovery(ssh, ready, "online", {
      ...shell,
      error: Option.some("sync lost"),
    });
    expect(interrupted.summary).toContain("Server connected");
    expect(interrupted.details[3]?.value).toBe("Sync interrupted");
    expect(interrupted.canRetry).toBe(true);
    const restored = presentConnectionRecovery(ssh, ready, "online", shell);
    expect(restored.details[3]?.value).toBe("Live snapshot");
    expect(restored.canRetry).toBe(false);
  });

  it("warns about unsent drafts and only warns about a managed tunnel for SSH", () => {
    const warning = forgetConnectionPrompt(ssh);
    expect(warning).toContain("unsent drafts");
    expect(warning).toContain("managed SSH link");
    expect(warning).toContain("without deleting");
    expect(forgetConnectionPrompt(relay)).not.toContain("SSH");
  });
});
