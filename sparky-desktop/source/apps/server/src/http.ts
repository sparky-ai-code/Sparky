// @effect-diagnostics nodeBuiltinImport:off globalTimers:off
import Mime from "@effect/platform-node/Mime";
import * as NodeChildProcess from "node:child_process";
import {
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  EnvironmentHttpApi,
} from "@sparky/contracts";
import { decodeOtlpTraceRecords } from "@sparky/shared/observability";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import { cast } from "effect/Function";
import {
  HttpBody,
  HttpClient,
  HttpClientResponse,
  HttpRouter,
  HttpServerResponse,
  HttpServerRequest,
  HttpServerRespondable,
} from "effect/unstable/http";
import * as HttpApiBuilder from "effect/unstable/httpapi/HttpApiBuilder";
import { OtlpTracer } from "effect/unstable/observability";

import * as ServerConfig from "./config.ts";
import { ASSET_ROUTE_PREFIX, resolveAsset } from "./assets/AssetAccess.ts";
import * as BrowserTraceCollector from "./observability/BrowserTraceCollector.ts";
import * as EnvironmentAuth from "./auth/EnvironmentAuth.ts";
import { traceRelayRequest } from "./cloud/traceRelayRequest.ts";
import {
  annotateEnvironmentRequest,
  failEnvironmentScopeRequired,
  failEnvironmentAuthInvalid,
  failEnvironmentInternal,
} from "./auth/http.ts";
import * as ServerEnvironment from "./environment/ServerEnvironment.ts";
import { browserApiCorsAllowedHeaders, browserApiCorsAllowedMethods } from "./httpCors.ts";
import { resolveBundledTinyVocaModel } from "./readAloud/bundledTinyVocaModel.ts";

const OTLP_TRACES_PROXY_PATH = "/api/observability/v1/traces";
const LOOPBACK_HOSTNAMES = new Set(["127.0.0.1", "::1", "localhost"]);
const DESKTOP_RENDERER_ORIGINS = [
  "t3code://app",
  "t3code-dev://app",
  "sparky://app",
  "sparky-dev://app",
];
const SPARKY_CODEX_AUTH_ROUTE = "/api/sparky/codex-auth";
const SPARKY_CODEX_USAGE_ROUTE = "/api/sparky/codex-usage";
const SPARKY_READ_ALOUD_MODEL_ROUTE = "/api/sparky/read-aloud/model";
const CODEX_AUTH_STATUS_TIMEOUT_MS = 20_000;
const CODEX_AUTH_DEVICE_TIMEOUT_MS = 5 * 60_000;
// Leave enough time for manual browser approval and slow-network token exchange.
const CODEX_AUTH_LOGIN_TIMEOUT_MS = 60 * 60_000;

export const browserApiCorsLayer = Layer.unwrap(
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    const devOrigin = config.devUrl?.origin;
    // Dev uses credentialed requests from Vite or the Electron custom origin, so both must be
    // explicit. Packaged desktop omits credentials and uses Effect's default wildcard origin.
    return HttpRouter.cors({
      ...(devOrigin
        ? { allowedOrigins: [devOrigin, ...DESKTOP_RENDERER_ORIGINS], credentials: true }
        : {}),
      allowedMethods: browserApiCorsAllowedMethods,
      allowedHeaders: browserApiCorsAllowedHeaders,
      maxAge: 600,
    });
  }),
);

export function isLoopbackHostname(hostname: string): boolean {
  const normalizedHostname = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[(.*)\]$/, "$1");
  return LOOPBACK_HOSTNAMES.has(normalizedHostname);
}

export function resolveDevRedirectUrl(devUrl: URL, requestUrl: URL): string {
  const redirectUrl = new URL(devUrl.toString());
  redirectUrl.pathname = requestUrl.pathname;
  redirectUrl.search = requestUrl.search;
  redirectUrl.hash = requestUrl.hash;
  return redirectUrl.toString();
}

const authenticateRawRouteWithScope = (
  scope: typeof AuthOrchestrationReadScope | typeof AuthOrchestrationOperateScope,
) =>
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
    const session = yield* serverAuth.authenticateHttpRequest(request).pipe(
      Effect.catchIf(EnvironmentAuth.isServerAuthCredentialError, (error) =>
        failEnvironmentAuthInvalid(EnvironmentAuth.serverAuthCredentialReason(error)),
      ),
      Effect.catchIf(EnvironmentAuth.isServerAuthInternalError, (error) =>
        failEnvironmentInternal("internal_error", error),
      ),
    );
    if (!session.scopes.includes(scope)) {
      return yield* failEnvironmentScopeRequired(scope);
    }
  });

class SparkyCodexAuthCommandError extends Data.TaggedError("SparkyCodexAuthCommandError")<{
  readonly detail: string;
  readonly cause?: unknown;
}> {}

const runSparkyCodexAuthCommand = (argument: string | ReadonlyArray<string>) =>
  Effect.tryPromise({
    try: () =>
      new Promise<unknown>((resolve, reject) => {
        const binaryPath = process.env.SPARKY_BINARY_PATH?.trim() || "sparky";
        const args = typeof argument === "string" ? [argument] : [...argument];
        const child = NodeChildProcess.spawn(binaryPath, args, {
          env: process.env,
          windowsHide: true,
          shell: false,
          stdio: ["ignore", "pipe", "pipe"],
        });
        let stdout = "";
        let stderr = "";
        let settled = false;
        let timeout: ReturnType<typeof setTimeout>;
        const timeoutMs =
          args[0] === "--codex-login"
            ? CODEX_AUTH_LOGIN_TIMEOUT_MS
            : args[0] === "--codex-device-start" || args[0] === "--codex-device-poll"
              ? CODEX_AUTH_DEVICE_TIMEOUT_MS
              : CODEX_AUTH_STATUS_TIMEOUT_MS;
        const finish = (callback: () => void) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          callback();
        };
        timeout = setTimeout(() => {
          child.kill();
          finish(() => reject(new Error("ChatGPT sign-in did not complete within 60 minutes. Start sign-in again from Models settings.")));
        }, timeoutMs);
        child.stdout.setEncoding("utf8");
        child.stderr.setEncoding("utf8");
        child.stdout.on("data", (chunk: string) => {
          stdout += chunk;
        });
        child.stderr.on("data", (chunk: string) => {
          stderr += chunk;
        });
        child.once("error", (error) => finish(() => reject(error)));
        child.once("close", (code) => {
          finish(() => {
            if (code !== 0) {
              reject(
                new SparkyCodexAuthCommandError({
                  detail: stderr.trim() || `Sparky exited with code ${code ?? "unknown"}.`,
                }),
              );
              return;
            }
            try {
              const payload: unknown = JSON.parse(stdout.trim());
              resolve(payload);
            } catch (cause) {
              reject(
                new SparkyCodexAuthCommandError({
                  detail: "Sparky returned invalid ChatGPT authentication status.",
                  cause,
                }),
              );
            }
          });
        });
      }),
    catch: (cause) =>
      cause instanceof SparkyCodexAuthCommandError
        ? cause
        : new SparkyCodexAuthCommandError({
            detail: cause instanceof Error ? cause.message : String(cause),
            cause,
          }),
  });

const sparkyCodexAuthResponse = (argument: string | ReadonlyArray<string>) =>
  runSparkyCodexAuthCommand(argument).pipe(
    Effect.map((status) => HttpServerResponse.jsonUnsafe(status)),
    Effect.catch((error) =>
      Effect.succeed(HttpServerResponse.jsonUnsafe({ error: error.detail }, { status: 500 })),
    ),
  );

export const sparkyCodexAuthRouteLayer = Layer.mergeAll(
  HttpRouter.add(
    "GET",
    SPARKY_CODEX_USAGE_ROUTE,
    Effect.gen(function* () {
      yield* authenticateRawRouteWithScope(AuthOrchestrationReadScope);
      return yield* sparkyCodexAuthResponse("--codex-usage");
    }),
  ),
  HttpRouter.add(
    "GET",
    SPARKY_CODEX_AUTH_ROUTE,
    Effect.gen(function* () {
      yield* authenticateRawRouteWithScope(AuthOrchestrationReadScope);
      return yield* sparkyCodexAuthResponse("--codex-auth-status");
    }),
  ),
  HttpRouter.add(
    "POST",
    `${SPARKY_CODEX_AUTH_ROUTE}/login`,
    Effect.gen(function* () {
      yield* authenticateRawRouteWithScope(AuthOrchestrationOperateScope);
      return yield* sparkyCodexAuthResponse("--codex-login");
    }),
  ),
  HttpRouter.add(
    "POST",
    `${SPARKY_CODEX_AUTH_ROUTE}/device/start`,
    Effect.gen(function* () {
      yield* authenticateRawRouteWithScope(AuthOrchestrationOperateScope);
      return yield* sparkyCodexAuthResponse("--codex-device-start");
    }),
  ),
  HttpRouter.add(
    "POST",
    `${SPARKY_CODEX_AUTH_ROUTE}/device/poll`,
    Effect.gen(function* () {
      yield* authenticateRawRouteWithScope(AuthOrchestrationOperateScope);
      const request = yield* HttpServerRequest.HttpServerRequest;
      const body: unknown = yield* request.json;
      if (
        body === null || typeof body !== "object" || Array.isArray(body) ||
        typeof (body as Record<string, unknown>).deviceAuthId !== "string" ||
        typeof (body as Record<string, unknown>).userCode !== "string"
      ) {
        return HttpServerResponse.jsonUnsafe({ error: "Invalid ChatGPT device authorization." }, { status: 400 });
      }
      const { deviceAuthId, userCode } = body as { deviceAuthId: string; userCode: string };
      if (!deviceAuthId || deviceAuthId.length > 512 || !userCode || userCode.length > 128) {
        return HttpServerResponse.jsonUnsafe({ error: "Invalid ChatGPT device authorization." }, { status: 400 });
      }
      return yield* sparkyCodexAuthResponse([
        "--codex-device-poll", deviceAuthId, "--codex-device-user-code", userCode,
      ]);
    }),
  ),
  HttpRouter.add(
    "POST",
    `${SPARKY_CODEX_AUTH_ROUTE}/logout`,
    Effect.gen(function* () {
      yield* authenticateRawRouteWithScope(AuthOrchestrationOperateScope);
      return yield* sparkyCodexAuthResponse("--codex-logout");
    }),
  ),
);

class ReadAloudModelResolveError extends Data.TaggedError("ReadAloudModelResolveError")<{
  readonly cause: unknown;
}> {}

export const sparkyReadAloudModelRouteLayer = HttpRouter.add(
  "GET",
  SPARKY_READ_ALOUD_MODEL_ROUTE,
  Effect.gen(function* () {
    yield* authenticateRawRouteWithScope(AuthOrchestrationReadScope);
    const modelPath = yield* Effect.tryPromise({
      try: () => resolveBundledTinyVocaModel(),
      catch: (cause) => new ReadAloudModelResolveError({ cause }),
    }).pipe(Effect.orElseSucceed(() => undefined));
    if (modelPath === undefined) {
      return HttpServerResponse.text("The speech model is unavailable.", { status: 503 });
    }
    return yield* HttpServerResponse.file(modelPath, {
      status: 200,
      headers: {
        "Cache-Control": "private, max-age=86400",
        "X-Content-Type-Options": "nosniff",
      },
    }).pipe(
      Effect.orElseSucceed(() => HttpServerResponse.text("Internal Server Error", { status: 500 })),
    );
  }),
);

export const serverEnvironmentHttpApiLayer = HttpApiBuilder.group(
  EnvironmentHttpApi,
  "metadata",
  Effect.fnUntraced(function* (handlers) {
    const serverEnvironment = yield* ServerEnvironment.ServerEnvironment;
    return handlers.handle(
      "descriptor",
      Effect.fn("environment.metadata.descriptor")(function* (args) {
        yield* annotateEnvironmentRequest(args.endpoint.name);
        return yield* serverEnvironment.getDescriptor;
      }, traceRelayRequest),
    );
  }),
);

class DecodeOtlpTraceRecordsError extends Data.TaggedError("DecodeOtlpTraceRecordsError")<{
  readonly cause: unknown;
  readonly bodyJson: OtlpTracer.TraceData;
}> {}

export const otlpTracesProxyRouteLayer = HttpRouter.add(
  "POST",
  OTLP_TRACES_PROXY_PATH,
  Effect.gen(function* () {
    yield* authenticateRawRouteWithScope(AuthOrchestrationOperateScope);
    const request = yield* HttpServerRequest.HttpServerRequest;
    const config = yield* ServerConfig.ServerConfig;
    const otlpTracesUrl = config.otlpTracesUrl;
    const browserTraceCollector = yield* BrowserTraceCollector.BrowserTraceCollector;
    const httpClient = yield* HttpClient.HttpClient;
    const bodyJson = cast<unknown, OtlpTracer.TraceData>(yield* request.json);

    yield* Effect.try({
      try: () => decodeOtlpTraceRecords(bodyJson),
      catch: (cause) => new DecodeOtlpTraceRecordsError({ cause, bodyJson }),
    }).pipe(
      Effect.flatMap((records) => browserTraceCollector.record(records)),
      Effect.catch((cause) =>
        Effect.logWarning("Failed to decode browser OTLP traces", {
          cause,
          bodyJson,
        }),
      ),
    );

    if (otlpTracesUrl === undefined) {
      return HttpServerResponse.empty({ status: 204 });
    }

    return yield* httpClient
      .post(otlpTracesUrl, {
        body: HttpBody.jsonUnsafe(bodyJson),
      })
      .pipe(
        Effect.flatMap(HttpClientResponse.filterStatusOk),
        Effect.as(HttpServerResponse.empty({ status: 204 })),
        Effect.tapError((cause) =>
          Effect.logWarning("Failed to export browser OTLP traces", {
            cause,
            otlpTracesUrl,
          }),
        ),
        Effect.orElseSucceed(() =>
          HttpServerResponse.text("Trace export failed.", { status: 502 }),
        ),
      );
  }).pipe(
    Effect.catchTags({
      EnvironmentAuthInvalidError: HttpServerRespondable.toResponse,
      EnvironmentInternalError: HttpServerRespondable.toResponse,
      EnvironmentScopeRequiredError: HttpServerRespondable.toResponse,
    }),
  ),
);

export const assetRouteLayer = HttpRouter.add(
  "GET",
  `${ASSET_ROUTE_PREFIX}/*`,
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const url = HttpServerRequest.toURL(request);
    if (Option.isNone(url)) {
      return HttpServerResponse.text("Bad Request", { status: 400 });
    }

    const suffix = url.value.pathname.slice(`${ASSET_ROUTE_PREFIX}/`.length);
    const separatorIndex = suffix.indexOf("/");
    if (separatorIndex <= 0) {
      return HttpServerResponse.text("Not Found", { status: 404 });
    }

    const asset = yield* resolveAsset(
      suffix.slice(0, separatorIndex),
      suffix.slice(separatorIndex + 1),
    );
    if (!asset) {
      return HttpServerResponse.text("Not Found", { status: 404 });
    }
    return yield* HttpServerResponse.file(asset.path, {
      status: 200,
      headers: {
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
        // Uploaded files can be any type. Sandboxing stops an uploaded HTML or SVG
        // document from running script on the app origin; it does not affect <img>.
        "Content-Security-Policy": "sandbox",
      },
    }).pipe(
      Effect.orElseSucceed(() => HttpServerResponse.text("Internal Server Error", { status: 500 })),
    );
  }),
);

export const staticAndDevRouteLayer = HttpRouter.add(
  "GET",
  "*",
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const url = HttpServerRequest.toURL(request);

    if (Option.isNone(url)) {
      return HttpServerResponse.text("Bad Request", { status: 400 });
    }

    const config = yield* ServerConfig.ServerConfig;
    if (config.devUrl && isLoopbackHostname(url.value.hostname)) {
      return HttpServerResponse.redirect(resolveDevRedirectUrl(config.devUrl, url.value), {
        status: 302,
      });
    }

    const staticDir =
      config.staticDir ?? (config.devUrl ? yield* ServerConfig.resolveStaticDir() : undefined);
    if (!staticDir) {
      return HttpServerResponse.text("No static directory configured and no dev URL set.", {
        status: 503,
      });
    }

    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const staticRoot = path.resolve(staticDir);
    const staticRequestPath = url.value.pathname === "/" ? "/index.html" : url.value.pathname;
    const rawStaticRelativePath = staticRequestPath.replace(/^[/\\]+/, "");
    const hasRawLeadingParentSegment = rawStaticRelativePath.startsWith("..");
    const staticRelativePath = path.normalize(rawStaticRelativePath).replace(/^[/\\]+/, "");
    const hasPathTraversalSegment = staticRelativePath.startsWith("..");
    if (
      staticRelativePath.length === 0 ||
      hasRawLeadingParentSegment ||
      hasPathTraversalSegment ||
      staticRelativePath.includes("\0")
    ) {
      return HttpServerResponse.text("Invalid static file path", { status: 400 });
    }

    const isWithinStaticRoot = (candidate: string) =>
      candidate === staticRoot ||
      candidate.startsWith(staticRoot.endsWith(path.sep) ? staticRoot : `${staticRoot}${path.sep}`);

    let filePath = path.resolve(staticRoot, staticRelativePath);
    if (!isWithinStaticRoot(filePath)) {
      return HttpServerResponse.text("Invalid static file path", { status: 400 });
    }

    const ext = path.extname(filePath);
    if (!ext) {
      filePath = path.resolve(filePath, "index.html");
      if (!isWithinStaticRoot(filePath)) {
        return HttpServerResponse.text("Invalid static file path", { status: 400 });
      }
    }

    const fileInfo = yield* fileSystem.stat(filePath).pipe(Effect.orElseSucceed(() => null));
    if (!fileInfo || fileInfo.type !== "File") {
      const indexPath = path.resolve(staticRoot, "index.html");
      const indexData = yield* fileSystem
        .readFile(indexPath)
        .pipe(Effect.orElseSucceed(() => null));
      if (!indexData) {
        return HttpServerResponse.text("Not Found", { status: 404 });
      }
      return HttpServerResponse.uint8Array(indexData, {
        status: 200,
        contentType: "text/html; charset=utf-8",
      });
    }

    const contentType = Mime.getType(filePath) ?? "application/octet-stream";
    const data = yield* fileSystem.readFile(filePath).pipe(Effect.orElseSucceed(() => null));
    if (!data) {
      return HttpServerResponse.text("Internal Server Error", { status: 500 });
    }

    return HttpServerResponse.uint8Array(data, {
      status: 200,
      contentType,
    });
  }),
);
