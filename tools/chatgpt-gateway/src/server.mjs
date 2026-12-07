// HTTP server. One inference endpoint (POST /v1/chat), one unauthenticated health check
// that reveals nothing, and everything else is 404. Every /v1 request needs the bearer token.
import { createServer } from "node:http";

import { HttpError, PROVIDERS, complete, resolveModel } from "./upstream.mjs";
import { MinuteRateLimiter, bearerTokenFrom, tokenMatchesHash } from "./security.mjs";

const MAX_BODY_BYTES = 256 * 1024;
const MAX_MESSAGES = 100;
const MAX_TOTAL_CHARS = 200_000;
const ROLES = new Set(["system", "user", "assistant"]);

export function createGatewayServer({ tokenHash, requestsPerMinute, maxOutputTokens = 2048 }) {
  const limiter = new MinuteRateLimiter(requestsPerMinute);

  return createServer(async (request, response) => {
    const started = Date.now();
    const url = new URL(request.url ?? "/", "http://gateway.local");
    const clientKey = request.socket.remoteAddress ?? "unknown";
    let status = 500;
    try {
      // Rate limit every request, including unauthenticated ones, so guessing is throttled too.
      const limit = limiter.allow(clientKey);
      if (!limit.allowed) {
        status = 429;
        return send(response, status, { error: "Rate limit exceeded." }, {
          "retry-after": String(limit.retryAfterSeconds),
        });
      }

      if (request.method === "GET" && url.pathname === "/healthz") {
        status = 200;
        return send(response, status, { ok: true });
      }

      if (request.method === "POST" && url.pathname === "/v1/chat") {
        const token = bearerTokenFrom(request.headers.authorization);
        if (!tokenMatchesHash(token, tokenHash)) {
          status = 401;
          return send(response, status, { error: "Unauthorized." }, {
            "www-authenticate": 'Bearer realm="chatgpt-gateway"',
          });
        }
        const body = parseChatBody(await readBody(request));
        const model = resolveModel(body.provider, body.model);
        const reply = await complete({
          provider: body.provider,
          model,
          messages: body.messages,
          maxOutputTokens,
        });
        status = 200;
        return send(response, status, { provider: body.provider, model, reply });
      }

      status = 404;
      return send(response, status, { error: "Not found." });
    } catch (error) {
      if (error instanceof HttpError) {
        status = error.status;
        return send(response, status, { error: error.message });
      }
      // Log the error class only: messages may include paths or upstream details.
      console.error(`[gateway] internal error: ${error?.name ?? "Error"}`);
      status = 500;
      return send(response, status, { error: "Internal error. Check the gateway console." });
    } finally {
      // Access log: method, path, status, latency. No headers, no bodies, no tokens.
      console.log(`${new Date().toISOString()} ${request.method} ${url.pathname} ${status} ${Date.now() - started}ms`);
    }
  });
}

function send(response, status, payload, extraHeaders = {}) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...extraHeaders,
  });
  response.end(JSON.stringify(payload));
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new HttpError(413, "Request body too large."));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

// Accepts either { messages: [{role, content}] } or { prompt: "..." }.
export function parseChatBody(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HttpError(400, "Body must be JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HttpError(400, "Body must be a JSON object.");
  }
  const provider = parsed.provider ?? "codex";
  if (!PROVIDERS.includes(provider)) {
    throw new HttpError(400, `provider must be one of: ${PROVIDERS.join(", ")}.`);
  }
  if (parsed.model !== undefined && (typeof parsed.model !== "string" || parsed.model.length > 200)) {
    throw new HttpError(400, "model must be a short string.");
  }

  let messages;
  if (typeof parsed.prompt === "string") {
    messages = [{ role: "user", content: parsed.prompt }];
  } else if (Array.isArray(parsed.messages)) {
    messages = parsed.messages;
  } else {
    throw new HttpError(400, "Provide either `prompt` (string) or `messages` (array).");
  }

  if (messages.length === 0 || messages.length > MAX_MESSAGES) {
    throw new HttpError(400, `messages must contain 1 to ${MAX_MESSAGES} items.`);
  }
  let total = 0;
  for (const message of messages) {
    if (!message || typeof message !== "object" || !ROLES.has(message.role)) {
      throw new HttpError(400, "Each message needs role: system, user, or assistant.");
    }
    if (typeof message.content !== "string") {
      throw new HttpError(400, "Each message content must be a string.");
    }
    total += message.content.length;
  }
  if (total > MAX_TOTAL_CHARS) throw new HttpError(400, "Conversation is too long.");
  if (!messages.some((m) => m.role !== "system")) {
    throw new HttpError(400, "At least one user or assistant message is required.");
  }

  return {
    provider,
    model: parsed.model,
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
  };
}
