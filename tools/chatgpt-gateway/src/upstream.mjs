// Calls the model providers. Three backends:
//   codex      - the signed-in ChatGPT subscription (default), via the same backend Sparky uses
//   openai     - OpenAI API, key read from the local credentials file (OPENAI_API_KEY)
//   anthropic  - Anthropic API, key read from the local credentials file (ANTHROPIC_API_KEY)
// API keys are read from process.env at call time and are never logged or echoed back.
import { refreshCodexCredentials, validCodexCredentials } from "./codexAuth.mjs";

const CODEX_RESPONSES_URL = "https://chatgpt.com/backend-api/codex/responses";
const OPENAI_RESPONSES_URL = "https://api.openai.com/v1/responses";
const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";

export const PROVIDERS = ["codex", "openai", "anthropic"];

const DEFAULT_MODELS = {
  codex: process.env.CHATGPT_GATEWAY_MODEL || "gpt-5.6",
  anthropic: process.env.CHATGPT_GATEWAY_ANTHROPIC_MODEL || "claude-haiku-5-5",
  openai: null, // OpenAI model names change often, so require the caller to name one.
};

const DEFAULT_INSTRUCTIONS = "You are a helpful assistant.";

export function resolveModel(provider, requestedModel) {
  const model = requestedModel || DEFAULT_MODELS[provider];
  if (!model) throw new HttpError(400, "A `model` is required for provider openai.");
  return model;
}

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// messages: [{ role: "system"|"user"|"assistant", content: string }]
export async function complete({ provider, model, messages, maxOutputTokens }) {
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const conversation = messages.filter((m) => m.role !== "system");
  if (provider === "codex") {
    return completeCodex({ model, system, conversation });
  }
  if (provider === "openai") {
    return completeOpenAI({ model, system, conversation, maxOutputTokens });
  }
  if (provider === "anthropic") {
    return completeAnthropic({ model, system, conversation, maxOutputTokens });
  }
  throw new HttpError(400, "Unknown provider.");
}

// ---- ChatGPT subscription (Codex Responses backend, streamed) ----

async function completeCodex({ model, system, conversation }) {
  let credentials = await validCodexCredentials();
  let response = await postCodex(credentials, { model, system, conversation });
  if (response.status === 401) {
    // Access token was revoked or expired early: refresh once and retry.
    credentials = await refreshCodexCredentials(credentials);
    response = await postCodex(credentials, { model, system, conversation });
  }
  if (!response.ok) {
    throw new HttpError(502, `ChatGPT backend returned HTTP ${response.status}. ${await errorDetail(response)}`);
  }
  return readCodexStream(response);
}

function postCodex(credentials, { model, system, conversation }) {
  return fetch(CODEX_RESPONSES_URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${credentials.access}`,
      "chatgpt-account-id": credentials.accountId,
      "OpenAI-Beta": "responses=experimental",
      originator: "sparky",
      accept: "text/event-stream",
      "content-type": "application/json",
      "user-agent": "chatgpt-gateway/0.1",
    },
    body: JSON.stringify({
      model,
      instructions: system || DEFAULT_INSTRUCTIONS,
      input: conversation.map((m) => ({ role: m.role, content: m.content })),
      store: false,
      // The Codex backend only accepts streamed responses.
      stream: true,
    }),
  });
}

async function readCodexStream(response) {
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  let finalText = null;
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let boundary;
    while ((boundary = buffer.indexOf("\n\n")) !== -1) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const data = block
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");
      if (!data || data === "[DONE]") continue;
      const event = JSON.parse(data);
      if (event.type === "response.output_text.delta" && typeof event.delta === "string") {
        text += event.delta;
      } else if (event.type === "response.completed") {
        finalText = textFromResponsesOutput(event.response);
      } else if (event.type === "response.failed" || event.type === "error") {
        const message = event.response?.error?.message || event.message || "unknown error";
        throw new HttpError(502, `ChatGPT response failed: ${String(message).slice(0, 300)}`);
      }
    }
  }
  const reply = text || finalText || "";
  if (!reply) throw new HttpError(502, "ChatGPT returned no text.");
  return reply;
}

// ---- OpenAI API (Responses endpoint, non-streaming) ----

async function completeOpenAI({ model, system, conversation, maxOutputTokens }) {
  const apiKey = requireKey("OPENAI_API_KEY");
  const response = await fetch(OPENAI_RESPONSES_URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      instructions: system || undefined,
      input: conversation.map((m) => ({ role: m.role, content: m.content })),
      max_output_tokens: maxOutputTokens,
      store: false,
    }),
  });
  if (!response.ok) {
    throw new HttpError(502, `OpenAI API returned HTTP ${response.status}. ${await errorDetail(response)}`);
  }
  const payload = await response.json();
  const reply = textFromResponsesOutput(payload);
  if (!reply) throw new HttpError(502, "OpenAI API returned no text.");
  return reply;
}

// ---- Anthropic API (Messages endpoint, non-streaming) ----

async function completeAnthropic({ model, system, conversation, maxOutputTokens }) {
  const apiKey = requireKey("ANTHROPIC_API_KEY");
  const response = await fetch(ANTHROPIC_MESSAGES_URL, {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: maxOutputTokens,
      ...(system ? { system } : {}),
      messages: conversation.map((m) => ({ role: m.role, content: m.content })),
    }),
  });
  if (!response.ok) {
    throw new HttpError(502, `Anthropic API returned HTTP ${response.status}. ${await errorDetail(response)}`);
  }
  const payload = await response.json();
  const reply = (payload.content ?? [])
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("");
  if (!reply) throw new HttpError(502, "Anthropic API returned no text.");
  return reply;
}

// ---- helpers ----

function requireKey(name) {
  const value = process.env[name];
  if (!value) {
    throw new HttpError(
      500,
      `${name} is not set. Add it to your local keys file (see README) or start the gateway with it exported.`,
    );
  }
  return value;
}

function textFromResponsesOutput(response) {
  if (!response) return "";
  if (typeof response.output_text === "string") return response.output_text;
  return (response.output ?? [])
    .filter((item) => item.type === "message")
    .flatMap((item) => item.content ?? [])
    .filter((part) => part.type === "output_text" && typeof part.text === "string")
    .map((part) => part.text)
    .join("");
}

// Short, secret-free error detail from an upstream error body.
async function errorDetail(response) {
  try {
    const body = await response.json();
    const message = body?.error?.message ?? body?.detail ?? body?.error ?? "";
    return typeof message === "string" ? message.slice(0, 300) : "";
  } catch {
    return "";
  }
}
