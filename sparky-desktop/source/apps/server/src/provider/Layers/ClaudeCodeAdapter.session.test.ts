// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalTimers:off
import { EventEmitter } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  ThreadId,
  type ProviderRuntimeEvent,
} from "@sparky/contracts";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import { afterEach, describe, expect, it } from "vite-plus/test";

import * as McpProviderSession from "../../mcp/McpProviderSession.ts";
import { makeClaudeCodeAdapter } from "./ClaudeCodeAdapter.ts";
import type { ClaudeChildProcess, ClaudeJson } from "./claudeCodeProcess.ts";

const THREAD_ID = ThreadId.make("thread-claude-session");
const INSTANCE_ID = ProviderInstanceId.make("claudeAgent");

class FakeChild extends EventEmitter implements ClaudeChildProcess {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  killCount = 0;
  /** Frames written to the process's stdin. */
  readonly received: ClaudeJson[] = [];
  private pending = "";

  readonly args: ReadonlyArray<string>;

  constructor(args: ReadonlyArray<string>) {
    super();
    this.args = args;
    this.stdin.on("data", (chunk: Buffer) => {
      this.pending += chunk.toString("utf8");
      const lines = this.pending.split("\n");
      this.pending = lines.pop() ?? "";
      for (const line of lines) if (line.trim()) this.received.push(JSON.parse(line));
    });
  }

  kill() {
    this.killCount += 1;
    this.signalCode = "SIGTERM";
    return true;
  }

  /** Frames the adapter sent that are user messages, as text. */
  userTexts(): string[] {
    return this.received
      .filter((frame) => frame.type === "user")
      .map((frame) => {
        const content = (frame.message as { content: Array<{ text: string }> }).content;
        return content.map((block) => block.text).join("");
      });
  }

  emitFrame(frame: ClaudeJson) {
    this.stdout.write(`${JSON.stringify(frame)}\n`);
  }

  die(code: number) {
    this.exitCode = code;
    this.emit("close", code);
  }
}

const SESSION = "3f2b8c1e-9a4d-4b7e-8c2a-1d5e6f7a8b9c";

const textDelta = (text: string): ClaudeJson => ({
  type: "stream_event",
  event: { type: "content_block_delta", delta: { type: "text_delta", text } },
});
const resultFrame = (sessionId: string, text = "done"): ClaudeJson => ({
  type: "result",
  subtype: "success",
  is_error: false,
  result: text,
  session_id: sessionId,
});

async function until(check: () => boolean, label: string) {
  const deadline = Date.now() + 2_000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

let scope: Scope.Closeable | undefined;
afterEach(async () => {
  if (scope) await Effect.runPromise(Scope.close(scope, Exit.void));
  scope = undefined;
  McpProviderSession.clearAllMcpProviderSessions();
});

const issueMcpSession = (token: string) =>
  McpProviderSession.setMcpProviderSession({
    environmentId: EnvironmentId.make("environment-1"),
    threadId: THREAD_ID,
    providerSessionId: `provider-session-${token}`,
    providerInstanceId: INSTANCE_ID,
    endpoint: "http://127.0.0.1:43123/mcp",
    authorizationHeader: `Bearer ${token}`,
  });

async function setup(
  session: {
    readonly workspaceContext?: "none" | "project";
    readonly launchArgs?: ReadonlyArray<string>;
  } = {},
) {
  const children: FakeChild[] = [];
  const events: ProviderRuntimeEvent[] = [];
  scope = await Effect.runPromise(Scope.make("sequential"));
  const adapter = await Effect.runPromise(
    makeClaudeCodeAdapter({
      binaryPath: "claude",
      environment: {},
      instanceId: INSTANCE_ID,
      attachmentsDir: "/attachments",
      privateWorkspaceDir: join(tmpdir(), "sparky-claude-adapter-test"),
      ...(session.launchArgs ? { launchArgs: session.launchArgs } : {}),
      spawnProcess: (_command, args) => {
        const child = new FakeChild(args);
        children.push(child);
        return child;
      },
    }).pipe(Effect.provideService(Scope.Scope, scope)),
  );
  Effect.runFork(
    adapter.streamEvents.pipe(
      Stream.runForEach((event) => Effect.sync(() => void events.push(event))),
    ),
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  await Effect.runPromise(
    adapter.startSession({
      threadId: THREAD_ID,
      provider: ProviderDriverKind.make("claudeAgent"),
      cwd: "/workspace/project",
      runtimeMode: "full-access",
      ...(session.workspaceContext ? { workspaceContext: session.workspaceContext } : {}),
    }),
  );
  const send = (text: string) =>
    Effect.runPromise(adapter.sendTurn({ threadId: THREAD_ID, input: text }));
  const types = () => events.map((event) => event.type);
  return { adapter, children, events, send, types };
}

describe("ClaudeCodeAdapter long-lived process", () => {
  it("writes a message sent during an active turn to stdin instead of rejecting it", async () => {
    const { children, send, types } = await setup();

    const first = await send("start the job");
    expect(children).toHaveLength(1);
    const steer = await send("also check the tests");

    // One process, one turn: the second message steers the running turn.
    expect(children).toHaveLength(1);
    expect(steer.turnId).toBe(first.turnId);
    expect(children[0]!.userTexts()).toEqual(["start the job", "also check the tests"]);
    expect(types().filter((type) => type === "turn.started")).toHaveLength(1);
  });

  it("starts the process once with --session-id and does not restart it between turns", async () => {
    const { children, send, types } = await setup();

    await send("one");
    const child = children[0]!;
    expect(child.args).toContain("--session-id");
    expect(child.args).not.toContain("--resume");
    const sessionId = child.args[child.args.indexOf("--session-id") + 1]!;
    expect(sessionId).toMatch(/^[\da-f-]{36}$/u);

    child.emitFrame(textDelta("hi"));
    child.emitFrame(resultFrame(sessionId));
    await until(() => types().includes("turn.completed"), "turn.completed");

    await send("two");
    expect(children).toHaveLength(1);
    expect(child.killCount).toBe(0);
    expect(child.userTexts()).toEqual(["one", "two"]);
  });

  it("settles the turn on result without killing the process, and still delivers later frames", async () => {
    const { children, events, send, types } = await setup();

    await send("run the build in the background");
    const child = children[0]!;
    const sessionId = child.args[child.args.indexOf("--session-id") + 1]!;
    child.emitFrame(textDelta("Started it."));
    child.emitFrame(resultFrame(sessionId));
    await until(() => types().includes("turn.completed"), "first turn.completed");
    expect(child.killCount).toBe(0);

    // The background job finishes later and Claude reports on it.
    child.emitFrame(textDelta("The build finished."));
    await until(
      () => events.filter((event) => event.type === "turn.started").length === 2,
      "a second turn",
    );
    child.emitFrame(resultFrame(sessionId));
    await until(
      () => events.filter((event) => event.type === "turn.completed").length === 2,
      "second turn.completed",
    );

    const deltas = events.flatMap((event) =>
      event.type === "content.delta" ? [event.payload.delta] : [],
    );
    expect(deltas).toEqual(["Started it.", "The build finished."]);
    const turnIds = new Set(events.map((event) => event.turnId));
    expect(turnIds.size).toBe(2);
    expect(child.killCount).toBe(0);
  });

  describe("text between tool calls", () => {
    const streamEvent = (sessionId: string, event: Record<string, unknown>): ClaudeJson => ({
      type: "stream_event",
      parent_tool_use_id: null,
      session_id: sessionId,
      event,
    });
    const assistantFrame = (sessionId: string, ...content: unknown[]): ClaudeJson => ({
      type: "assistant",
      parent_tool_use_id: null,
      session_id: sessionId,
      message: { id: "msg", role: "assistant", content },
    });
    const toolResult = (sessionId: string, id: string): ClaudeJson => ({
      type: "user",
      parent_tool_use_id: null,
      session_id: sessionId,
      message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] },
    });
    const toolUse = (id: string, name: string) => ({
      type: "tool_use",
      id,
      name,
      input: { command: "ls" },
    });
    const toolStart = (sessionId: string, index: number, id: string, name: string) =>
      streamEvent(sessionId, {
        type: "content_block_start",
        index,
        content_block: { type: "tool_use", id, name },
      });
    /** `item.*` events in order, as `type itemType itemId`. */
    const itemLog = (events: ReadonlyArray<ProviderRuntimeEvent>) =>
      events.flatMap((event) =>
        event.type === "item.started" || event.type === "item.completed"
          ? [`${event.type} ${event.payload.itemType} ${event.itemId}`]
          : [],
      );
    const sessionOf = (child: FakeChild) => child.args[child.args.indexOf("--session-id") + 1]!;

    it("gives each text block its own item, closed before the tool call that follows it", async () => {
      const { children, events, send, types } = await setup();
      await send("fix it");
      const child = children[0]!;
      const sessionId = sessionOf(child);
      const turnId = events.find((event) => event.type === "turn.started")!.turnId;
      const item = (suffix: string) => `claude-assistant-${turnId}${suffix}`;
      const frames: ClaudeJson[] = [
        streamEvent(sessionId, { type: "message_start", message: {} }),
        textDelta("Let me check "),
        textDelta("the config."),
        assistantFrame(sessionId, { type: "text", text: "Let me check the config." }),
        toolStart(sessionId, 1, "t1", "Bash"),
        assistantFrame(sessionId, toolUse("t1", "Bash")),
        toolResult(sessionId, "t1"),
        streamEvent(sessionId, { type: "message_start", message: {} }),
        textDelta("Found it, "),
        textDelta("updating the file."),
        assistantFrame(sessionId, { type: "text", text: "Found it, updating the file." }),
        toolStart(sessionId, 1, "t2", "Edit"),
        assistantFrame(sessionId, toolUse("t2", "Edit")),
        toolResult(sessionId, "t2"),
        streamEvent(sessionId, { type: "message_start", message: {} }),
        textDelta("All done."),
        assistantFrame(sessionId, { type: "text", text: "All done." }),
        resultFrame(sessionId, "All done."),
      ];
      for (const frame of frames) child.emitFrame(frame);
      await until(() => types().includes("turn.completed"), "turn.completed");

      expect(itemLog(events)).toEqual([
        `item.started assistant_message ${item("")}`,
        `item.completed assistant_message ${item("")}`,
        "item.started dynamic_tool_call t1",
        "item.completed dynamic_tool_call t1",
        `item.started assistant_message ${item("-1")}`,
        `item.completed assistant_message ${item("-1")}`,
        "item.started dynamic_tool_call t2",
        "item.completed dynamic_tool_call t2",
        `item.started assistant_message ${item("-2")}`,
        `item.completed assistant_message ${item("-2")}`,
      ]);
      const completedText = events.flatMap((event) =>
        event.type === "item.completed" && event.payload.itemType === "assistant_message"
          ? [event.payload.detail]
          : [],
      );
      expect(completedText).toEqual([
        "Let me check the config.",
        "Found it, updating the file.",
        "All done.",
      ]);
      // Every delta belongs to the segment it was streamed in.
      const deltaItems = events.flatMap((event) =>
        event.type === "content.delta" ? [event.itemId] : [],
      );
      expect(deltaItems).toEqual([item(""), item(""), item("-1"), item("-1"), item("-2")]);
    });

    it("shows a tool call as soon as it starts, before its input has finished streaming", async () => {
      const { children, events, send } = await setup();
      await send("write the file");
      const child = children[0]!;
      const sessionId = sessionOf(child);
      const turnId = events.find((event) => event.type === "turn.started")!.turnId;

      child.emitFrame(streamEvent(sessionId, { type: "message_start", message: {} }));
      child.emitFrame(textDelta("I will write it."));
      child.emitFrame(toolStart(sessionId, 1, "t1", "Write"));
      // The assistant frame for the tool call only arrives once its whole
      // input has streamed, which can take seconds.
      await until(
        () => itemLog(events).includes("item.started dynamic_tool_call t1"),
        "the tool call to start",
      );
      expect(itemLog(events)).toEqual([
        `item.started assistant_message claude-assistant-${turnId}`,
        `item.completed assistant_message claude-assistant-${turnId}`,
        "item.started dynamic_tool_call t1",
      ]);

      // The finished frame does not announce the same call again.
      child.emitFrame(assistantFrame(sessionId, toolUse("t1", "Write")));
      child.emitFrame(toolResult(sessionId, "t1"));
      await until(
        () => itemLog(events).includes("item.completed dynamic_tool_call t1"),
        "the tool call to complete",
      );
      expect(
        itemLog(events).filter((entry) => entry === "item.started dynamic_tool_call t1"),
      ).toHaveLength(1);
    });

    it("splits the text of a reply that carries no streamed deltas", async () => {
      const { children, events, send, types } = await setup();
      await send("fix it");
      const child = children[0]!;
      const sessionId = sessionOf(child);
      const turnId = events.find((event) => event.type === "turn.started")!.turnId;
      for (const frame of [
        assistantFrame(sessionId, { type: "text", text: "Checking." }, toolUse("t1", "Bash")),
        toolResult(sessionId, "t1"),
        assistantFrame(sessionId, { type: "text", text: "Done." }),
        resultFrame(sessionId, "Done."),
      ])
        child.emitFrame(frame);
      await until(() => types().includes("turn.completed"), "turn.completed");
      expect(itemLog(events)).toEqual([
        `item.started assistant_message claude-assistant-${turnId}`,
        `item.completed assistant_message claude-assistant-${turnId}`,
        "item.started dynamic_tool_call t1",
        "item.completed dynamic_tool_call t1",
        `item.started assistant_message claude-assistant-${turnId}-1`,
        `item.completed assistant_message claude-assistant-${turnId}-1`,
      ]);
    });
  });

  it("ignores bookkeeping frames and a stray result when no turn is open", async () => {
    const { children, events, send, types } = await setup();

    await send("hello");
    const child = children[0]!;
    const sessionId = child.args[child.args.indexOf("--session-id") + 1]!;
    child.emitFrame(resultFrame(sessionId));
    await until(() => types().includes("turn.completed"), "turn.completed");

    child.emitFrame({ type: "system", subtype: "init" });
    child.emitFrame(resultFrame(sessionId));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(events.filter((event) => event.type === "turn.started")).toHaveLength(1);
    expect(events.filter((event) => event.type === "turn.completed")).toHaveLength(1);
  });

  it("kills the process when the session is stopped, including an idle one", async () => {
    const { adapter, children, send, types } = await setup();

    await send("hello");
    const child = children[0]!;
    const sessionId = child.args[child.args.indexOf("--session-id") + 1]!;
    child.emitFrame(resultFrame(sessionId));
    await until(() => types().includes("turn.completed"), "turn.completed");
    expect(child.killCount).toBe(0);

    await Effect.runPromise(adapter.stopSession(THREAD_ID));
    expect(child.killCount).toBe(1);
    expect(await Effect.runPromise(adapter.hasSession(THREAD_ID))).toBe(false);
  });

  it("kills the process of a running turn when the session is stopped", async () => {
    const { adapter, children, send } = await setup();

    await send("hello");
    await Effect.runPromise(adapter.stopSession(THREAD_ID));
    expect(children[0]!.killCount).toBe(1);
  });

  it("kills every process on stopAll", async () => {
    const { adapter, children, send } = await setup();

    await send("hello");
    await Effect.runPromise(adapter.stopAll());
    expect(children[0]!.killCount).toBe(1);
  });

  it("kills the process on interrupt and resumes the session with the next message", async () => {
    const { adapter, children, send, types } = await setup();

    const first = await send("hello");
    const sessionId = children[0]!.args[children[0]!.args.indexOf("--session-id") + 1]!;
    await Effect.runPromise(adapter.interruptTurn(THREAD_ID, first.turnId));
    expect(children[0]!.killCount).toBe(1);
    expect(types()).toContain("turn.completed");

    await send("continue");
    expect(children).toHaveLength(2);
    expect(children[1]!.args).toEqual(expect.arrayContaining(["--resume", sessionId]));
    expect(children[1]!.args).not.toContain("--session-id");
  });

  it("fails the running turn and resumes with --resume when the process exits", async () => {
    const { children, events, send, types } = await setup();

    await send("hello");
    const first = children[0]!;
    const sessionId = first.args[first.args.indexOf("--session-id") + 1]!;
    first.stderr.write("boom\n");
    await new Promise((resolve) => setTimeout(resolve, 10));
    first.die(1);
    await until(() => types().includes("turn.completed"), "turn.completed");

    const completed = events.find((event) => event.type === "turn.completed");
    expect(completed?.type === "turn.completed" && completed.payload.state).toBe("failed");

    await send("try again");
    expect(children).toHaveLength(2);
    expect(children[1]!.args).toEqual(expect.arrayContaining(["--resume", sessionId]));
    expect(children[1]!.userTexts()).toEqual(["try again"]);
  });

  it("respawns with --resume when the process died while idle, without hanging", async () => {
    const { children, send, types } = await setup();

    await send("hello");
    const first = children[0]!;
    const sessionId = first.args[first.args.indexOf("--session-id") + 1]!;
    first.emitFrame(resultFrame(sessionId));
    await until(() => types().includes("turn.completed"), "turn.completed");

    first.die(137);
    await new Promise((resolve) => setTimeout(resolve, 10));

    const next = await Promise.race([
      send("are you there"),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("sendTurn hung after the process died")), 1_000),
      ),
    ]);
    expect(next.turnId).toBeTruthy();
    expect(children).toHaveLength(2);
    expect(children[1]!.args).toEqual(expect.arrayContaining(["--resume", sessionId]));
    expect(children[1]!.userTexts()).toEqual(["are you there"]);
  });

  it("replaces a process whose stdin has already closed instead of losing the message", async () => {
    const { children, send, types } = await setup();

    await send("hello");
    const first = children[0]!;
    const sessionId = first.args[first.args.indexOf("--session-id") + 1]!;
    first.emitFrame(resultFrame(sessionId));
    await until(() => types().includes("turn.completed"), "turn.completed");

    // The process is dead but its exit event has not been seen yet.
    first.stdin.destroy();
    await send("still there?");
    expect(children).toHaveLength(2);
    expect(children[1]!.userTexts()).toEqual(["still there?"]);
    expect(children[1]!.args).toContain("--resume");
  });

  it("replaces an idle process when the permission mode changes", async () => {
    const { adapter, children, send, types } = await setup();

    await send("hello");
    const first = children[0]!;
    const sessionId = first.args[first.args.indexOf("--session-id") + 1]!;
    first.emitFrame(resultFrame(sessionId));
    await until(() => types().includes("turn.completed"), "turn.completed");

    await Effect.runPromise(
      adapter.sendTurn({ threadId: THREAD_ID, input: "plan it", interactionMode: "plan" }),
    );
    expect(first.killCount).toBe(1);
    expect(children).toHaveLength(2);
    const args = children[1]!.args;
    expect(args[args.indexOf("--permission-mode") + 1]).toBe("plan");
  });

  it("reports a launch failure on the turn and recovers on the next message", async () => {
    const { children, events, send, types } = await setup();

    await send("hello");
    children[0]!.emit("error", new Error("spawn claude ENOENT"));
    await until(() => types().includes("turn.completed"), "turn.completed");
    const error = events.find((event) => event.type === "runtime.error");
    expect(error?.type === "runtime.error" && error.payload.message).toMatch(
      /Could not launch Claude Code/u,
    );

    await send("again");
    expect(children).toHaveLength(2);
  });
});

describe("ClaudeCodeAdapter Sparky tools", () => {
  const argAfter = (args: ReadonlyArray<string>, flag: string) => args[args.indexOf(flag) + 1]!;

  it("connects Claude Code to Sparky's MCP server and appends the Sparky instructions", async () => {
    issueMcpSession("token-1");
    const { children, send } = await setup();

    await send("start a thread");
    const args = children[0]!.args;
    expect(JSON.parse(argAfter(args, "--mcp-config"))).toEqual({
      mcpServers: {
        sparky: {
          type: "http",
          url: "http://127.0.0.1:43123/mcp",
          headers: { Authorization: "Bearer token-1" },
        },
      },
    });
    // The user's own MCP servers are not switched off in a project thread.
    expect(args).not.toContain("--strict-mcp-config");
    const instructions = argAfter(args, "--append-system-prompt");
    expect(instructions).toMatch(/running inside Sparky/u);
    expect(instructions).toContain("mcp__sparky__sparky_thread_create");
  });

  it("starts without Sparky's MCP server when the thread has no credential, but still says it runs in Sparky", async () => {
    const { children, send } = await setup();

    await send("hello");
    const args = children[0]!.args;
    expect(args).not.toContain("--mcp-config");
    const instructions = argAfter(args, "--append-system-prompt");
    expect(instructions).toMatch(/running inside Sparky/u);
    expect(instructions).not.toContain("mcp__");
  });

  it("keeps project-free chats tool-free: no Sparky MCP server even with a credential", async () => {
    issueMcpSession("token-1");
    const { children, send } = await setup({ workspaceContext: "none" });

    await send("hello");
    const args = children[0]!.args;
    expect(args).toEqual(
      expect.arrayContaining(["--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}']),
    );
    expect(args.filter((arg) => arg === "--mcp-config")).toHaveLength(1);
    expect(args.join(" ")).not.toContain("127.0.0.1:43123");
    expect(argAfter(args, "--append-system-prompt")).not.toContain("mcp__");
  });

  it("merges the user's own --append-system-prompt launch argument instead of overriding it", async () => {
    const { children, send } = await setup({
      launchArgs: ["--append-system-prompt", "Be brief.", "--chrome"],
    });

    await send("hello");
    const args = children[0]!.args;
    expect(args.filter((arg) => arg === "--append-system-prompt")).toHaveLength(1);
    expect(args).toContain("--chrome");
    expect(argAfter(args, "--append-system-prompt")).toMatch(
      /^Be brief\.\n\nYou are running inside Sparky/u,
    );
  });

  it("keeps the same process across turns while the credential is unchanged", async () => {
    issueMcpSession("token-1");
    const { children, send, types } = await setup();

    await send("one");
    const child = children[0]!;
    child.emitFrame(resultFrame(argAfter(child.args, "--session-id")));
    await until(() => types().includes("turn.completed"), "turn.completed");

    await send("two");
    expect(children).toHaveLength(1);
    expect(child.killCount).toBe(0);
  });

  it("replaces an idle process with --resume when its credential was re-issued", async () => {
    issueMcpSession("token-1");
    const { children, send, types } = await setup();

    await send("one");
    const first = children[0]!;
    const sessionId = argAfter(first.args, "--session-id");
    first.emitFrame(resultFrame(sessionId));
    await until(() => types().includes("turn.completed"), "turn.completed");

    issueMcpSession("token-2");
    await send("two");
    expect(first.killCount).toBe(1);
    expect(children).toHaveLength(2);
    expect(children[1]!.args).toEqual(expect.arrayContaining(["--resume", sessionId]));
    expect(argAfter(children[1]!.args, "--mcp-config")).toContain("Bearer token-2");
  });

  it("shows Sparky's tools by their plain names, like other providers", async () => {
    issueMcpSession("token-1");
    const { children, events, send } = await setup();
    await send("make a thread");
    const child = children[0]!;
    const sessionId = argAfter(child.args, "--session-id");
    const toolStart = (id: string, name: string): ClaudeJson => ({
      type: "stream_event",
      parent_tool_use_id: null,
      session_id: sessionId,
      event: {
        type: "content_block_start",
        index: 0,
        content_block: { type: "tool_use", id, name },
      },
    });
    const startedTools = () =>
      events.flatMap((event) =>
        event.type === "item.started" && event.payload.itemType === "dynamic_tool_call"
          ? [event.payload]
          : [],
      );

    child.emitFrame(toolStart("t1", "mcp__sparky__sparky_thread_create"));
    child.emitFrame(toolStart("t2", "mcp__github__create_issue"));
    await until(() => startedTools().length === 2, "both tool calls to start");

    const [sparkyCall, otherCall] = startedTools();
    expect(sparkyCall).toMatchObject({
      title: "sparky_thread_create",
      data: { toolName: "sparky_thread_create" },
    });
    expect(otherCall).toMatchObject({ title: "mcp__github__create_issue" });
    expect(otherCall).not.toHaveProperty("data");
  });
});
