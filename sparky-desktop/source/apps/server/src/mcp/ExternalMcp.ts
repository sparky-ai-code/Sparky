// @effect-diagnostics globalFetch:off - The streamable HTTP MCP client is a Promise boundary wrapped by Effect.tryPromise at each call site.
import type { McpServerConfig } from "@sparky/contracts";
import * as Data from "effect/Data";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/unstable/http";

type JsonRpcResponse = {
  readonly result?: Record<string, unknown>;
  readonly error?: { readonly message?: string };
};

export class ExternalMcpError extends Data.TaggedError("ExternalMcpError")<{
  readonly message: string;
}> {}

const REQUEST_TIMEOUT = Duration.seconds(20);
const decodeJsonValue = Schema.decodeUnknownEffect(Schema.UnknownFromJsonString);

/** Returns the first SSE event that carries data, or undefined if none is complete yet. */
function firstSseData(buffer: string): string | undefined {
  let rest = buffer;
  for (;;) {
    const boundary = rest.search(/\r?\n\r?\n/u);
    if (boundary < 0) return undefined;
    const event = rest.slice(0, boundary);
    const data = event
      .split(/\r?\n/u)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("\n");
    if (data) return data;
    rest = rest.slice(boundary).replace(/^\r?\n\r?\n/u, "");
  }
}

/** Reads the event stream only until the first event with data, then stops. */
const readSseData = (response: HttpClientResponse.HttpClientResponse) =>
  response.stream.pipe(
    Stream.decodeText(),
    Stream.scan("", (buffer, chunk) => buffer + chunk),
    Stream.takeUntil((buffer) => firstSseData(buffer) !== undefined),
    Stream.runLast,
    Effect.flatMap((last) => {
      const data = firstSseData(Option.getOrElse(last, () => ""));
      return data === undefined
        ? Effect.fail(
            new ExternalMcpError({
              message: "MCP server event stream did not contain a response.",
            }),
          )
        : Effect.succeed(data);
    }),
  );

const toExternalMcpError = (cause: unknown): ExternalMcpError =>
  cause instanceof ExternalMcpError
    ? cause
    : new ExternalMcpError({ message: cause instanceof Error ? cause.message : String(cause) });

const send = (
  config: McpServerConfig,
  sessionId: string | undefined,
  payload: Record<string, unknown>,
) =>
  Effect.gen(function* () {
    // Redirects are not followed: the request carries credentials, so a redirect
    // to another origin must fail instead of being replayed there.
    const client = HttpClient.followRedirects(yield* HttpClient.HttpClient, 0);
    const headers: Record<string, string> = {
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
    };
    if (sessionId) headers["mcp-session-id"] = sessionId;
    if (config.authorizationToken) headers.authorization = `Bearer ${config.authorizationToken}`;
    const response = yield* HttpClientRequest.post(config.url, { headers }).pipe(
      HttpClientRequest.bodyJson(payload),
      Effect.flatMap(client.execute),
    );
    if (!(response.status >= 200 && response.status < 300) && response.status !== 202) {
      return yield* new ExternalMcpError({
        message: `MCP server ${config.name} returned HTTP ${response.status}.`,
      });
    }
    const nextSessionId = response.headers["mcp-session-id"] ?? sessionId;
    if (response.status === 202 || response.status === 204) {
      return { response: null, ...(nextSessionId ? { sessionId: nextSessionId } : {}) };
    }
    const isEventStream = response.headers["content-type"]?.includes("text/event-stream") ?? false;
    const data = isEventStream ? yield* readSseData(response) : yield* response.text;
    if (!data) {
      return yield* new ExternalMcpError({
        message: `MCP server ${config.name} returned an empty response.`,
      });
    }
    const parsed = (yield* decodeJsonValue(data).pipe(
      Effect.mapError(
        () =>
          new ExternalMcpError({
            message: `MCP server ${config.name} returned an invalid JSON-RPC response.`,
          }),
      ),
    )) as JsonRpcResponse;
    if (parsed.error) {
      return yield* new ExternalMcpError({
        message: parsed.error.message ?? `MCP server ${config.name} returned an error.`,
      });
    }
    return { response: parsed, ...(nextSessionId ? { sessionId: nextSessionId } : {}) };
  }).pipe(
    Effect.timeoutOrElse({
      duration: REQUEST_TIMEOUT,
      orElse: () =>
        Effect.fail(new ExternalMcpError({ message: `MCP server ${config.name} timed out.` })),
    }),
    Effect.mapError(toExternalMcpError),
  );

const initialize = (config: McpServerConfig) =>
  Effect.gen(function* () {
    const initialized = yield* send(config, undefined, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "Sparky", version: "1.0.0" },
      },
    });
    yield* send(config, initialized.sessionId, {
      jsonrpc: "2.0",
      method: "notifications/initialized",
    });
    return initialized.sessionId;
  });

export const listExternalMcpTools = (config: McpServerConfig) =>
  Effect.gen(function* () {
    const sessionId = yield* initialize(config);
    const tools: unknown[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 50; page += 1) {
      const { response } = yield* send(config, sessionId, {
        jsonrpc: "2.0",
        id: page + 2,
        method: "tools/list",
        params: cursor ? { cursor } : {},
      });
      const result = response?.result;
      if (Array.isArray(result?.tools)) tools.push(...result.tools);
      if (typeof result?.nextCursor !== "string" || !result.nextCursor) return tools;
      cursor = result.nextCursor;
    }
    return yield* new ExternalMcpError({
      message: `MCP server ${config.name} returned too many tool pages.`,
    });
  });

export const callExternalMcpTool = (
  config: McpServerConfig,
  toolName: string,
  arguments_: Record<string, unknown>,
) =>
  Effect.gen(function* () {
    const sessionId = yield* initialize(config);
    const { response } = yield* send(config, sessionId, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: toolName, arguments: arguments_ },
    });
    return response?.result ?? null;
  });
