# Sparky Teams — v1 draft design

Status: first draft. The UI and the `@Sparky` command layer are real and tested; persistence is local
(`localStorage`) so the whole flow works in one browser profile. Everything marked **Backend** below still
has to be built before two people on two machines can use it.

## What exists in this draft

| Area | Where | State |
| --- | --- | --- |
| Domain model, consent rules, subscription picking | `apps/web/src/teams/teamsModel.ts` | Done, tested |
| `@Sparky` command layer (features, dispatch, model, profile, learning) | `apps/web/src/teams/sparkyAgent.ts` | Done, tested |
| Store (teams, invites, chat) | `apps/web/src/teams/teamsStore.ts` | Local only |
| Identity (Clerk user, dev-only preview identity) | `apps/web/src/teams/useTeamIdentity.ts` | Clerk username not forwarded by auth worker yet |
| Sidebar "Teams" folders, chat icon, invite rows + toast | `components/teams/TeamsSidebarSection.tsx` | Done |
| Team chat page + thread queue | `components/teams/TeamChatPage.tsx` | Done |
| Settings → Teams (sign-in gate, members, consent, features, subscriptions, projects, learned notes) | `components/settings/TeamsSettingsPanel.tsx`, `components/teams/TeamSettingsCard.tsx` | Done |
| Settings → Account (only while signed in) | `components/settings/AccountSettingsPanel.tsx` | Username + email |
| Join dialog with consent warnings | `components/teams/JoinTeamDialog.tsx` | Done |
| Start queued thread on this machine | `teams/useTeamIntegrations.ts` | Opens a real draft thread, user presses send |
| Team repos → member's Sparky memory | `teams/useTeamIntegrations.ts` | Writes via `memoryAdd`, idempotent per team+repo |

## Decisions taken in this draft (change freely)

1. **Consent is per member, per team, and defaults are asymmetric.**
   - Thread dispatch to my machine: **off** until I opt in. Nothing runs until I press send anyway.
   - Sharing my subscription: **off** until I opt in.
   - Using teammates' subscriptions: on.
   - @Sparky learning about me: **on**, opt-out. Opting out deletes what was learned.
2. **Admins change features; everyone can ask @Sparky for threads.** Owner/admin roles only.
3. **Custom features are playbook text**, injected into @Sparky's system prompt. That is how a team adds
   behaviour without a new Sparky release. Built-ins can be toggled but not redefined or removed.
4. **Dispatch never bypasses the target.** A thread is *queued*; the member starts or declines it. @Sparky
   reports who was skipped and why.
5. **Leaving a team** removes the member's shared subscriptions and learned notes.
6. **`@Sparky` model replies run on the requester's machine.** Commands that change state (features, model,
   threads) are deterministic. Any other mention becomes a queued team request. The desktop of the person who
   tagged `@Sparky` claims it, answers with their own provider login (their own subscription), and posts the reply
   to team chat. Nothing runs on the server, and no teammate's credentials are used.

## Clerk

A Clerk application named **Sparky** was created with the Clerk CLI (development instance).
Usernames are enabled, required at sign-up and usable for sign-in (3–30 chars) because invites address a
username. The dev publishable key is in `apps/web/.env.local` (gitignored; public key only).

**Not done:** the renderer still signs in through the existing auth worker's Clerk frame, which points at
the production Clerk instance. To switch to the new app, point the worker's `CLERK_*` config at it and
forward `user.username` in the `session` frame message (the renderer already accepts it).
Organizations are disabled on the new app; see Backend below before enabling.

## Hosted backend (built)

Lives in `apps/account-api` (`src/teams/`, `migrations/002_teams.sql`); see its README for setup.

- **Identity:** Clerk session JWT; the username comes from the signed `username` claim (Clerk session
  claims `{"aud":"sparky-relay","username":"{{user.username}}"}`, already applied to the Sparky dev app).
  Members are keyed by user id, so renames follow.
- **Invites by username:** stored against the lowercase username and matched to the invitee's verified claim.
  Accepting claims the invite and creates the membership in one SQL statement; bad input or a full team
  never consumes the invite.
- **Enforced server-side:** membership isolation (non-members get 404), owner/admin roles, per-member
  consent (thread dispatch, subscription sharing, learning), private learned notes, rate limit (30
  messages/min/user/team), size limits.
- **`@Sparky` commands** run on the server with the same shared code as the client. Dispatch only queues for
  members who consented, and withdrawing consent removes queued work.
- **Realtime:** per-team event log + long-poll (works across instances, no pub/sub needed).
- **Tests:** 38 in account-api (real SQL on PGlite, concurrency, auth with local keys) plus the shared agent
  tests; verified end to end with real Clerk-issued tokens from the Sparky app (two users, invite, join,
  dispatch, long-poll wake-up, forged-token rejection).

### Still to build

- **Shared subscriptions are bookkeeping only.** The API records who shares what and who consents, but no
  turn runs on someone else's plan yet. Doing that safely means executing on the owner's side, never moving
  credentials, and checking provider terms (consumer plans may forbid account sharing).
- **Dispatch delivery:** a member sees queued threads when their app is open (long-poll). There is no push to
  a closed app or OS notification, and no signed message to a specific device.
- **`@Sparky` model replies need the requester's app open.** A request waits in the Convex queue until the
  requester's desktop claims it (polled every 8s). Requests from a closed app stay queued; a claim older than
  3 minutes can be taken over. A reply uses no repository and no tools (`workspaceContext: "none"`).
- **Model must be connected on the requester's machine.** There is no fallback. If the team's model isn't
  connected there, the request fails with a message that names the model.
- **Learned notes in replies are a team setting** (admins, Settings → Teams → "@Sparky replies"). Off by
  default. When on, notes are included in every reply, including replies on a teammate's machine, and go to
  that person's model provider.
- **The owner doesn't need to be online.** Requests are stored in Convex and answered by the requester's own
  app, so nothing in the path depends on the team owner's session or machine.
- **Not deployed.** No Neon database or hosted instance was created. The web app must be pointed at a
  deployed account-api (`VITE_ACCOUNT_API_URL`), and the auth worker must forward `user.username` so the
  desktop session knows it (the server already doesn't depend on that).
- **Invites reach the invitee in about a second** through a per-username version counter that the invitee's
  app long-polls (`GET /v1/invites/events`). The team list is still re-read every 15s as a fallback. Invites
  are not pushed to a closed app. Concurrent edits to team features are last-write-wins.
- Clerk Organizations were not used: usernames, roles and consent live in our own tables so invites can
  address a username and consent can be per member.

## Open questions

- Learned notes are private to the member (they alone see/delete them; `@Sparky what do you know about @x` refuses
  for anyone but x). @Sparky still uses them in everyone's prompts. Is that the right line?
- Should dispatch to a member with consent on require a per-thread confirmation toast, or is the queued
  row enough?
- Do custom features need a review step (admin approval) when a non-admin asks @Sparky for one?
- Prompt-injection: chat text feeds @Sparky's prompt and can spawn threads on other people's machines.
  Needs an allow-list of what dispatched threads may do (e.g. read-only first) before this ships.
