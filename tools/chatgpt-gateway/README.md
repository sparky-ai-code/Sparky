# chatgpt-gateway (personal use)

A small local HTTP gateway that serves model inference through **your own ChatGPT subscription**,
signed in the same way Sparky signs in its `openai-codex` provider. It also reads your OpenAI and
Anthropic API keys from a local file so your agents and test tools can use them.

This is for your own use on your own machine. It is not a public service, and it has no
multi-user accounts, billing, or sharing features.

> **Terms note.** Routing a consumer ChatGPT subscription through a custom HTTP endpoint may conflict
> with OpenAI's Terms of Use or the usage policies for ChatGPT. Read them before you use this, and
> decide for yourself whether this use is allowed. Nothing here changes what OpenAI permits.
> The gateway also calls a backend that is not a public API and may change or stop working at any time.

## What it does

- `POST /v1/chat` takes a prompt or chat messages and returns the model's reply.
- `provider` selects the backend:
  - `codex` (default): your signed-in ChatGPT subscription.
  - `openai`: the OpenAI API, using `OPENAI_API_KEY` from the local keys file. `model` is required.
  - `anthropic`: the Anthropic API, using `ANTHROPIC_API_KEY` from the local keys file.
- Every `/v1` request needs a bearer token. Requests without a valid token get `401`.
- A per-minute rate limit applies to all requests (default 30 per minute per client address).
- The server binds to `127.0.0.1` by default. No public port is opened.

## Layout

```
bin/gateway.mjs        login | token | status | serve
bin/with-keys.mjs      run a command with the local API keys loaded (keys are never printed)
src/codexAuth.mjs      reads and refreshes the Sparky ChatGPT sign-in
src/upstream.mjs       calls the codex, openai, and anthropic backends
src/server.mjs         HTTP routes, body validation, access log
src/security.mjs       token hashing, constant-time compare, rate limiter
src/config.mjs         paths and the local keys-file loader
```

Requires Node.js 20 or newer. There are no npm dependencies.

## Where secrets live (none of it is in the repo)

| Secret | Location | Notes |
| --- | --- | --- |
| ChatGPT sign-in | `~/.sparky/codex-auth/auth.json` | Written by Sparky's sign-in flow. Same file the Sparky app uses. |
| Gateway token | `~/.sparky/chatgpt-gateway/token.sha256` | Only a SHA-256 hash is stored. The token itself is shown once. |
| API keys | `~/.sparky/keys/api-keys.env` | Local file, `KEY=value` lines. Override the path with `SPARKY_API_KEYS_FILE`. |

`.gitignore` excludes `api-keys.env`, `token.sha256`, and `tools/chatgpt-gateway/.env*`.
Only `api-keys.example.env` (empty values) is tracked.

## 1. Setup

```bash
cd tools/chatgpt-gateway
npm run status          # shows what is present; prints no secret values
```

## 2. Sign in with ChatGPT

The gateway does not implement its own OAuth. `login` runs Sparky's own `openai-codex` sign-in
(`sparky --codex-login`), so the Sparky app and the gateway share one sign-in.

1. Make sure the `sparky` executable is on your PATH, or set `SPARKY_BINARY_PATH` to its full path.
2. Run:
   ```bash
   npm run login
   ```
3. Complete the ChatGPT sign-in in the browser. The token is stored in `~/.sparky/codex-auth/auth.json`.
4. Check it with `npm run status`. The gateway refreshes the access token automatically from then on.

If `SPARKY_CODEX_HOME` is set, Sparky and the gateway both use that folder instead.

## 3. Create the gateway token

```bash
npm run token           # prints a 256-bit token once and stores only its hash
```

Save the token in a password manager. To replace it, run `npm run token -- --rotate`. The old
token stops working immediately.

## 4. Start the gateway

```bash
npm run serve           # http://127.0.0.1:8787
```

Options (environment variables):

| Variable | Default | Meaning |
| --- | --- | --- |
| `CHATGPT_GATEWAY_PORT` | `8787` | Port to listen on |
| `CHATGPT_GATEWAY_HOST` | `127.0.0.1` | Keep this on loopback. Other values print a warning. |
| `CHATGPT_GATEWAY_RATE_LIMIT` | `30` | Requests per minute per client address |
| `CHATGPT_GATEWAY_MODEL` | `gpt-5.6` | Default ChatGPT-subscription model |
| `CHATGPT_GATEWAY_ANTHROPIC_MODEL` | `claude-haiku-5-5` | Default Anthropic model |
| `SPARKY_API_KEYS_FILE` | `~/.sparky/keys/api-keys.env` | Keys file path |

## 5. Call the endpoint

With a prompt (ChatGPT subscription by default):

```bash
curl -s http://127.0.0.1:8787/v1/chat \
  -H "Authorization: Bearer $GATEWAY_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"prompt": "Say hello in five words."}'
```

With chat messages and an API provider:

```bash
curl -s http://127.0.0.1:8787/v1/chat \
  -H "Authorization: Bearer $GATEWAY_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"provider": "anthropic", "messages": [
        {"role": "system", "content": "Be brief."},
        {"role": "user", "content": "What is 2+2?"}]}'
```

Response: `{"provider": "...", "model": "...", "reply": "..."}`.

Status codes: `400` bad body, `401` missing or wrong token, `413` body over 256 KB,
`429` rate limit (see `Retry-After`), `502` upstream error, `500` internal error.
`GET /healthz` returns `{"ok": true}` and needs no token.

## 6. API keys for tests and boxes

Create the keys file once:

```bash
mkdir -p ~/.sparky/keys
cp api-keys.example.env ~/.sparky/keys/api-keys.env
# then edit it and fill in OPENAI_API_KEY and ANTHROPIC_API_KEY
```

Check which keys are visible without printing them:

```bash
npm run keys
```

Run a test command with the keys loaded. Keys are loaded into the child process only, and only
variable names are printed:

```bash
node bin/with-keys.mjs -- npm test
node bin/with-keys.mjs --keys-file /path/to/other.env -- node my-model-check.mjs
```

On Windows, the helper runs the command through the shell, so `npm` works.

**Rocket boxes (or any other box):** a box can read the same keys in either of two ways.
- Set `SPARKY_API_KEYS_FILE` in the box's environment at start, to a keys file that exists on that box.
- Start the box's test or agent command through `bin/with-keys.mjs --`.

Keys that are already exported in the box's environment are never overridden by the file. Keep the
keys file on the box's own disk only. Do not sync it into a repository or a shared folder.

## 7. Expose it over HTTPS (your choice of tunnel)

The gateway listens only on loopback. To reach it from elsewhere, put a tunnel in front of it that
you run and control. Examples of tools people use include Cloudflare Tunnel (`cloudflared`),
Tailscale Serve (tailnet-only), and ngrok. Pick one, follow its docs, and point it at
`http://127.0.0.1:8787`. For example:

```bash
cloudflared tunnel --url http://127.0.0.1:8787
```

Rules for any tunnel:
- Use HTTPS only. Do not expose the plain HTTP port directly.
- Keep the gateway token. A tunnel does not replace it.
- Do not open a router port or bind the gateway to `0.0.0.0`.
- Stop the tunnel when you do not need it.

## Security notes

- The token is compared in constant time, and only its SHA-256 hash is stored.
- Requests are rate limited before authentication, so guessing is throttled.
- Logs contain method, path, status, and latency only. They never contain headers, bodies, or keys.
- Upstream errors are shortened and do not include credentials.
- On Windows, file permissions are not enforced the way they are on POSIX systems. Keep the
  `~/.sparky` folder private to your user account.
- This is a personal tool with no user accounts. Do not share the token.
