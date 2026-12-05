/**
 * Autonomy rules for Commanders (spec section 4 and section 5).
 *
 * Decides, for one requested action, whether the Commander may act on its own
 * or must ask the user first. Pure: no I/O, no clock, no provider. Callers
 * (settings actions, the trigger runner, the memory scheduler) ask here before
 * doing the work, and fail closed: anything not listed as autonomous is gated.
 *
 * @module commander/autonomy
 */

/** Actions a Commander takes on its own (spec section 4). */
export const AUTONOMOUS_ACTION_KINDS = [
  "trigger.manage", // create, change, and delete triggers
  "command.run", // run commands and scheduled work
  "settings.change", // change Settings-screen values; see settingsActions.ts for per-key gates
  "memory.write", // write its own memory file
  "memory.reorganize", // reorganize its own memory file
  "retry.silent", // silently retry a triggered thread
  "activity.log", // sort output into the activity log
] as const;

/** Actions that always need the user first (spec section 5). */
export const USER_GATED_ACTION_KINDS = [
  "project.create", // adds a folder to the machine
  "secret.write", // enters or changes an API key or credentials
  "payment", // any payment
  "data.delete", // deleting data
  "external.send", // sending anything outside the machine
  "elevated.command", // admin or elevated commands
] as const;

export type AutonomousActionKind = (typeof AUTONOMOUS_ACTION_KINDS)[number];
export type UserGatedActionKind = (typeof USER_GATED_ACTION_KINDS)[number];

/**
 * Promoting a thread to a Commander. Autonomous only when the Commander created
 * the thread itself; a thread the user started always needs the user first.
 */
export const PROMOTE_THREAD_KIND = "thread.promote" as const;

export type CommanderActionKind =
  | AutonomousActionKind
  | UserGatedActionKind
  | typeof PROMOTE_THREAD_KIND;

/**
 * Why the Commander must stop and ask. The settings-specific reasons come from
 * `settingsActions.ts` and reuse this type so the UI handles one list.
 */
export type UserGateReason =
  | UserGatedActionKind
  | "promote-user-thread"
  | "settings-secret"
  | "settings-outside-machine"
  | "settings-safety"
  | "settings-numeric-unnamed";

export type CommanderDecision =
  | { readonly kind: "autonomous" }
  | { readonly kind: "ask-user"; readonly reason: UserGateReason; readonly message: string };

export interface CommanderActionRequest {
  readonly kind: CommanderActionKind;
  /**
   * For `thread.promote` only: true when the Commander itself created the thread.
   * Missing or false is treated as a user-started thread (fails closed).
   */
  readonly threadCreatedByCommander?: boolean;
}

const USER_GATE_MESSAGES: Record<UserGateReason, string> = {
  "project.create": "Creating a project adds a folder to this machine. Waiting for your approval.",
  "secret.write": "This needs a secret (such as an API key). Waiting for you to enter it.",
  payment: "Payments need your approval.",
  "data.delete": "Deleting data needs your approval.",
  "external.send": "Sending data outside this machine needs your approval.",
  "elevated.command": "Admin or elevated commands need your approval.",
  "promote-user-thread": "Only threads the Commander created can be promoted without asking.",
  "settings-secret": "This setting holds a secret. Waiting for you to enter it.",
  "settings-outside-machine":
    "This setting sends data outside this machine. Waiting for your approval.",
  "settings-safety": "This setting changes a safety or permission gate. Waiting for your approval.",
  "settings-numeric-unnamed":
    "Numeric settings change only when you name the setting directly. Waiting for your instruction.",
};

export function userGateMessage(reason: UserGateReason): string {
  return USER_GATE_MESSAGES[reason];
}

const AUTONOMOUS_SET: ReadonlySet<string> = new Set(AUTONOMOUS_ACTION_KINDS);

/** Decide whether a single action runs on its own or waits for the user. */
export function decideCommanderAction(request: CommanderActionRequest): CommanderDecision {
  if (request.kind === PROMOTE_THREAD_KIND) {
    if (request.threadCreatedByCommander === true) {
      return { kind: "autonomous" };
    }
    return askUser("promote-user-thread");
  }
  if (AUTONOMOUS_SET.has(request.kind)) {
    return { kind: "autonomous" };
  }
  // Only the user-gated kinds remain. Anything unknown also lands here.
  return askUser(request.kind as UserGatedActionKind);
}

/** Helper for callers that build a gate from a reason (settings and others). */
export function askUser(reason: UserGateReason): CommanderDecision {
  return { kind: "ask-user", reason, message: userGateMessage(reason) };
}
