import { AuthSessionId, ProviderInstanceId, ThreadId } from "@sparky/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Crypto from "effect/Crypto";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SynchronizedRef from "effect/SynchronizedRef";
import { HttpServer } from "effect/unstable/http";

import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as McpInvocationContext from "./McpInvocationContext.ts";
import * as McpProviderSession from "./McpProviderSession.ts";
import { currentAuthSessionId } from "../provider/ProviderExecutionContext.ts";

export interface McpCredentialRequest {
  readonly threadId: ThreadId;
  readonly providerInstanceId: ProviderInstanceId;
  readonly cwd?: string;
}

export interface McpIssuedCredential {
  readonly config: McpProviderSession.McpProviderSessionConfig;
  readonly expiresAt: number;
}

export interface McpSessionRegistryShape {
  readonly issue: (request: McpCredentialRequest) => Effect.Effect<McpIssuedCredential>;
  readonly resolve: (
    rawToken: string,
  ) => Effect.Effect<McpInvocationContext.McpInvocationScope | undefined>;
  readonly revokeProviderSession: (providerSessionId: string) => Effect.Effect<void>;
  readonly revokeThread: (threadId: ThreadId, authSessionId?: AuthSessionId) => Effect.Effect<void>;
  readonly setPluginSession: (
    authSessionId: AuthSessionId,
    token: string | null,
  ) => Effect.Effect<boolean>;
  readonly revokeAll: Effect.Effect<void>;
}

export class McpSessionRegistry extends Context.Service<
  McpSessionRegistry,
  McpSessionRegistryShape
>()("t3/mcp/McpSessionRegistry") {}

interface CredentialRecord {
  readonly tokenHash: string;
  readonly scope: McpInvocationContext.McpInvocationScope;
  readonly lastUsedAt: number;
}

interface RegistryState {
  readonly records: ReadonlyMap<string, CredentialRecord>;
  readonly pluginSessions: ReadonlyMap<AuthSessionId, string>;
}

export interface McpSessionRegistryOptions {
  readonly idleTimeoutMs?: number;
  readonly maximumLifetimeMs?: number;
  readonly now?: () => number;
}

const DEFAULT_IDLE_TIMEOUT_MS = 30 * 60 * 1_000;
const DEFAULT_MAXIMUM_LIFETIME_MS = 8 * 60 * 60 * 1_000;
const PLUGIN_SESSION_TOKEN_PATTERN = /^[A-Za-z0-9._~-]{20,4096}$/u;

const bytesToHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

const tokenFromBytes = (bytes: Uint8Array): string => Buffer.from(bytes).toString("base64url");

const getHttpMcpEndpointHost = (hostname: string): string => {
  const normalized = hostname.toLowerCase();
  const endpointHostname =
    normalized === "0.0.0.0" || normalized === "::" || normalized === "[::]"
      ? "127.0.0.1"
      : hostname;
  return endpointHostname.includes(":") && !endpointHostname.startsWith("[")
    ? `[${endpointHostname}]`
    : endpointHostname;
};

const makeWithOptions = Effect.fn("McpSessionRegistry.make")(function* (
  options: McpSessionRegistryOptions = {},
) {
  const crypto = yield* Crypto.Crypto;
  const environment = yield* ServerEnvironment.ServerEnvironment;
  const environmentId = yield* environment.getEnvironmentId;
  const httpServer = yield* HttpServer.HttpServer;
  const state = yield* SynchronizedRef.make<RegistryState>({
    records: new Map(),
    pluginSessions: new Map(),
  });
  const currentTimeMillis = options.now ? Effect.sync(options.now) : Clock.currentTimeMillis;
  const idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
  const maximumLifetimeMs = options.maximumLifetimeMs ?? DEFAULT_MAXIMUM_LIFETIME_MS;
  const endpoint =
    httpServer.address._tag === "TcpAddress"
      ? `http://${getHttpMcpEndpointHost(httpServer.address.hostname)}:${httpServer.address.port}/mcp`
      : "http://127.0.0.1/mcp";

  const hashToken = (token: string) =>
    crypto
      .digest("SHA-256", new TextEncoder().encode(token))
      .pipe(Effect.map(bytesToHex), Effect.orDie);

  const pruneExpired = (records: ReadonlyMap<string, CredentialRecord>, timestamp: number) => {
    const next = new Map(
      Array.from(records).filter(
        ([, record]) =>
          timestamp <= record.scope.expiresAt && timestamp - record.lastUsedAt <= idleTimeoutMs,
      ),
    );
    return next.size === records.size ? records : next;
  };

  const issue: McpSessionRegistryShape["issue"] = Effect.fn("McpSessionRegistry.issue")(
    function* (request) {
      const issuedAt = yield* currentTimeMillis;
      const authSessionId = yield* currentAuthSessionId;
      const pluginSessionToken = authSessionId
        ? yield* SynchronizedRef.get(state).pipe(
            Effect.map(({ pluginSessions }) => pluginSessions.get(authSessionId)),
          )
        : undefined;
      const providerSessionId = yield* crypto.randomUUIDv4.pipe(Effect.orDie);
      const rawToken = yield* crypto.randomBytes(32).pipe(Effect.map(tokenFromBytes), Effect.orDie);
      const tokenHash = yield* hashToken(rawToken);
      const expiresAt = issuedAt + maximumLifetimeMs;
      const scope: McpInvocationContext.McpInvocationScope = {
        environmentId,
        ...(request.cwd ? { cwd: request.cwd } : {}),
        ...(authSessionId ? { authSessionId } : {}),
        threadId: ThreadId.make(request.threadId),
        providerSessionId,
        providerInstanceId: ProviderInstanceId.make(request.providerInstanceId),
        capabilities: new Set(["preview"]),
        ...(pluginSessionToken ? { pluginSessionToken } : {}),
        issuedAt,
        expiresAt,
      };
      yield* SynchronizedRef.update(state, ({ records, pluginSessions }) => {
        const next = new Map(pruneExpired(records, issuedAt));
        next.set(tokenHash, { tokenHash, scope, lastUsedAt: issuedAt });
        return { records: next, pluginSessions };
      });
      return {
        config: {
          environmentId,
          ...(authSessionId ? { authSessionId } : {}),
          threadId: scope.threadId,
          providerSessionId,
          providerInstanceId: scope.providerInstanceId,
          endpoint,
          authorizationHeader: `Bearer ${rawToken}`,
          ...(pluginSessionToken ? { pluginSessionToken } : {}),
        },
        expiresAt,
      };
    },
  );

  const resolve: McpSessionRegistryShape["resolve"] = Effect.fn("McpSessionRegistry.resolve")(
    function* (rawToken) {
      if (rawToken.length === 0) return undefined;
      const tokenHash = yield* hashToken(rawToken);
      const timestamp = yield* currentTimeMillis;
      return yield* SynchronizedRef.modify(state, ({ records, pluginSessions }) => {
        const current = pruneExpired(records, timestamp);
        const record = current.get(tokenHash);
        if (!record) return [undefined, { records: current, pluginSessions }] as const;
        const next = new Map(current);
        next.set(tokenHash, { ...record, lastUsedAt: timestamp });
        return [record.scope, { records: next, pluginSessions }] as const;
      });
    },
  );

  const revokeWhere = (predicate: (record: CredentialRecord) => boolean) =>
    SynchronizedRef.update(state, ({ records, pluginSessions }) => ({
      records: new Map(Array.from(records).filter(([, record]) => !predicate(record))),
      pluginSessions,
    }));

  return McpSessionRegistry.of({
    issue,
    resolve,
    revokeProviderSession: Effect.fn("McpSessionRegistry.revokeProviderSession")(
      function* (providerSessionId) {
        yield* revokeWhere((record) => record.scope.providerSessionId === providerSessionId);
      },
    ),
    revokeThread: Effect.fn("McpSessionRegistry.revokeThread")(function* (threadId, authSessionId) {
      yield* revokeWhere(
        (record) =>
          record.scope.threadId === threadId &&
          (authSessionId === undefined || record.scope.authSessionId === authSessionId),
      );
    }),
    setPluginSession: Effect.fn("McpSessionRegistry.setPluginSession")(
      function* (authSessionId, token) {
        const normalized = token?.trim() ?? "";
        if (normalized && !PLUGIN_SESSION_TOKEN_PATTERN.test(normalized)) {
          return false;
        }
        yield* SynchronizedRef.update(state, ({ records, pluginSessions }) => {
          const next = new Map(pluginSessions);
          if (normalized) next.set(authSessionId, normalized);
          else next.delete(authSessionId);
          const nextRecords = normalized
            ? records
            : new Map(
                Array.from(records).filter(
                  ([, record]) => record.scope.authSessionId !== authSessionId,
                ),
              );
          return { records: nextRecords, pluginSessions: next };
        });
        if (!normalized) {
          yield* Effect.sync(() =>
            McpProviderSession.clearMcpProviderSessionsForAuthSession(authSessionId),
          );
        }
        return normalized.length > 0;
      },
    ),
    revokeAll: SynchronizedRef.set(state, { records: new Map(), pluginSessions: new Map() }),
  });
});

let activeMcpSessionRegistry: McpSessionRegistryShape | undefined;

const make = Effect.acquireRelease(
  makeWithOptions().pipe(
    Effect.tap((registry) =>
      Effect.sync(() => {
        activeMcpSessionRegistry = registry;
      }),
    ),
  ),
  (registry) =>
    Effect.sync(() => {
      if (activeMcpSessionRegistry === registry) {
        activeMcpSessionRegistry = undefined;
      }
      // The registry owns the validity of every provider-scoped token. Do
      // not let the process-local session map retain credentials after the
      // registry is rebuilt or the server runtime is torn down.
      McpProviderSession.clearAllMcpProviderSessions();
    }),
);

export const layer = Layer.effect(McpSessionRegistry, make);

export const issueActiveMcpCredential = (
  request: McpCredentialRequest,
): Effect.Effect<McpIssuedCredential | undefined> =>
  // Refreshing must not revoke a credential held by an in-flight provider
  // turn. Explicit thread/session teardown still revokes every credential.
  activeMcpSessionRegistry
    ? activeMcpSessionRegistry.issue(request)
    : Effect.sync((): McpIssuedCredential | undefined => undefined);

/**
 * Whether the credential behind an `Authorization` header is still valid.
 * A valid credential counts as used, which restarts its idle timeout. A
 * long-lived provider process holds one credential for its whole life, so the
 * caller checks it before each turn and issues a new one when it has lapsed.
 */
export const touchActiveMcpCredential = (authorizationHeader: string): Effect.Effect<boolean> =>
  activeMcpSessionRegistry
    ? activeMcpSessionRegistry
        .resolve(authorizationHeader.replace(/^Bearer\s+/u, "").trim())
        .pipe(Effect.map((scope) => scope !== undefined))
    : Effect.succeed(false);

export const revokeActiveMcpThread = (
  threadId: ThreadId,
  authSessionId?: AuthSessionId,
): Effect.Effect<void> =>
  activeMcpSessionRegistry
    ? activeMcpSessionRegistry.revokeThread(threadId, authSessionId)
    : Effect.void;

export const revokeAllActiveMcpCredentials = (): Effect.Effect<void> =>
  activeMcpSessionRegistry ? activeMcpSessionRegistry.revokeAll : Effect.void;

export const setActivePluginSession = (
  authSessionId: AuthSessionId,
  token: string | null,
): Effect.Effect<boolean> =>
  activeMcpSessionRegistry
    ? activeMcpSessionRegistry.setPluginSession(authSessionId, token)
    : Effect.succeed(false);

/** Exposed for tests. */
export const __testing = {
  make: makeWithOptions,
};
