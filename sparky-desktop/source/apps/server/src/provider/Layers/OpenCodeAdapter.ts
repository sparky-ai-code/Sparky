// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalDateInEffect:off
/**
 * OpenCode adapter. Each Sparky thread owns one `opencode acp` process that
 * speaks the Agent Client Protocol (see openCodeAcp.ts). ACP `session/update`
 * notifications become Sparky runtime events, and permission requests become
 * approval cards.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import {
  EventId,
  ProviderDriverKind,
  RuntimeItemId,
  RuntimeRequestId,
  TurnId,
  type ApprovalRequestId,
  type ProviderApprovalDecision,
  type ProviderInstanceId,
  type ProviderOptionDescriptor,
  type ProviderRuntimeEvent,
  type ProviderSession,
  type RequestOpenedPayload,
  type ThreadId,
} from "@sparky/contracts";
import { getProviderOptionStringSelectionValue } from "@sparky/shared/model";
import * as Effect from "effect/Effect";
import * as PubSub from "effect/PubSub";
import * as Stream from "effect/Stream";

import {
  ProviderAdapterRequestError,
  ProviderAdapterSessionNotFoundError,
  type ProviderAdapterError,
} from "../Errors.ts";
import * as McpProviderSession from "../../mcp/McpProviderSession.ts";
import { currentAuthSessionId } from "../ProviderExecutionContext.ts";
import type { ProviderAdapterShape, ProviderThreadSnapshot } from "../Services/ProviderAdapter.ts";
import { makeClaudeTextSegments } from "./ClaudeCodeAdapter.ts";
import {
  ACP_CLIENT_CAPABILITIES,
  ACP_PROTOCOL_VERSION,
  acpTextOf,
  startAcpProcess,
  type AcpProcess,
} from "./openCodeAcp.ts";

export const OPENCODE_DRIVER = ProviderDriverKind.make("opencode");

type RequestType = RequestOpenedPayload["requestType"];

/** One selectable option from an ACP config option (a model, for example). */
export interface AcpSelectValue {
  readonly value: string;
  readonly name: string;
}

export interface AcpConfigOption {
  readonly id: string;
  readonly category?: string;
  readonly name?: string;
  readonly currentValue?: string;
  readonly options?: ReadonlyArray<{
    readonly value?: string;
    readonly name?: string;
    readonly options?: ReadonlyArray<{ readonly value?: string; readonly name?: string }>;
  }>;
}

export interface AcpModes {
  readonly currentModeId?: string;
  readonly availableModes?: ReadonlyArray<{ readonly id: string; readonly name?: string }>;
}

/** ACP config category for the thinking level (`thought_level` in the ACP spec). */
export const ACP_THOUGHT_LEVEL_CATEGORY = "thought_level";
/** Config category Sparky uses for a context window choice. Applied only when the agent advertises it. */
export const ACP_CONTEXT_WINDOW_CATEGORY = "context_window";

/**
 * The config option for `category` and the value to set, when Sparky asked
 * for a value the session advertises. Returns undefined otherwise, so an
 * agent that does not offer the option is left alone.
 */
export function acpConfigChoice(
  configOptions: ReadonlyArray<AcpConfigOption> | undefined,
  category: string,
  wanted: string | undefined,
): { readonly configId: string; readonly value: string } | undefined {
  if (!wanted) return undefined;
  const option = configOptions?.find((entry) => entry.category === category);
  if (!option || option.currentValue === wanted) return undefined;
  if (!acpSelectValues(option).some((entry) => entry.value === wanted)) return undefined;
  return { configId: option.id, value: wanted };
}

export interface AcpSessionSetup {
  readonly sessionId: string;
  readonly configOptions?: ReadonlyArray<AcpConfigOption>;
  readonly modes?: AcpModes;
}

/** Result of `session/set_config_option`: the session's full config options after the change. */
export interface AcpSetConfigResult {
  readonly configOptions?: ReadonlyArray<AcpConfigOption>;
}

function acpSelectDescriptor(
  option: AcpConfigOption,
  id: string,
  label: string,
): ProviderOptionDescriptor | undefined {
  const values = acpSelectValues(option).filter((entry) => entry.value.trim().length > 0);
  if (values.length === 0) return undefined;
  const current = values.find((entry) => entry.value === option.currentValue);
  return {
    id,
    label,
    type: "select",
    options: values.map((entry) => ({
      id: entry.value,
      label: entry.name,
      ...(entry === current ? { isDefault: true } : {}),
    })),
    ...(current ? { currentValue: current.value } : {}),
  };
}

/**
 * The option descriptors a session's config options support: the thinking level
 * (`reasoningEffort`) and the context window (`contextWindow`), each only when the
 * session advertises it. Values are OpenCode's own, so a choice is sent back unchanged.
 */
export function acpOptionDescriptors(
  configOptions: ReadonlyArray<AcpConfigOption> | undefined,
): ProviderOptionDescriptor[] {
  const thinking = configOptions?.find((entry) => entry.category === ACP_THOUGHT_LEVEL_CATEGORY);
  const context = configOptions?.find((entry) => entry.category === ACP_CONTEXT_WINDOW_CATEGORY);
  const descriptors: ProviderOptionDescriptor[] = [];
  const reasoning = thinking && acpSelectDescriptor(thinking, "reasoningEffort", "Reasoning");
  if (reasoning) descriptors.push(reasoning);
  const window = context && acpSelectDescriptor(context, "contextWindow", "Context Window");
  if (window) descriptors.push(window);
  return descriptors;
}

/** Flattens a select option list, including grouped entries, into value/name pairs. */
export function acpSelectValues(option: AcpConfigOption | undefined): AcpSelectValue[] {
  const values: AcpSelectValue[] = [];
  for (const entry of option?.options ?? []) {
    if (typeof entry.value === "string") {
      values.push({ value: entry.value, name: entry.name ?? entry.value });
      continue;
    }
    for (const nested of entry.options ?? []) {
      if (typeof nested.value === "string") {
        values.push({ value: nested.value, name: nested.name ?? nested.value });
      }
    }
  }
  return values;
}

/**
 * The model id to send with `session/set_config_option`, or undefined when no switch
 * is needed. The id is sent exactly as OpenCode advertised it (for example
 * `opencode/big-pickle`), because that is the form OpenCode accepts. `confirmed` is the
 * model OpenCode last reported as applied to the session, not the model Sparky asked for.
 */
export function acpModelSwitchTarget(input: {
  readonly requested: string | undefined;
  readonly confirmed: string | undefined;
  readonly configId: string | undefined;
}): string | undefined {
  const requested = input.requested?.trim();
  if (!requested || !input.configId) return undefined;
  return requested === input.confirmed ? undefined : requested;
}

/** The model config option of an ACP session, with its id and selectable models. */
export function acpModelOption(
  configOptions: ReadonlyArray<AcpConfigOption> | undefined,
): { readonly configId: string; readonly models: AcpSelectValue[]; readonly current?: string } | undefined {
  const option = configOptions?.find((entry) => entry.category === "model");
  if (!option) return undefined;
  return {
    configId: option.id,
    models: acpSelectValues(option),
    ...(option.currentValue ? { current: option.currentValue } : {}),
  };
}

/** Maps an ACP tool-call kind to the approval type Sparky shows. */
export function acpRequestType(kind: string | undefined): RequestType {
  switch (kind) {
    case "execute":
      return "command_execution_approval";
    case "edit":
    case "delete":
    case "move":
      return "file_change_approval";
    case "read":
    case "search":
      return "file_read_approval";
    default:
      return "dynamic_tool_call";
  }
}

interface AcpPermissionOption {
  readonly optionId: string;
  readonly kind: string;
}

/** The ACP option id that answers a Sparky decision, or undefined for cancel. */
export function acpOptionIdFor(
  decision: ProviderApprovalDecision,
  options: ReadonlyArray<AcpPermissionOption>,
): string | undefined {
  const preference =
    decision === "accept"
      ? ["allow_once", "allow_always"]
      : decision === "acceptForSession"
        ? ["allow_always", "allow_once"]
        : decision === "decline"
          ? ["reject_once", "reject_always"]
          : [];
  for (const kind of preference) {
    const found = options.find((option) => option.kind === kind);
    if (found) return found.optionId;
  }
  return undefined;
}

/** The mode id for plan (or the build mode when `plan` is false). Undefined when OpenCode does not offer one. */
export function acpModeId(modes: AcpModes | undefined, plan: boolean): string | undefined {
  const available = modes?.availableModes ?? [];
  const match = available.find((mode) =>
    plan ? /plan/iu.test(mode.id) || /plan/iu.test(mode.name ?? "") : /build/iu.test(mode.id),
  );
  if (match) return match.id;
  return plan ? undefined : modes?.currentModeId;
}

/** A slash command OpenCode advertises, from an ACP `available_commands_update`. */
export interface AcpAdvertisedCommand {
  readonly name: string;
  readonly description?: string;
  readonly input?: { readonly hint: string };
}

/** Parses an ACP command list, skipping entries without a usable name. */
export function acpAdvertisedCommands(value: unknown): AcpAdvertisedCommand[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((command): AcpAdvertisedCommand[] => {
    if (!command || typeof command !== "object") return [];
    const entry = command as {
      name?: unknown;
      description?: unknown;
      input?: { hint?: unknown } | null;
    };
    if (typeof entry.name !== "string" || !entry.name.trim()) return [];
    return [
      {
        name: entry.name,
        ...(typeof entry.description === "string" ? { description: entry.description } : {}),
        ...(typeof entry.input?.hint === "string" ? { input: { hint: entry.input.hint } } : {}),
      },
    ];
  });
}

interface OpenCodeCursor {
  readonly acpSessionId: string;
  readonly threadId: ThreadId;
  readonly cwd: string;
}

export function readOpenCodeCursor(value: unknown, threadId: ThreadId, cwd: string): OpenCodeCursor {
  const cursor = value as Partial<OpenCodeCursor> | undefined;
  if (
    !cursor ||
    cursor.threadId !== threadId ||
    cursor.cwd !== cwd ||
    typeof cursor.acpSessionId !== "string" ||
    !cursor.acpSessionId
  ) {
    throw new Error(
      "OpenCode cannot resume this conversation in its current workspace. Start a new thread to use another workspace.",
    );
  }
  return { acpSessionId: cursor.acpSessionId, threadId, cwd };
}

interface PendingPermission {
  readonly requestType: RequestType;
  readonly options: ReadonlyArray<AcpPermissionOption>;
  readonly respond: (optionId: string | undefined) => void;
}

interface ActiveTurn {
  readonly id: TurnId;
  readonly segments: ReturnType<typeof makeClaudeTextSegments>;
  readonly approvals: Map<string, PendingPermission>;
  readonly toolItems: Set<string>;
  /** Text this turn produced, for the local turn buffer. */
  readonly text: string[];
}

interface SessionState {
  session: ProviderSession;
  readonly cwd: string;
  process: AcpProcess | undefined;
  acpSessionId: string | undefined;
  modelConfigId: string | undefined;
  /** Config options the session advertised, used to apply thinking level and context window. */
  configOptions: ReadonlyArray<AcpConfigOption> | undefined;
  modes: AcpModes | undefined;
  /** Mode the session is in now, so plan toggles only send set_mode when it changes. */
  currentMode: string | undefined;
  /** Settles when the latest turn's setup requests have finished, so the next turn's requests follow them. */
  setupSettled: Promise<void> | undefined;
  active: ActiveTurn | undefined;
  turns: Array<{ readonly id: TurnId; readonly text: string }>;
}

function requestError(method: string, detail: string) {
  return new ProviderAdapterRequestError({ provider: OPENCODE_DRIVER, method, detail });
}

export interface OpenCodeAdapterOptions {
  readonly binaryPath: string;
  readonly environment: NodeJS.ProcessEnv;
  readonly instanceId: ProviderInstanceId;
  readonly privateWorkspaceDir: string;
  /** Called with the slash commands OpenCode advertises for a session. */
  readonly onSlashCommands: (
    commands: ReadonlyArray<{ readonly name: string; readonly description?: string; readonly input?: { readonly hint: string } }>,
  ) => void;
}

export const makeOpenCodeAdapter = (options: OpenCodeAdapterOptions) =>
  Effect.gen(function* () {
    const events = yield* PubSub.unbounded<ProviderRuntimeEvent>();
    const sessions = new Map<ThreadId, SessionState>();
    const stamp = (threadId: ThreadId, turnId: TurnId) => ({
      eventId: EventId.make(randomUUID()),
      provider: OPENCODE_DRIVER,
      providerInstanceId: options.instanceId,
      threadId,
      turnId,
      createdAt: new Date().toISOString(),
    });
    const emit = (event: ProviderRuntimeEvent) => {
      Effect.runSync(PubSub.publish(events, event).pipe(Effect.asVoid));
    };
    const missing = (threadId: ThreadId) =>
      new ProviderAdapterSessionNotFoundError({ provider: OPENCODE_DRIVER, threadId });

    const killProcess = (state: SessionState) => {
      const live = state.process;
      state.process = undefined;
      state.acpSessionId = undefined;
      live?.kill();
    };

    const finishTurn = (
      state: SessionState,
      active: ActiveTurn,
      status: "completed" | "failed" | "interrupted",
      errorMessage?: string,
    ) => {
      if (state.active !== active) return;
      active.segments.close();
      state.active = undefined;
      if (active.text.length > 0) state.turns.push({ id: active.id, text: active.text.join("") });
      state.session = {
        ...state.session,
        activeTurnId: undefined,
        status: status === "failed" ? "error" : "ready",
        lastError: errorMessage,
        updatedAt: new Date().toISOString(),
      };
      for (const [id, pending] of active.approvals) {
        emit({
          ...stamp(state.session.threadId, active.id),
          type: "request.resolved",
          requestId: RuntimeRequestId.make(id),
          payload: { requestType: pending.requestType, decision: "cancel" },
        });
        pending.respond(undefined);
      }
      active.approvals.clear();
      for (const itemId of active.toolItems) {
        emit({
          ...stamp(state.session.threadId, active.id),
          type: "item.completed",
          itemId: RuntimeItemId.make(itemId),
          payload: { itemType: "dynamic_tool_call", status: status === "failed" ? "failed" : "completed" },
        });
      }
      active.toolItems.clear();
      if (errorMessage) {
        emit({
          ...stamp(state.session.threadId, active.id),
          type: "runtime.error",
          payload: { message: errorMessage, class: "provider_error" },
        });
      }
      emit({
        ...stamp(state.session.threadId, active.id),
        type: "turn.completed",
        payload: {
          state: status,
          ...(errorMessage ? { errorMessage } : {}),
          resumeCursor: state.acpSessionId
            ? { acpSessionId: state.acpSessionId, threadId: state.session.threadId, cwd: state.cwd }
            : undefined,
        },
      });
    };

    const beginTurn = (state: SessionState, model: string): ActiveTurn => {
      const id = TurnId.make(randomUUID());
      const threadId = state.session.threadId;
      const active: ActiveTurn = {
        id,
        segments: makeClaudeTextSegments(id, {
          started: (itemId) =>
            emit({
              ...stamp(threadId, id),
              type: "item.started",
              itemId,
              payload: { itemType: "assistant_message", status: "inProgress" },
            }),
          delta: (itemId, value) =>
            emit({
              ...stamp(threadId, id),
              type: "content.delta",
              itemId,
              payload: { streamKind: "assistant_text", delta: value },
            }),
          completed: (itemId, text) =>
            emit({
              ...stamp(threadId, id),
              type: "item.completed",
              itemId,
              payload: {
                itemType: "assistant_message",
                status: "completed",
                ...(text.trim() ? { detail: text } : {}),
              },
            }),
        }),
        approvals: new Map(),
        toolItems: new Set(),
        text: [],
      };
      state.active = active;
      // The model is recorded by sendTurn once OpenCode confirms it; see the switch there.
      state.session = {
        ...state.session,
        status: "running",
        activeTurnId: id,
        updatedAt: new Date().toISOString(),
      };
      emit({ ...stamp(threadId, id), type: "turn.started", payload: { model } });
      return active;
    };

    /** Handles one `session/update` notification for the thread's live turn. */
    const handleUpdate = (state: SessionState, update: Record<string, unknown>) => {
      const kind = update.sessionUpdate;
      if (kind === "available_commands_update") {
        options.onSlashCommands(acpAdvertisedCommands(update.availableCommands));
        return;
      }
      if (kind === "current_mode_update" && typeof update.currentModeId === "string") {
        state.currentMode = update.currentModeId;
        return;
      }
      const active = state.active;
      if (!active) return;
      const threadId = state.session.threadId;
      if (kind === "agent_message_chunk") {
        const text = acpTextOf(update.content);
        if (text) {
          active.text.push(text);
          active.segments.delta(text);
        }
        return;
      }
      if (kind === "tool_call") {
        active.segments.close();
        const toolCallId = String(update.toolCallId ?? randomUUID());
        if (active.toolItems.has(toolCallId)) return;
        active.toolItems.add(toolCallId);
        emit({
          ...stamp(threadId, active.id),
          type: "item.started",
          itemId: RuntimeItemId.make(toolCallId),
          payload: { itemType: "dynamic_tool_call", status: "inProgress" },
        });
        return;
      }
      if (kind === "tool_call_update") {
        const toolCallId = String(update.toolCallId ?? "");
        if (!active.toolItems.has(toolCallId)) return;
        if (update.status === "completed" || update.status === "failed") {
          active.toolItems.delete(toolCallId);
          emit({
            ...stamp(threadId, active.id),
            type: "item.completed",
            itemId: RuntimeItemId.make(toolCallId),
            payload: {
              itemType: "dynamic_tool_call",
              status: update.status === "failed" ? "failed" : "completed",
            },
          });
        }
      }
    };

    /** Answers `session/request_permission` from the agent. */
    const handlePermission = (
      state: SessionState,
      params: Record<string, unknown>,
    ): Promise<unknown> =>
      new Promise((resolveResponse) => {
        const toolCall = (params.toolCall ?? {}) as { toolCallId?: unknown; kind?: unknown; title?: unknown };
        const optionList = Array.isArray(params.options) ? params.options : [];
        const permissionOptions = optionList.flatMap((option): AcpPermissionOption[] => {
          const entry = option as { optionId?: unknown; kind?: unknown };
          return typeof entry.optionId === "string" && typeof entry.kind === "string"
            ? [{ optionId: entry.optionId, kind: entry.kind }]
            : [];
        });
        const respondWith = (optionId: string | undefined) =>
          resolveResponse(
            optionId
              ? { outcome: { outcome: "selected", optionId } }
              : { outcome: { outcome: "cancelled" } },
          );
        const active = state.active;
        const kind = typeof toolCall.kind === "string" ? toolCall.kind : undefined;
        const mode = state.session.runtimeMode;
        // Full access allows everything. Auto-accept also allows edits, with no card.
        const autoAllow =
          mode === "full-access" || (mode === "auto-accept-edits" && (kind === "edit" || kind === "delete" || kind === "move"));
        if (autoAllow) {
          respondWith(acpOptionIdFor("accept", permissionOptions));
          return;
        }
        if (!active) {
          respondWith(undefined);
          return;
        }
        const requestId = String(toolCall.toolCallId ?? randomUUID());
        const requestType = acpRequestType(kind);
        const detail = typeof toolCall.title === "string" ? toolCall.title : "Allow OpenCode to continue?";
        active.approvals.set(requestId, {
          requestType,
          options: permissionOptions,
          respond: respondWith,
        });
        emit({
          ...stamp(state.session.threadId, active.id),
          type: "request.opened",
          requestId: RuntimeRequestId.make(requestId),
          payload: { requestType, detail },
        });
      });

    const onNotification = (state: SessionState, method: string, params: unknown) => {
      if (method !== "session/update") return;
      const update = (params as { update?: Record<string, unknown> } | undefined)?.update;
      if (update) handleUpdate(state, update);
    };

    /** Starts the OpenCode process for a session and runs the ACP handshake. */
    const connect = (
      threadId: ThreadId,
      cwd: string,
      start: (proc: AcpProcess) => Promise<AcpSessionSetup>,
      onStarted: (proc: AcpProcess) => void,
    ) =>
      Effect.tryPromise({
        try: async () => {
          let processRef: AcpProcess | undefined;
          const proc = startAcpProcess({
            binaryPath: options.binaryPath,
            cwd,
            environment: options.environment,
            onNotification: (method, params) => {
              const session = sessions.get(threadId);
              if (session && session.process === processRef) onNotification(session, method, params);
            },
            onRequest: async (method, params) => {
              if (method !== "session/request_permission") {
                throw new Error(`Sparky does not handle ${method}.`);
              }
              const session = sessions.get(threadId);
              if (!session) throw new Error("The OpenCode session has ended.");
              return handlePermission(session, (params ?? {}) as Record<string, unknown>);
            },
            onExit: (error) => {
              const session = sessions.get(threadId);
              if (!session || session.process !== processRef) return;
              session.process = undefined;
              session.acpSessionId = undefined;
              if (session.active) finishTurn(session, session.active, "failed", error.message);
            },
          });
          processRef = proc;
          // Attach before the handshake so notifications sent during session setup
          // (such as the slash command list) reach the session.
          onStarted(proc);
          await proc.request("initialize", {
            protocolVersion: ACP_PROTOCOL_VERSION,
            clientCapabilities: ACP_CLIENT_CAPABILITIES,
          });
          const setup = await start(proc);
          return { proc, setup };
        },
        catch: (error) => requestError("startSession", error instanceof Error ? error.message : String(error)),
      });

    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        for (const state of sessions.values()) {
          if (state.active) finishTurn(state, state.active, "interrupted");
          killProcess(state);
        }
        sessions.clear();
      }),
    );

    const adapter: ProviderAdapterShape<ProviderAdapterError> = {
      provider: OPENCODE_DRIVER,
      capabilities: { sessionModelSwitch: "in-session" },
      startSession: (input) =>
        Effect.gen(function* () {
          const workspaceContext = input.workspaceContext ?? "project";
          const cwd = resolve(
            workspaceContext === "none"
              ? resolve(options.privateWorkspaceDir, createHash("sha256").update(input.threadId).digest("hex"))
              : (input.cwd ?? ""),
          );
          if (workspaceContext === "project" && !input.cwd) {
            return yield* requestError("startSession", "OpenCode requires a project workspace path.");
          }
          if (workspaceContext === "none") {
            yield* Effect.tryPromise({
              try: () => mkdir(cwd, { recursive: true }),
              catch: (error) => requestError("startSession", String(error)),
            });
          }
          const cursor = input.resumeCursor == null ? undefined : yield* Effect.try({
            try: () => readOpenCodeCursor(input.resumeCursor, input.threadId, cwd),
            catch: (error) => requestError("startSession", error instanceof Error ? error.message : String(error)),
          });
          const previous = sessions.get(input.threadId);
          if (previous) killProcess(previous);
          const authSessionId = yield* currentAuthSessionId;
          const mcp = McpProviderSession.readMcpProviderSession(
            input.threadId,
            options.instanceId,
            authSessionId ?? undefined,
          );
          const mcpServers = workspaceContext === "none" || !mcp
            ? []
            : [
                {
                  type: "http",
                  name: "sparky",
                  url: mcp.endpoint,
                  headers: [{ name: "Authorization", value: mcp.authorizationHeader }],
                },
              ];
          const now = new Date().toISOString();
          const state: SessionState = {
            session: {
              provider: OPENCODE_DRIVER,
              providerInstanceId: options.instanceId,
              status: "ready",
              runtimeMode: input.runtimeMode,
              workspaceContext,
              ...(workspaceContext === "project" ? { cwd } : {}),
              // The model is recorded only once OpenCode reports it (below). The session starts
              // on OpenCode's own default, so the requested model must still be switched to.
              threadId: input.threadId,
              createdAt: now,
              updatedAt: now,
            },
            cwd,
            process: undefined,
            acpSessionId: undefined,
            modelConfigId: undefined,
            configOptions: undefined,
            modes: undefined,
            currentMode: undefined,
            setupSettled: undefined,
            active: undefined,
            turns: [],
          };
          sessions.set(input.threadId, state);
          const connected = yield* connect(
            input.threadId,
            cwd,
            async (proc) => {
              if (cursor) {
                // session/load replays history as updates; the session id stays the one we stored.
                await proc.request("session/load", { sessionId: cursor.acpSessionId, cwd, mcpServers });
                return { sessionId: cursor.acpSessionId };
              }
              return proc.request<AcpSessionSetup>("session/new", { cwd, mcpServers });
            },
            (proc) => {
              state.process = proc;
            },
          ).pipe(
            Effect.tapError(() =>
              Effect.sync(() => {
                killProcess(state);
                if (sessions.get(input.threadId) === state) sessions.delete(input.threadId);
              }),
            ),
          );
          state.process = connected.proc;
          state.acpSessionId = connected.setup.sessionId;
          state.modes = connected.setup.modes;
          state.currentMode = connected.setup.modes?.currentModeId;
          const modelOption = acpModelOption(connected.setup.configOptions);
          state.modelConfigId = modelOption?.configId;
          state.configOptions = connected.setup.configOptions;
          state.session = {
            ...state.session,
            // What OpenCode says is applied now, so the first turn switches when it differs.
            ...(modelOption?.current ? { model: modelOption.current } : {}),
            resumeCursor: { acpSessionId: connected.setup.sessionId, threadId: input.threadId, cwd },
          };
          return state.session;
        }),
      sendTurn: (input) =>
        Effect.gen(function* () {
          const state = sessions.get(input.threadId);
          if (!state) return yield* missing(input.threadId);
          if (state.active) {
            return yield* requestError("sendTurn", "OpenCode is still working on the previous message.");
          }
          if (input.attachments && input.attachments.length > 0) {
            return yield* requestError("sendTurn", "OpenCode does not accept attachments in Sparky yet.");
          }
          const text = input.input?.trim() ?? "";
          if (!text) return yield* requestError("sendTurn", "Send a prompt.");
          const proc = state.process;
          const acpSessionId = state.acpSessionId;
          if (!proc?.isAlive() || !acpSessionId) {
            return yield* requestError("sendTurn", "The OpenCode process is not running. Start a new thread.");
          }
          const model = input.modelSelection?.model ?? state.session.model;
          if (input.modelSelection && input.modelSelection.instanceId !== options.instanceId) {
            return yield* requestError("sendTurn", "This thread is locked to its original OpenCode instance.");
          }
          const plan = input.interactionMode === "plan";
          const wantedMode = acpModeId(state.modes, plan);
          // The confirmed model is state.session.model; switch only when the request differs.
          const switchTarget = acpModelSwitchTarget({
            requested: model,
            confirmed: state.session.model,
            configId: state.modelConfigId,
          });
          const active = beginTurn(state, model ?? "");
          const threadId = input.threadId;
          // A stopped turn must not send more session settings. The next turn shares this session.
          const stillLive = () => sessions.get(threadId)?.active === active;
          // A stopped turn can leave setup requests in flight. This turn's requests queue behind
          // them on the same ACP session, so it reads the mode and options they leave behind.
          const previousSetup = state.setupSettled;
          let settleSetup: () => void = () => undefined;
          state.setupSettled = new Promise<void>((resolve) => {
            settleSetup = resolve;
          });
          yield* Effect.tryPromise({
            try: async () => {
              await previousSetup;
              try {
                // The turn may have been stopped while it waited. Then it sends nothing.
                if (!stillLive()) return;
                if (switchTarget && state.modelConfigId) {
                  // Record the requested model before the request. ACP answers in order, so
                  // the record follows what OpenCode applies even if this turn is stopped.
                  const previous = state.session.model;
                  state.session = { ...state.session, model: switchTarget };
                  try {
                    const switched = await proc.request<AcpSetConfigResult | null>(
                      "session/set_config_option",
                      {
                        sessionId: acpSessionId,
                        configId: state.modelConfigId,
                        value: switchTarget,
                      },
                    );
                    // The thinking level and context window depend on the model, so use the
                    // options it reports.
                    if (switched?.configOptions) state.configOptions = switched.configOptions;
                  } catch (error) {
                    // A refused switch leaves the previously confirmed model in place, unless a
                    // later turn already recorded another model.
                    if (state.session.model === switchTarget) {
                      state.session = { ...state.session, model: previous };
                    }
                    throw error;
                  }
                }
                const selectionOptions = input.modelSelection?.options;
                const choices = [
                  acpConfigChoice(
                    state.configOptions,
                    ACP_THOUGHT_LEVEL_CATEGORY,
                    getProviderOptionStringSelectionValue(selectionOptions, "reasoningEffort"),
                  ),
                  acpConfigChoice(
                    state.configOptions,
                    ACP_CONTEXT_WINDOW_CATEGORY,
                    getProviderOptionStringSelectionValue(selectionOptions, "contextWindow"),
                  ),
                ];
                for (const choice of choices) {
                  if (!choice) continue;
                  if (!stillLive()) return;
                  await proc.request("session/set_config_option", {
                    sessionId: acpSessionId,
                    configId: choice.configId,
                    value: choice.value,
                  });
                }
                if (wantedMode && wantedMode !== state.currentMode) {
                  if (!stillLive()) return;
                  await proc.request("session/set_mode", {
                    sessionId: acpSessionId,
                    modeId: wantedMode,
                  });
                  state.currentMode = wantedMode;
                }
              } catch (error) {
                // A stopped turn's setup failure must not reach the reactor, which would clear
                // the current turn's state. The stopped turn is already finished, so return.
                if (sessions.get(threadId)?.active !== active) return;
                throw error;
              } finally {
                settleSetup();
              }
            },
            catch: (error) => requestError("sendTurn", error instanceof Error ? error.message : String(error)),
          }).pipe(
            Effect.tapError((error) =>
              Effect.sync(() => finishTurn(state, active, "failed", error.detail)),
            ),
          );
          // Stop can end this turn while the options were being set. Don't send the prompt then.
          // Read the live session here: state.active was narrowed to undefined above.
          if (sessions.get(threadId)?.active !== active) {
            // The turn already ended, so the caller must not record it as running.
            return {
              threadId,
              turnId: active.id,
              resumeCursor: state.session.resumeCursor,
              stopped: true,
            };
          }
          // The prompt runs in the background; the turn ends when its response arrives.
          proc
            .request<{ stopReason?: string }>("session/prompt", {
              sessionId: acpSessionId,
              prompt: [{ type: "text", text }],
            }, 0)
            .then((result) => {
              if (state.active !== active) return;
              finishTurn(
                state,
                active,
                result?.stopReason === "cancelled" ? "interrupted" : "completed",
              );
            })
            .catch((error: unknown) => {
              if (state.active !== active) return;
              finishTurn(state, active, "failed", error instanceof Error ? error.message : String(error));
            });
          state.session = { ...state.session, resumeCursor: { acpSessionId, threadId, cwd: state.cwd } };
          return { threadId, turnId: active.id, resumeCursor: state.session.resumeCursor };
        }),
      interruptTurn: (threadId, turnId) =>
        Effect.gen(function* () {
          const state = sessions.get(threadId);
          if (!state?.active || (turnId && state.active.id !== turnId)) return;
          const active = state.active;
          if (state.acpSessionId) {
            state.process?.notify("session/cancel", { sessionId: state.acpSessionId });
          }
          finishTurn(state, active, "interrupted");
        }),
      respondToRequest: (threadId: ThreadId, requestId: ApprovalRequestId, decision: ProviderApprovalDecision) =>
        Effect.gen(function* () {
          const state = sessions.get(threadId);
          const active = state?.active;
          const pending = active?.approvals.get(requestId);
          if (!state || !active || !pending) {
            return yield* requestError("respondToRequest", "This tool request is no longer active.");
          }
          active.approvals.delete(requestId);
          pending.respond(acpOptionIdFor(decision, pending.options));
          emit({
            ...stamp(threadId, active.id),
            type: "request.resolved",
            requestId: RuntimeRequestId.make(requestId),
            payload: { requestType: pending.requestType, decision },
          });
        }),
      respondToUserInput: () =>
        Effect.fail(requestError("respondToUserInput", "OpenCode does not support structured user input in Sparky. Reply in chat.")),
      stopSession: (threadId) =>
        Effect.sync(() => {
          const state = sessions.get(threadId);
          if (!state) return;
          if (state.active) finishTurn(state, state.active, "interrupted");
          killProcess(state);
          sessions.delete(threadId);
        }),
      stopAll: () =>
        Effect.sync(() => {
          for (const state of sessions.values()) {
            if (state.active) finishTurn(state, state.active, "interrupted");
            killProcess(state);
          }
          sessions.clear();
        }),
      listSessions: () => Effect.sync(() => Array.from(sessions.values(), ({ session }) => session)),
      hasSession: (threadId) => Effect.sync(() => sessions.has(threadId)),
      readThread: (threadId) =>
        Effect.gen(function* () {
          const state = sessions.get(threadId);
          if (!state) return yield* missing(threadId);
          const snapshot: ProviderThreadSnapshot = {
            threadId,
            turns: state.turns.map((turn) => ({
              id: turn.id,
              items: [{ type: "assistant_message", text: turn.text }],
            })),
          };
          return snapshot;
        }),
      rollbackThread: () =>
        Effect.fail(requestError("rollbackThread", "OpenCode does not support turn rollback in Sparky.")),
      streamEvents: Stream.fromPubSub(events),
      subscribeEvents: PubSub.subscribe(events),
    };
    return adapter;
  });
