# Commanders: spec sheet

Status: agreed in interview with the product owner, and implemented on `main`. Notes marked **As built** describe the shipped behaviour where it adds detail to the spec.
TODO(owner): The build-time rule "Shared branch: `commander/shared`, all contributing threads work in one worktree" was removed because the feature is built. The branch still exists on origin. Confirm whether the note should return.

## 1. Summary

A **Commander** is a regular Sparky thread the user promotes from the thread's three-dot menu. A Commander keeps its history, gets a custom icon instead of the provider icon, and is pinned to the top of the sidebar. Its special abilities are that it can run background threads, manage triggers, change settings, and keep its own memory.

Commanders are for **public users**. The feature must be production-ready and must not depend on anything specific to the developer's machine: no hardcoded paths, accounts, installed tools, or local setup. A fresh install must work with no manual steps beyond what any user does.

## 2. Promotion and identity

- Any thread can be promoted to a Commander from its three-dot menu. Promotion is reversible (un-command).
- Commander has a custom icon:
  - choose from a built-in Lucide icon set, or
  - upload an image, which is resized to a small square.
- Commanders are pinned to the top of the sidebar, above other threads.
- **Un-command** stops the Commander's triggers and scheduled memory runs. It keeps the memory file and the activity log so the user can still read them.
- **Delete Commander** removes its triggers and schedule. It asks whether to also delete:
  - the memory file,
  - the activity log, and
  - the background threads it started.
  Each of these is a separate choice. Background threads are only deleted if the user confirms.

## 3. Background threads

- A Commander can summon any number of background threads.
- Background threads never send "done" or other notifications.
- Background threads never appear in the sidebar or the chat. They are visible only in the Commander's activity log.
- The Commander is the only party that receives their results.
- Requests from a background thread that do **not** need the user are handled by the Commander, with no UI change.
- Requests that need the user (see section 5) are shown to the user directly.
- **As built:** A Commander starts its threads hidden by default. Omitting `hidden`, or passing `hidden: true`, creates a hidden thread. A visible thread (`hidden: false`) is allowed only when the user's latest chat message contains the word "visible". Inbox turns never count as the user's request.

## 3a. Commander inbox

- Each Commander has an **inbox**. Any agent that wants to reply to the Commander or send it a message sends it to the inbox, not directly to the Commander's turn.
- Messages are processed **in arrival order (first in, first out)**.
- The Commander handles **one message at a time**. It finishes the current message before it starts the next one.
- A message arriving while the Commander is busy is **queued, not interrupting**. The current message is never cut off to make room for a newer one.
- Queued messages are visible in the activity log with their status (queued, handling, done).
- The inbox is the only way agents reach a Commander. This keeps a busy background fleet from flooding the Commander.
- **As built (wake-ups):**
  - An agent outcome (finished, blocked, or failed) is written to the Commander's hidden inbox. The Commander is then woken to read it.
  - At most one wake waits per Commander. A request made while a wake is already waiting joins that wake.
  - A wake never starts while the Commander is running. It starts once the Commander is idle.
  - Right before its turn starts, a wake checks for unread inbox messages. If there are none, no turn starts and no divider is shown.
  - A wake's turn reads the inbox with `sparky_inbox_check`.
  - Only Commander threads show the "continued working" divider, labelled with the thread name.
  - TODO(owner): The V2 brief says "one wake per message". The code merges waiting requests into one wake (`makeCommanderWakeGate`). Confirm which behaviour is intended.

## 4. Autonomy

The Commander acts on its own for:

- creating, changing, and deleting triggers;
- running commands and scheduled work;
- changing Sparky settings, including appearance and layout settings, and provider and model configuration;
- writing its own memory file and reorganizing it;
- silently retrying triggered threads;
- sorting output into the activity log;
- promoting threads **it created** to Commanders.

Every action taken on its own is logged (section 9).

## 5. What needs the user first

The Commander must ask the user before:

- **Creating a new project** (it adds a folder to the machine).
- **Entering or changing a secret**, such as an API key or credentials. The Commander reports that it is waiting and never handles the secret itself. It can still select a provider, pick a model, and change non-secret options.
- **Payments.**
- **Deleting data.**
- **Sending anything outside the machine.**
- **Running admin or elevated commands.**
- **Promoting a thread the user started.** Only threads the Commander created may be promoted without asking.

## 6. Memory

- Each Commander has a plain Markdown file named **`Sparky-Commander.md`** (hyphen, no underscore), stored in that Commander's own folder. Commanders do not share memory.
- Sections:
  - `## Liked`
  - `## Disliked`
  - `## Rejected`
- The file is reorganized **daily at 05:00 local time**. The schedule is user-configurable (time and interval).
  - **As built:** The user can change the time, the interval in days, and turn the schedule off. After a failed run, the next run is retried one hour later.
- The Commander reads the file at the start of each turn.
- When the user says "more" or "less" about something, the Commander records it as a preference under "liked" or "disliked".
- Changing a numeric setting, such as the retry count, happens only when the user names that setting directly (for example, "try more times").
- The user can open and edit the file directly.
- **As built (operating rules):** The file starts with a `# Sparky Commander memory` heading and an "Operating rules" block. The rules are refreshed each time the file is read, and older rule lines are removed. They tell the Commander to delegate work to background agents, answer inbox messages one at a time, use the named models, never spawn Claude Code subagents, keep agent-to-agent messages out of the user's chat, and save the user's complaints to the memory file.
  - TODO(owner): The rules say the user is told in chat when a watched agent finishes, is blocked, or fails. Section 3 says background threads never send "done" notifications. Confirm which is intended.
  - TODO(owner): The rules mention the development team ("the A, B and C team", "one shared worktree"). Public users should not see developer-specific text (section 10). Confirm and reword.

## 7. Triggers

- A trigger fires when a thread finishes.
- When a triggered thread finishes, the Commander checks its output against what the user asked for.
  - If it matches, the result goes to the activity log, and the display mode decides whether the user sees it.
  - If it does not match, the Commander sends the thread a follow-up and retries silently, up to **3 times**.
- After 3 failed retries, or if the thread errors, the result is shown in the user's chat.
- Each trigger has a display mode:
  - **Show everything**,
  - **Show only failures**, or
  - **Show nothing**.
- **Errors always show**, whatever the display mode.

## 8. Settings

Commanders can change any setting a user can change in the Settings screen, with one exception:

- Appearance and layout settings (theme, sidebar, font, panel layout) **are** changeable by Commanders.

Commanders must not be able to enter or change secrets (see section 5).

- **As built:** Commanders change settings only through an allow-list. Each change is logged with its previous value, so the user can roll it back. A change that sends data off the machine, turns off a confirmation or grants a capability, or touches a secret is held for the user.

This rule also applies to the upcoming Sparky feature that lets Sparky customize its interface (open PR #156, "let Sparky customize its own UI and add MCP servers live"). Its UI-customization actions must be available to Commanders under the same rules. This is a follow-up, not part of the first implementation.

## 9. Activity log

For each background thread, the log records:

- the trigger or request that started it,
- when it finished,
- whether its output matched what the user asked for,
- how many silent retries it took, and
- anything escalated to the user.

The log is the only place background threads are visible. It is not shown in the sidebar.

## 10. Production requirements

- **No dependence on the developer's device.** Nothing may depend on personal paths, accounts, installed tools, or local setup. The feature must work on any user's machine on a fresh install.
- Failed background threads, failed retries, and corrupt memory files degrade cleanly and surface to the user. They must not crash the app or lose data.
- Tests cover the autonomy rules, the trigger retry flow, the display modes, and the memory schedule.

## 11. Out of scope for the first implementation

- The PR #156 UI-customization follow-up (section 8) is a separate follow-up.
- Anything not listed above.

## 12. Open items

None. Every branch of the interview is settled. Any new question goes back to the product owner before it is implemented.

The TODO(owner) notes above are open questions from the V2 docs review. They are not interview items. Each one needs the owner's answer before the docs are final.
