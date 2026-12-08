# Sparky Flash

Sparky Flash is a lighter build of Sparky. It keeps threads, agents, chat, one
provider (Sparky), and the side-panel browser, and drops everything else. The
full scope is in `FLASH.md` at the repository root.

## Running Flash

Set `SPARKY_FLASH=1` for both the web build and the server.

```sh
# web dev server and local server, Flash mode
SPARKY_FLASH=1 pnpm dev

# server only; --flash does the same as the env var
node apps/server/src/bin.ts --flash
```

On Windows PowerShell, set the variable first: `$env:SPARKY_FLASH = "1"`.

The web flag is read at build time, so a Flash web bundle must be built with
`SPARKY_FLASH=1`. The server flag is read once at startup.

## What changes in Flash

- Sidebar: no schedules, pull requests, or plugins entries.
- Composer: no plugin dock or skills menu.
- Settings: General, Appearance, Models, Keybindings, and Archive only. Other
  sections redirect to General.
- Pages: `/plugins`, `/pull-requests`, and `/schedules` redirect to `/`.
- Server: only the Sparky driver is registered, and memory, MCP extras,
  diagnostics, relay, PR review, plugin sessions, and analytics are skipped.

Builds without the flag behave exactly as before.
