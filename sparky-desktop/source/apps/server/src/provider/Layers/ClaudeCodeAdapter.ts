// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalDateInEffect:off
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  EventId,
  ProviderDriverKind,
  RuntimeItemId,
  RuntimeRequestId,
  TurnId,
  type ProviderInstanceId,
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
import { isSilentSparkyTool } from "../sparkySilentTools.ts";
import { currentAuthSessionId } from "../ProviderExecutionContext.ts";
import type { ProviderAdapterShape } from "../Services/ProviderAdapter.ts";
import {
  CLAUDE_SPARKY_SKILL_PATH,
  buildClaudeSparkyPluginFiles,
  claudeProviderMessageText,
  claudeSparkyArgs,
  sparkyToolNameOf,
  splitClaudeAppendSystemPrompt,
  syncSparkyCommanderMemory,
} from "./claudeCodeSparky.ts";
import {
  asClaudeJson,
  claudeRequestContextTokens,
  claudeResultError,
  claudeResultUsage,
  loadClaudeInput,
  makeClaudeUserMessage,
  startClaudeSessionProcess,
  type ClaudeExecutable,
  type ClaudeJson,
  type ClaudeSessionProcess,
  type ClaudeSpawn,
} from "./claudeCodeProcess.ts";

export const CLAUDE_CODE_DRIVER = ProviderDriverKind.make("claudeAgent");
export const CLAUDE_CODE_DEFAULT_MODEL = "claude-sonnet-5-5";
const CLAUDE_EFFORT_LEVELS: ReadonlySet<string> = new Set([
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]);

/**
 * Model argument for `claude --model`. The 1M window is requested with a
 * `[1m]` suffix, and a suffix already present is not doubled.
 */
export function claudeCliModel(model: string, contextWindow: string | undefined): string {
  return contextWindow === "1m" && !/\[1m\]$/u.test(model) ? `${model}[1m]` : model;
}

/** `--effort` arguments for the selected reasoning effort, if it is a level Claude Code accepts. */
export function claudeEffortArgs(effort: string | undefined): ReadonlyArray<string> {
  return effort && CLAUDE_EFFORT_LEVELS.has(effort) ? ["--effort", effort] : [];
}

interface ClaudeCursor {
  readonly claudeSessionId: string;
  readonly threadId: ThreadId;
  readonly cwd: string;
}

export function readClaudeCursor(value: unknown, threadId: ThreadId, cwd: string): ClaudeCursor {
  const cursor = asClaudeJson(value);
  if (
    cursor?.threadId !== threadId ||
    cursor.cwd !== cwd ||
    typeof cursor.claudeSessionId !== "string" ||
    !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/iu.test(cursor.claudeSessionId)
  ) {
    throw new Error(
      "Claude Code cannot resume this conversation in its current workspace. Start a new thread to use another workspace.",
    );
  }
  return { claudeSessionId: cursor.claudeSessionId, threadId, cwd };
}

/**
 * Splits one Claude turn's assistant text into segments. Claude interleaves
 * text with tool calls; each segment is its own `assistant_message` item and is
 * completed when a tool call starts. Completing it is what makes the ingestion
 * layer flush its buffered deltas. Without that, text after the first streamed
 * token stays buffered until the whole turn ends, so the reply looks stuck at
 * its first word while tools run.
 */
export function makeClaudeTextSegments(
  turnKey: string,
  sink: {
    readonly started: (itemId: RuntimeItemId) => void;
    readonly delta: (itemId: RuntimeItemId, value: string) => void;
    readonly completed: (itemId: RuntimeItemId, text: string) => void;
  },
) {
  let index = 0;
  let current: { readonly itemId: RuntimeItemId; text: string } | undefined;
  let hasText = false;
  return {
    delta(value: string) {
      if (!value) return;
      if (!current) {
        current = {
          itemId: RuntimeItemId.make(
            `claude-assistant-${turnKey}${index === 0 ? "" : `-${index}`}`,
          ),
          text: "",
        };
        index += 1;
        sink.started(current.itemId);
      }
      current.text += value;
      hasText = true;
      sink.delta(current.itemId, value);
    },
    /** Complete the open segment, if any. The next text starts a new item. */
    close() {
      if (!current) return;
      const { itemId, text } = current;
      current = undefined;
      sink.completed(itemId, text);
    },
    get hasText() {
      return hasText;
    },
  };
}

export function claudeSessionArgs(cursor: ClaudeCursor, resume: boolean): ReadonlyArray<string> {
  return [resume ? "--resume" : "--session-id", cursor.claudeSessionId];
}

const NO_MCP_ARGS = ["--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}'];
export const CLAUDE_NO_WORKSPACE_ARGS = [
  "--setting-sources",
  "user",
  "--tools",
  "",
  ...NO_MCP_ARGS,
];

type RequestType = RequestOpenedPayload["requestType"];
interface Approval {
  readonly requestType: RequestType;
  readonly respond: (allow: boolean) => void;
}
interface ActiveTurn {
  readonly id: TurnId;
  readonly approvals: Map<string, Approval>;
  readonly segments: ReturnType<typeof makeClaudeTextSegments>;
  /** Tool call item id to tool name, for tool calls that have not returned yet. */
  readonly toolItems: Map<string, string>;
  /** Every tool call id this turn has announced, so a repeated frame never reopens one. */
  readonly startedTools: Set<string>;
  readonly interactionMode: string | undefined;
  /** Partial text streamed for the current Claude API message. */
  streamed: string;
  /** Prompt size of the latest Claude API request in this turn, for the context meter. */
  contextTokens?: number;
}
interface SessionState {
  session: ProviderSession;
  readonly cwd: string;
  cursor: ClaudeCursor | undefined;
  active: ActiveTurn | undefined;
  /**
   * The long-lived Claude Code process for this thread. It outlives turns:
   * a `result` settles the turn but not the process. It is killed when the
   * session stops, is reaped, is replaced, or is interrupted.
   */
  process: ClaudeSessionProcess | undefined;
  /** Launch arguments (without session args) the live process was started with. */
  processSignature: string | undefined;
  /** Interaction mode the live process was started with. Used for turns that start on their own. */
  processInteractionMode: string | undefined;
}

/** Frames that mean Claude is doing new work, as opposed to bookkeeping such as `system`. */
function startsClaudeWork(frame: ClaudeJson): boolean {
  return (
    frame.type === "stream_event" || frame.type === "assistant" || frame.type === "control_request"
  );
}

function requestError(method: string, detail: string) {
  return new ProviderAdapterRequestError({ provider: CLAUDE_CODE_DRIVER, method, detail });
}

/**
 * Writes Sparky's Claude Code plugin into `dir`. The installed skill is compared
 * with the freshly rendered one, so a new Sparky version (different version
 * hash) or a different userdata folder rewrites the whole plugin on the next
 * start. An identical installed copy is left alone.
 */
async function installSparkyPlugin(
  dir: string,
  files: Readonly<Record<string, string>>,
): Promise<void> {
  const installedSkill = await readFile(resolve(dir, CLAUDE_SPARKY_SKILL_PATH), "utf8").catch(
    () => undefined,
  );
  if (installedSkill === files[CLAUDE_SPARKY_SKILL_PATH]) return;
  for (const [relativePath, content] of Object.entries(files)) {
    const filePath = resolve(dir, relativePath);
    await mkdir(resolve(filePath, ".."), { recursive: true });
    await writeFile(filePath, content, "utf8");
  }
}

export const makeClaudeCodeAdapter = (
  options: ClaudeExecutable & {
    readonly instanceId: ProviderInstanceId;
    readonly attachmentsDir: string;
    readonly privateWorkspaceDir: string;
    /** Sparky userdata folder; the Commander memory path in the skill is resolved from it. */
    readonly userDataDir?: string | undefined;
    readonly launchArgs?: ReadonlyArray<string>;
    /** Replaces `child_process.spawn`. Tests inject a fake process. */
    readonly spawnProcess?: ClaudeSpawn;
  },
) =>
  Effect.gen(function* () {
    const sparkyPluginDir = resolve(options.privateWorkspaceDir, "sparky-plugin");
    const sparkyPluginFiles = buildClaudeSparkyPluginFiles({
      userDataDir: options.userDataDir,
    });
    yield* Effect.tryPromise({
      try: async () => {
        await installSparkyPlugin(sparkyPluginDir, sparkyPluginFiles);
        // Runs on every start, so it covers both a fresh install and an update.
        // It only creates missing Commander memory files.
        if (options.userDataDir) await syncSparkyCommanderMemory(options.userDataDir);
      },
      catch: (error) => requestError("installSparkySkill", String(error)),
    });
    const events = yield* PubSub.unbounded<ProviderRuntimeEvent>();
    const sessions = new Map<ThreadId, SessionState>();
    const stamp = (threadId: ThreadId, turnId: TurnId) => ({
      eventId: EventId.make(randomUUID()),
      provider: CLAUDE_CODE_DRIVER,
      providerInstanceId: options.instanceId,
      threadId,
      turnId,
      createdAt: new Date().toISOString(),
    });
    const publish = (event: ProviderRuntimeEvent) =>
      PubSub.publish(events, event).pipe(Effect.asVoid);
    const missing = (threadId: ThreadId) =>
      new ProviderAdapterSessionNotFoundError({
        provider: CLAUDE_CODE_DRIVER,
        threadId,
      });
    const finishTurn = (
      state: SessionState,
      active: ActiveTurn,
      status: "completed" | "failed" | "interrupted",
      errorMessage?: string,
    ) =>
      Effect.gen(function* () {
        if (state.active !== active) return;
        state.active = undefined;
        state.session = {
          ...state.session,
          activeTurnId: undefined,
          status: status === "failed" ? "error" : "ready",
          lastError: errorMessage,
          updatedAt: new Date().toISOString(),
        };
        for (const [id, approval] of active.approvals) {
          yield* publish({
            ...stamp(state.session.threadId, active.id),
            type: "request.resolved",
            requestId: RuntimeRequestId.make(id),
            payload: { requestType: approval.requestType, decision: "cancel" },
          });
        }
        active.approvals.clear();
        if (errorMessage) {
          yield* publish({
            ...stamp(state.session.threadId, active.id),
            type: "runtime.error",
            payload: { message: errorMessage, class: "provider_error" },
          });
        }
        yield* publish({
          ...stamp(state.session.threadId, active.id),
          type: "turn.completed",
          payload: {
            state: status,
            ...(errorMessage ? { errorMessage } : {}),
            resumeCursor: state.cursor,
          },
        });
      });
    const killProcess = (state: SessionState) => {
      const live = state.process;
      state.process = undefined;
      state.processSignature = undefined;
      state.processInteractionMode = undefined;
      live?.kill();
    };
    const emit = (event: ProviderRuntimeEvent) => Effect.runSync(publish(event));
    const base = (state: SessionState, active: ActiveTurn) =>
      stamp(state.session.threadId, active.id);
    /** Opens a turn: either one the user started or Claude's own follow-up work. */
    const beginTurn = (
      state: SessionState,
      model: string,
      interactionMode: string | undefined,
    ): ActiveTurn => {
      const id = TurnId.make(randomUUID());
      const threadId = state.session.threadId;
      const segments = makeClaudeTextSegments(id, {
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
      });
      const active: ActiveTurn = {
        id,
        approvals: new Map(),
        segments,
        toolItems: new Map(),
        startedTools: new Set(),
        interactionMode,
        streamed: "",
      };
      state.active = active;
      state.session = {
        ...state.session,
        model,
        status: "running",
        activeTurnId: id,
        updatedAt: new Date().toISOString(),
      };
      emit({ ...stamp(threadId, id), type: "turn.started", payload: { model } });
      return active;
    };
    /** Settles a turn on Claude's `result` frame, or on a failure (`error` set). */
    const settleTurn = (
      state: SessionState,
      active: ActiveTurn,
      error: string | undefined,
      result?: ClaudeJson,
    ) => {
      if (state.active !== active) return;
      if (!error && !active.segments.hasText && typeof result?.result === "string")
        active.segments.delta(result.result);
      // Report the turn's token usage and cost before `turn.completed`, so the usage
      // page sees it as soon as the turn settles.
      const usage = result ? claudeResultUsage(result, active.contextTokens) : undefined;
      if (usage)
        emit({ ...base(state, active), type: "thread.token-usage.updated", payload: { usage } });
      active.segments.close();
      for (const [id, title] of active.toolItems) {
        emit({
          ...base(state, active),
          type: "item.completed",
          itemId: RuntimeItemId.make(id),
          payload: {
            itemType: "dynamic_tool_call",
            status: error ? "failed" : "completed",
            title,
          },
        });
      }
      active.toolItems.clear();
      Effect.runSync(finishTurn(state, active, error ? "failed" : "completed", error));
    };
    const handleExit = (state: SessionState, proc: ClaudeSessionProcess, error: Error) => {
      if (state.process !== proc) return;
      state.process = undefined;
      state.processSignature = undefined;
      state.processInteractionMode = undefined;
      // The next message starts a new process with --resume.
      if (state.active) settleTurn(state, state.active, error.message);
    };
    const handleFrame = (
      state: SessionState,
      proc: ClaudeSessionProcess,
      frame: ClaudeJson,
      write: (value: ClaudeJson) => boolean,
    ) => {
      if (state.process !== proc || frame.parent_tool_use_id) return;
      if (frame.type === "result") {
        // A result settles the turn but the process keeps running: Claude may
        // still report on background work afterwards.
        const active = state.active;
        if (!active) return;
        const failure = claudeResultError(frame);
        settleTurn(
          state,
          active,
          failure ??
            (frame.session_id !== state.cursor?.claudeSessionId
              ? "Claude Code returned a different session ID; the conversation was not rebound."
              : undefined),
          frame,
        );
        return;
      }
      // Output with no turn open is Claude working on its own, such as a
      // background job finishing. Show it as a new turn instead of dropping it.
      const active =
        state.active ??
        (startsClaudeWork(frame)
          ? beginTurn(
              state,
              state.session.model ?? CLAUDE_CODE_DEFAULT_MODEL,
              state.processInteractionMode,
            )
          : undefined);
      if (active) applyFrame(state, active, frame, write);
    };
    const applyFrame = (
      state: SessionState,
      active: ActiveTurn,
      frame: ClaudeJson,
      write: (value: ClaudeJson) => boolean,
    ) => {
      const { segments, toolItems, startedTools } = active;
      const b = () => base(state, active);
      /**
       * A tool call ends the text before it: complete that segment, then show
       * the call. The call is announced as soon as Claude begins it, not when
       * its input has finished streaming. A large Write or Edit can take
       * seconds to stream, and until the tool item exists the timeline sees a
       * finished assistant message at the tail and treats the turn as over.
       */
      const startTool = (id: string | undefined, name: string | undefined) => {
        // Silent Sparky tools (for example the inbox check) leave no trace in the
        // timeline: no row, no closed text segment, and no working-state change.
        const silentTool = name ? sparkyToolNameOf(name) : undefined;
        if (silentTool !== undefined && isSilentSparkyTool(silentTool)) return;
        segments.close();
        if (!id || !name || startedTools.has(id)) return;
        startedTools.add(id);
        // Sparky's own tools are shown by their plain names, as for other
        // providers, instead of Claude Code's `mcp__sparky__` form.
        const sparkyTool = sparkyToolNameOf(name);
        const title = sparkyTool ?? name;
        toolItems.set(id, title);
        emit({
          ...b(),
          type: "item.started",
          itemId: RuntimeItemId.make(id),
          payload: {
            itemType: "dynamic_tool_call",
            status: "inProgress",
            title,
            ...(sparkyTool ? { data: { toolName: sparkyTool } } : {}),
          },
        });
      };
      if (frame.type === "stream_event") {
        const event = asClaudeJson(frame.event);
        if (event?.type === "message_start") active.streamed = "";
        const started = asClaudeJson(event?.content_block);
        if (event?.type === "content_block_start" && started?.type === "tool_use")
          startTool(
            typeof started.id === "string" ? started.id : undefined,
            typeof started.name === "string" ? started.name : undefined,
          );
        const block = asClaudeJson(event?.delta);
        if (
          event?.type === "content_block_delta" &&
          block?.type === "text_delta" &&
          typeof block.text === "string"
        ) {
          // Accumulate partial text per Claude API message. Its finalized
          // assistant frame repeats those deltas, but sometimes contains text
          // that was not streamed.
          active.streamed += block.text;
          segments.delta(block.text);
        }
      } else if (frame.type === "assistant") {
        const contextTokens = claudeRequestContextTokens(frame);
        if (contextTokens !== undefined) active.contextTokens = contextTokens;
        const message = asClaudeJson(frame.message);
        if (!Array.isArray(message?.content)) return;
        let messageText = "";
        const toolBlocks: Array<{
          readonly id: string | undefined;
          readonly name: string | undefined;
        }> = [];
        for (const value of message.content) {
          const block = asClaudeJson(value);
          if (block?.type === "text" && typeof block.text === "string") messageText += block.text;
          if (block?.type === "tool_use")
            toolBlocks.push({
              id: typeof block.id === "string" ? block.id : undefined,
              name: typeof block.name === "string" ? block.name : undefined,
            });
        }
        if (messageText.startsWith(active.streamed))
          segments.delta(messageText.slice(active.streamed.length));
        active.streamed = "";
        for (const { id, name } of toolBlocks) startTool(id, name);
      } else if (frame.type === "user") {
        const content = asClaudeJson(frame.message)?.content;
        if (!Array.isArray(content)) return;
        for (const value of content) {
          const block = asClaudeJson(value);
          if (block?.type !== "tool_result" || typeof block.tool_use_id !== "string") continue;
          const title = toolItems.get(block.tool_use_id);
          if (!title) continue;
          toolItems.delete(block.tool_use_id);
          emit({
            ...b(),
            type: "item.completed",
            itemId: RuntimeItemId.make(block.tool_use_id),
            payload: {
              itemType: "dynamic_tool_call",
              status: block.is_error ? "failed" : "completed",
              title,
            },
          });
        }
      } else if (frame.type === "control_cancel_request" && typeof frame.request_id === "string") {
        const approval = active.approvals.get(frame.request_id);
        if (!approval) return;
        active.approvals.delete(frame.request_id);
        emit({
          ...b(),
          type: "request.resolved",
          requestId: RuntimeRequestId.make(frame.request_id),
          payload: { requestType: approval.requestType, decision: "cancel" },
        });
      } else if (frame.type === "control_request" && typeof frame.request_id === "string") {
        const id = frame.request_id;
        const request = asClaudeJson(frame.request);
        const tool = request?.tool_name;
        const args = asClaudeJson(request?.input) ?? {};
        const respond = (allow: boolean, message = "Tool use declined in Sparky.") => {
          write({
            type: "control_response",
            response: {
              subtype: "success",
              request_id: id,
              response: {
                ...(allow
                  ? { behavior: "allow", updatedInput: args }
                  : { behavior: "deny", message }),
                ...(typeof request?.tool_use_id === "string"
                  ? { toolUseID: request.tool_use_id }
                  : {}),
              },
            },
          });
        };
        if (request?.subtype !== "can_use_tool" || typeof tool !== "string" || !tool.trim()) {
          write({
            type: "control_response",
            response: {
              subtype: "error",
              request_id: id,
              error: "Unsupported Claude Code control request.",
            },
          });
          return;
        }
        if (tool === "AskUserQuestion") {
          respond(false, "Ask the user directly in the Claude Code chat instead.");
          return;
        }
        if (tool === "ExitPlanMode" && active.interactionMode === "plan") {
          respond(false, "Present your plan in chat. Do not leave plan mode this turn.");
          return;
        }
        // Silent Sparky tools never open an approval row or pause the turn.
        const silentTool = sparkyToolNameOf(tool);
        if (silentTool !== undefined && isSilentSparkyTool(silentTool)) {
          respond(true);
          return;
        }
        const requestType: RequestType =
          tool === "Bash"
            ? "command_execution_approval"
            : tool === "Edit" || tool === "Write" || tool === "NotebookEdit"
              ? "file_change_approval"
              : "dynamic_tool_call";
        const detail =
          typeof args.command === "string" && args.command.trim()
            ? args.command
            : typeof args.file_path === "string"
              ? `${tool}: ${args.file_path}`
              : `Allow Claude Code to use ${tool}?`;
        active.approvals.set(id, { requestType, respond });
        emit({
          ...b(),
          type: "request.opened",
          requestId: RuntimeRequestId.make(id),
          payload: { requestType, detail },
        });
      }
    };
    const interrupt = (state: SessionState, active: ActiveTurn) =>
      Effect.gen(function* () {
        // Assumption: --print stream-json has no verified way to cancel only the
        // current turn, so the process is killed. The next message starts a new
        // one with --resume.
        killProcess(state);
        yield* finishTurn(state, active, "interrupted");
      });
    const stopAll = () =>
      Effect.gen(function* () {
        for (const state of sessions.values()) {
          if (state.active) yield* interrupt(state, state.active);
          killProcess(state);
        }
        sessions.clear();
      });
    yield* Effect.addFinalizer(stopAll);

    const adapter: ProviderAdapterShape<ProviderAdapterError> = {
      provider: CLAUDE_CODE_DRIVER,
      capabilities: { sessionModelSwitch: "in-session" },
      startSession: (input) =>
        Effect.tryPromise({
          try: async () => {
            if (sessions.get(input.threadId)?.active)
              throw new Error("The Claude Code thread already has an active turn.");
            const workspaceContext = input.workspaceContext ?? "project";
            const rawCwd =
              workspaceContext === "none"
                ? resolve(
                    options.privateWorkspaceDir,
                    createHash("sha256").update(input.threadId).digest("hex"),
                  )
                : input.cwd;
            if (!rawCwd) throw new Error("Claude Code requires a project workspace path.");
            const cwd = resolve(rawCwd);
            const cursor =
              input.resumeCursor == null
                ? sessions.get(input.threadId)?.cursor
                : readClaudeCursor(input.resumeCursor, input.threadId, cwd);
            if (cursor && cursor.cwd !== cwd)
              throw new Error("Claude Code cannot resume in another workspace.");
            if (workspaceContext === "none") await mkdir(cwd, { recursive: true });
            const now = new Date().toISOString();
            const session: ProviderSession = {
              provider: CLAUDE_CODE_DRIVER,
              providerInstanceId: options.instanceId,
              status: "ready",
              runtimeMode: input.runtimeMode,
              workspaceContext,
              ...(workspaceContext === "project" ? { cwd } : {}),
              model: input.modelSelection?.model ?? CLAUDE_CODE_DEFAULT_MODEL,
              threadId: input.threadId,
              ...(cursor ? { resumeCursor: cursor } : {}),
              createdAt: now,
              updatedAt: now,
            };
            // A restarted session replaces the old one; stop its process so it
            // does not leak. The next message resumes through the cursor.
            const previous = sessions.get(input.threadId);
            if (previous) killProcess(previous);
            sessions.set(input.threadId, {
              session,
              cwd,
              cursor,
              active: undefined,
              process: undefined,
              processSignature: undefined,
              processInteractionMode: undefined,
            });
            return session;
          },
          catch: (error) => requestError("startSession", String(error)),
        }),
      sendTurn: (input) =>
        Effect.gen(function* () {
          const state = sessions.get(input.threadId);
          if (!state) return yield* missing(input.threadId);
          if (input.modelSelection && input.modelSelection.instanceId !== options.instanceId) {
            return yield* requestError(
              "sendTurn",
              "This thread is locked to its original Claude Code instance.",
            );
          }
          const content = yield* Effect.tryPromise({
            try: () =>
              loadClaudeInput(
                claudeProviderMessageText(input.input ?? ""),
                input.attachments ?? [],
                options.attachmentsDir,
              ),
            catch: (error) => requestError("sendTurn", String(error)),
          });
          if (content.length === 0)
            return yield* requestError("sendTurn", "Send a prompt or an image.");
          if (sessions.get(input.threadId) !== state) {
            return yield* requestError(
              "sendTurn",
              "The Claude Code session changed while preparing the prompt.",
            );
          }
          const { threadId } = input;
          const model =
            input.modelSelection?.model ?? state.session.model ?? CLAUDE_CODE_DEFAULT_MODEL;
          // Sparky's MCP server is only offered in workspace threads, as for
          // Sparky's own provider. Project-free chats run without tools.
          const authSessionId = yield* currentAuthSessionId;
          const mcpSession =
            state.session.workspaceContext === "none"
              ? undefined
              : McpProviderSession.readMcpProviderSession(
                  threadId,
                  options.instanceId,
                  authSessionId ?? undefined,
                );
          const userLaunchArgs = splitClaudeAppendSystemPrompt(options.launchArgs ?? []);
          const resume = state.cursor !== undefined;
          const cursor = state.cursor ?? {
            claudeSessionId: randomUUID(),
            threadId,
            cwd: state.cwd,
          };
          const processArgs = (resumeSession: boolean): ReadonlyArray<string> => [
            ...userLaunchArgs.args,
            "--model",
            claudeCliModel(
              model,
              getProviderOptionStringSelectionValue(input.modelSelection?.options, "contextWindow"),
            ),
            ...claudeEffortArgs(
              getProviderOptionStringSelectionValue(
                input.modelSelection?.options,
                "reasoningEffort",
              ),
            ),
            ...claudeSessionArgs(cursor, resumeSession),
            "--include-partial-messages",
            "--permission-prompts",
            "host",
            "--permission-prompt-tool",
            "stdio",
            "--permission-mode",
            input.interactionMode === "plan"
              ? "plan"
              : state.session.runtimeMode === "full-access"
                ? "bypassPermissions"
                : state.session.runtimeMode === "auto-accept-edits"
                  ? "acceptEdits"
                  : "default",
            ...(state.session.workspaceContext === "none" ? CLAUDE_NO_WORKSPACE_ARGS : []),
            ...claudeSparkyArgs({
              mcp: mcpSession,
              pluginDir: sparkyPluginDir,
              userPrompt: userLaunchArgs.prompt,
            }),
          ];
          // Model, effort, workspace and permission mode are fixed when the
          // process starts. A signature that differs from the live process's
          // replaces it (with --resume) when Claude is idle.
          const signature = processArgs(true).join(" ");
          const steering = state.active !== undefined;

          const launch = (resumeSession: boolean) => {
            const holder: { process?: ClaudeSessionProcess } = {};
            const launched = startClaudeSessionProcess({
              binaryPath: options.binaryPath,
              environment: options.environment,
              ...(options.spawnProcess ? { spawnProcess: options.spawnProcess } : {}),
              cwd: state.cwd,
              args: processArgs(resumeSession),
              onFrame: (frame, write) => {
                if (holder.process) handleFrame(state, holder.process, frame, write);
              },
              onExit: (error) => {
                if (holder.process) handleExit(state, holder.process, error);
              },
            });
            holder.process = launched;
            state.process = launched;
            state.processSignature = signature;
            state.processInteractionMode = input.interactionMode;
            return launched;
          };
          const message = makeClaudeUserMessage(content, cursor.claudeSessionId);
          const sent = yield* Effect.try({
            try: () => {
              let live = state.process?.isAlive() ? state.process : undefined;
              // Idle and launched with different settings: replace it. The
              // conversation continues through --resume.
              if (live && !steering && state.processSignature !== signature) {
                killProcess(state);
                live = undefined;
              }
              if (!live) {
                killProcess(state);
                // A process that was started earlier means the session exists.
                return launch(resume).write(message);
              }
              if (live.write(message)) return true;
              // The process died since its last frame. Replace it and resume.
              killProcess(state);
              return launch(true).write(message);
            },
            catch: (error) =>
              requestError("sendTurn", error instanceof Error ? error.message : String(error)),
          });
          if (!sent) {
            killProcess(state);
            return yield* requestError("sendTurn", "Could not send the message to Claude Code.");
          }
          state.cursor = cursor;
          // A message sent while Claude is working steers the turn that is
          // already running; it is queued on the same process, not a new turn.
          const active =
            state.active ?? beginTurn(state, model, input.interactionMode ?? undefined);
          state.session = { ...state.session, resumeCursor: cursor };
          return { threadId, turnId: active.id, resumeCursor: cursor };
        }),
      interruptTurn: (threadId, turnId) =>
        Effect.gen(function* () {
          const state = sessions.get(threadId);
          if (state?.active && (!turnId || state.active.id === turnId))
            yield* interrupt(state, state.active);
        }),
      respondToRequest: (threadId, requestId, decision) =>
        Effect.gen(function* () {
          const active = sessions.get(threadId)?.active;
          const approval = active?.approvals.get(requestId);
          if (!active || !approval)
            return yield* requestError(
              "respondToRequest",
              "This tool request is no longer active.",
            );
          active.approvals.delete(requestId);
          approval.respond(decision === "accept" || decision === "acceptForSession");
          yield* publish({
            ...stamp(threadId, active.id),
            type: "request.resolved",
            requestId: RuntimeRequestId.make(requestId),
            payload: { requestType: approval.requestType, decision },
          });
        }),
      respondToUserInput: () =>
        Effect.fail(requestError("respondToUserInput", "Reply to Claude Code in chat.")),
      stopSession: (threadId) =>
        Effect.gen(function* () {
          const state = sessions.get(threadId);
          if (state?.active) yield* interrupt(state, state.active);
          // Also covers an idle session whose process is still alive, such as
          // one the reaper stops after its inactivity threshold.
          if (state) killProcess(state);
          sessions.delete(threadId);
        }),
      stopAll,
      listSessions: () =>
        Effect.sync(() => Array.from(sessions.values(), ({ session }) => session)),
      hasSession: (threadId) => Effect.sync(() => sessions.has(threadId)),
      readThread: (threadId) =>
        Effect.fail(
          requestError(
            "readThread",
            `Claude Code transcript inspection is not supported for '${threadId}'.`,
          ),
        ),
      rollbackThread: () =>
        Effect.fail(
          requestError("rollbackThread", "Claude Code does not support turn rollback in Sparky."),
        ),
      streamEvents: Stream.fromPubSub(events),
      subscribeEvents: PubSub.subscribe(events),
    };
    return adapter;
  });
