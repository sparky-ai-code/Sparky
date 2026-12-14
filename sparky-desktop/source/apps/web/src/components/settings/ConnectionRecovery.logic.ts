import type {
  ConnectionTarget,
  NetworkStatus,
  SupervisorConnectionState,
} from "@sparky/client-runtime/connection";
import type { EnvironmentShellState } from "@sparky/client-runtime/state/shell";
import * as Option from "effect/Option";
import { desktopLocalBackendId } from "../../connection/desktopLocal";

function routeName(target: ConnectionTarget): string {
  switch (target._tag) {
    case "PrimaryConnectionTarget":
      return "Primary";
    case "RelayConnectionTarget":
      return "Relay";
    case "SshConnectionTarget":
      return "SSH";
    case "BearerConnectionTarget": {
      const backend = desktopLocalBackendId(target);
      if (backend === null) return "Direct";
      return backend.startsWith("wsl:") ? "Local WSL" : "Local backend";
    }
  }
}

function failureSummary(state: SupervisorConnectionState, route: string): string {
  // Neither remote error text nor connection URLs belong in settings.
  switch (state.lastFailure?.reason) {
    case "authentication":
      return "Sign in again, then retry this connection.";
    case "permission":
      return "Access denied. Check your permissions before retrying.";
    case "configuration":
      return "Check this connection’s configuration before retrying.";
    case "unsupported":
      return "This connection is not supported on this device.";
    case "relay-unavailable":
      return "Relay unavailable. The remote computer’s status is unknown.";
    case "network":
      return "Network error. The remote computer’s status is unknown.";
  }
  switch (state.observations?.failure?.stage) {
    case "preparing":
      return `${route} setup failed. No server response was confirmed for this attempt.`;
    case "opening":
      return "Could not open the connection. Server status unknown.";
    case "synchronizing":
      return "Waiting for the first server response failed. Task status unknown.";
    case "connected":
      return "Lost contact with the server. Task status unknown.";
    default:
      return "Connection failed. Task status unknown.";
  }
}

export function presentConnectionRecovery(
  target: ConnectionTarget,
  state: SupervisorConnectionState,
  network: NetworkStatus,
  shell: EnvironmentShellState,
) {
  const route = routeName(target);
  const saved = target._tag !== "PrimaryConnectionTarget" && desktopLocalBackendId(target) === null;
  const paused = saved && target.paused === true;
  const offline = network === "offline" || state.phase === "offline";
  const syncError = Option.isSome(shell.error);
  const blocked = state.phase === "blocked" || state.phase === "backoff";
  const observations = state.observations;
  const snapshotAt = Option.isSome(shell.snapshot)
    ? Date.parse(shell.snapshot.value.updatedAt)
    : NaN;
  const details = [
    {
      label: "Device network",
      value:
        network === "unknown"
          ? "Unknown"
          : network === "online"
            ? "Reports online"
            : "Reports offline",
      at: state.network === network ? observations?.networkObservedAt : null,
    },
    {
      label: route + " setup",
      value: observations?.preparedAt != null ? "Last prepared" : "Unconfirmed",
      at: observations?.preparedAt,
    },
    {
      label: "Server",
      value:
        observations?.serverRespondedAt != null
          ? "Last confirmed response"
          : "No confirmed response",
      at: observations?.serverRespondedAt,
    },
    {
      label: "Thread list",
      value:
        paused || offline || state.phase !== "connected"
          ? Number.isFinite(snapshotAt)
            ? "Cached snapshot"
            : "Unknown"
          : syncError
            ? "Sync interrupted"
            : shell.status === "live"
              ? "Live snapshot"
              : shell.status === "cached"
                ? "Cached snapshot"
                : shell.status === "synchronizing"
                  ? "Syncing"
                  : "Unknown",
      at: Number.isFinite(snapshotAt) ? snapshotAt : null,
    },
  ];

  let summary: string;
  if (paused) summary = "Paused on this device. No automatic retries or live updates.";
  else if (offline) summary = "Waiting for this device’s network. Task status unknown.";
  else if (blocked) summary = failureSummary(state, route);
  else if (state.phase === "connected") {
    summary = syncError ? "Server connected. Thread list sync interrupted." : "Connected";
  } else if (state.phase === "connecting") {
    summary = state.attempt > 1 ? "Retrying connection…" : "Connecting…";
  } else summary = "Not connected";

  return {
    route,
    saved,
    paused,
    summary,
    details,
    canRetry: !paused && !offline && (blocked || (state.phase === "connected" && syncError)),
    retryAt: !paused && !offline && state.phase === "backoff" ? state.retryAt : null,
    failedAt: !paused && blocked ? observations?.failure?.at : null,
  };
}

export function forgetConnectionPrompt(target: ConnectionTarget): string {
  return [
    `Forget “${target.label}” on this device?`,
    "This removes its saved connection, local credentials, cached threads and unsent drafts. Save any draft you need first. You may need to pair again.",
    target._tag === "SshConnectionTarget"
      ? "This also disconnects the managed SSH link. Work that depends on it may be interrupted."
      : null,
    "Cancel to keep your pairing and drafts. Pausing stops retries without deleting them.",
  ]
    .filter(Boolean)
    .join("\n\n");
}
