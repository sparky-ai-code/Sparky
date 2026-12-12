# Commanders: spec sheet

Status: agreed in interview with the product owner, and implemented on `main`. This sheet describes the behaviour on `main` for Sparky V2. Lines marked **TODO (owner)** could not be confirmed from the code and need the product owner.

## 1. Summary

A **Commander** is a regular Sparky thread the user promotes from the thread's three-dot menu. A Commander keeps its history, gets a custom icon instead of the provider icon, and is pinned to the top of the sidebar. Its special abilities are that it can run background threads, manage triggers, change settings, and keep its own memory.

One Commander chat works across many projects. It can start and manage threads in any project the user has, and in project-free chats (`sparky_thread_create` with a `projectId`, or no `projectId` for the Commander's own project). One limit applies: `sparky_threads_list` with `includeHidden` and `sparky_thread_read` on a hidden thread only reach hidden threads in the Commander's own project.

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
- **Re-command** (three-dot menu of a Commander) starts a fresh Commander thread. The old Commander writes a handover summary in a hidden turn. The new thread gets that summary and the recent messages, then takes over the memory file, activity log, icon, and triggers. The old thread stays in the thread list as an inactive backup. If the handover fails, the old Commander stays active. The menu item shows "done" for a moment when it finishes.

## 3. Background threads

- A Commander can summon any number of background threads.
- **Hidden by default.** A thread a Commander starts with `sparky_thread_create` is hidden when `hidden` is omitted or `true`. A visible thread (`hidden: false`) is allowed only when the user's latest chat message (not an inbox message) contains the word "visible". Otherwise the call is rejected. Threads started by anyone other than a Commander are not affected.
- Background threads never send "done" or other notifications.
- Background threads never appear in the sidebar or the chat. The user sees them only in the Commander's activity log. The Commander can find them with `sparky_threads_list` (`includeHidden: true`) and read them with `sparky_thread_read`, within its own project (see section 1).
- The Commander is the only party that receives their results.
- **Status is automatic.** The Commander watches every background thread it starts or messages. When one finishes, is blocked (waiting for approval or an answer), or fails (session error or stop, or still running after one hour of 5-minute checks), a report goes to the Commander's inbox (section 3a). A finished thread also gets a `Thread <id> finished` entry unless it already messaged the Commander in that turn.
- Requests from a background thread that do **not** need the user are handled by the Commander, with no UI change.
- Requests that need the user (see section 5) are passed on to the user by the Commander. **TODO (owner):** the operating rules tell the Commander that the user is told about blocked and failed agents in chat "automatically", but on `main` these reports go to the hidden inbox and the Commander decides what to post. Confirm which is intended.

## 3a. Commander inbox

- Each Commander has a hidden **inbox**. An agent that replies to the Commander or sends it a message (`sparky_thread_message`, `sparky_thread_steer`) writes to the inbox. The message does not start a turn and does not appear in the Commander's chat.
- The Commander reads and clears its inbox with `sparky_inbox_check`. The messages go only to the model. They are not shown to the user.
- **Wake-ups.** Each inbox write asks for a wake-up. A wake-up is a hidden turn that tells the Commander to call `sparky_inbox_check`. The rules:
  - **One wake per message.** Repeated requests for the same unread messages collapse into one wake-up. A message that has already been read never causes another one.
  - **No wake for an empty inbox.** The unread count is checked when the wake is requested, again when it reaches the front of the queue, and once more right before its turn starts. If nothing is unread, no turn starts.
  - **Wakes wait until the Commander is free.** A wake never starts while a Commander turn is running. It waits until that turn ends. If the Commander stays busy for more than 10 minutes, the wake fails with an error and starts no turn.
  - The wake prompt stays out of the chat on desktop and mobile, and the wake turn's replies stay hidden on desktop.
- Inbox turns run **in arrival order (first in, first out)**, **one at a time**. A message arriving while the Commander is busy is **queued, not interrupting**. A turn that runs longer than 10 minutes fails, and the queue moves on.
- Queued inbox turns are visible in the activity log with their status (queued, handling, done, failed).
- The inbox is the only way agents reach a Commander. This keeps a busy background fleet from flooding the Commander.

## 3b. Continued-working divider

- When a wake-up turn starts after the Commander's last visible reply has finished, the chat shows a divider: "<Commander name> continued working".
- The divider sits after that reply and before the next visible row. A run of wake-ups with no visible message between them gets one divider.
- No divider is shown while the reply is still running, after a newer user message, or outside a Commander thread. A wake that starts no turn (empty inbox) draws no divider.
- It uses the chat's body font. The line and label are black in light mode and the theme foreground colour in dark mode.
- Known limit: in threads longer than 200 messages, only the newest 100 are loaded at first. If the last visible reply is outside that window, the divider appears only after older messages load.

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

- Each Commander has a plain Markdown file named **`Sparky-Commander.md`** (hyphen, no underscore), stored in that Commander's own folder: `<Sparky userdata>/commanders/<commander-thread-id>/Sparky-Commander.md`. Commanders do not share memory. The same folder holds `activity.jsonl` (the activity log) and the uploaded icon, if any.
- The file starts with the title `# Sparky Commander memory` and the **operating rules**, then these sections:
  - `## Liked`
  - `## Disliked`
  - `## Rejected`
- **Operating rules.** Sparky writes the rules at the top of the file and refreshes them whenever the file is read for a turn, so every Commander has the current rules. Old rule lines are removed. Other text the user adds is kept. The rules tell the Commander, among other things, to coordinate hidden background agents instead of doing the work itself, to read its inbox and handle messages one at a time, to start agents hidden, to keep agent-to-agent messages and technical details out of the user's chat, to report with short summaries, and to save what annoys the user to this file.
- **TODO (owner):** the operating rules name fixed models (`claude-haiku-5-5` for implementation, `claude-opus-5-5` for design and review). Confirm this is intended for public users.
- The file is reorganized **daily at 05:00 local time**: duplicate bullets are removed, the three sections are kept in order, and unknown text is kept. **TODO (owner):** the scheduler supports another time and interval, but no setting, tool, or screen on `main` lets the user change it. Confirm whether "user-configurable" is still in scope.
- The Commander reads the file at the start of each turn. The memory is passed as data, not as instructions, so it cannot override the user's message.
- The file can be at most 1 MB. If the file cannot be read, the turn runs without memory, and the file is backed up before Sparky next writes or reorganizes it.
- When the user says "more" or "less" about something, the Commander records it as a preference under "liked" or "disliked".
- Changing a numeric setting, such as the retry count, happens only when the user names that setting directly (for example, "try more times").
- The user can open and edit the file directly.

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

This rule also applies to the feature that lets Sparky customize its interface (PR #156, "let Sparky customize its own UI and add MCP servers live", now merged; tools `sparky_ui_get`, `sparky_ui_update`, `sparky_ui_restore`). Its UI-customization actions must be available to Commanders under the same rules. **TODO (owner):** confirm whether the Commander follow-up for these tools is done; it could not be confirmed from the Commander code.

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

The interview is settled. These items need the product owner (each is marked **TODO (owner)** above):

- Section 3: whether blocked and failed agents should reach the user's chat directly, or only through the Commander.
- Section 6: the fixed model names in the operating rules.
- Section 6: whether the memory schedule should be user-configurable, since no control for it exists on `main`.
- Section 8: whether the UI-customization tools are wired for Commanders.

Any new question goes back to the product owner before it is implemented.
