# Sparky Flash

Sparky Flash is a lighter build of Sparky. It runs the same core with far fewer
features, so it starts faster and ships less code. It is not a fork: Flash is the
same codebase built with one flag.

## How Flash is built

- One flag, `SPARKY_FLASH=1`, set at build or launch time.
- Web: `vite.config.ts` turns the flag into `import.meta.env.VITE_SPARKY_FLASH`,
  read through `apps/web/src/flash.ts`. Dropped features are gated on `isFlash`,
  so the bundler can tree-shake them out of the Flash build.
- Server: `ServerConfig.flash` in `apps/server/src/config.ts` reads `SPARKY_FLASH=1` (or `--flash`) once at startup and
  skips the dropped services and drivers.
- Regular Sparky builds never set the flag and behave exactly as before.

## What Flash keeps

- Threads, projects, and chat (composer, timeline, streaming).
- Agents and the orchestration path that runs them.
- One provider: the built-in Sparky driver. Claude Code and other drivers are
  not registered in Flash.
- The side-panel browser (preview), without the extras.
- Minimal settings: General, Appearance, Models, Keybindings, Archive.

## What Flash drops

- Commander, teams, and leader/team agent features.
- Browser extras: recording, automation broker, computer use.
- Analytics, telemetry, and usage pages (Settings > Usage).
- Skills menu and plugins (sidebar entry, composer dock, settings page).
- Schedules, pull-request page, MCP settings, memory, personalize, language,
  customization, and voice (read-aloud settings).
- Docs links, whiteboards, and spreadsheets.

Dropped routes redirect to `/` in Flash; dropped settings are hidden from the
settings nav and redirect to `/settings/general`.

## Team split

- Leader: scope, the flag, dropped routes and settings, the web entry, docs,
  integration, and the PR.
- Agent FA (server and agent path): `apps/server` — server flag, single provider
  driver, skip telemetry, MCP extras, plugins, schedules, and relay startup.
- Agent FB (web UI and light shell): `apps/web/src/components` — hide sidebar
  entries, composer dock, skills menu, browser extras, and teams UI behind
  `isFlash`.

Each agent stays in its own area of the shared worktree. Nothing in Flash has
been tested or built yet.

## PR notes

- Status: not tested, typechecked, or built. Every commit used `--no-verify`
  (approved by the user) because the pre-commit hook needs `node_modules`,
  which the shared worktree does not have.
- Gating: web code checks `isFlash` from `apps/web/src/flash.ts`. Server code
  checks `ServerConfig.flash`, and `ws.ts` rejects dropped RPCs with a clear
  "not available in Sparky Flash" error.
- Review first: the `ws.ts` RPC gate, `builtInDrivers.ts` (Sparky only), and
  the settings redirect in `routes/settings.tsx`.
- Known gap: a saved model selection that points at Claude Code shows as
  unavailable in Flash until the user picks a Sparky model.
- Known gap: the desktop shell passes `SPARKY_FLASH` to the server only
  through the inherited environment. There is no separate Flash installer yet.
