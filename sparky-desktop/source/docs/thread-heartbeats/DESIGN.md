# Thread heartbeats

An agent schedules its own wake-up. The server stores the schedule and sends the
prompt back to the thread as a new turn when it fires. This does not depend on any
provider's scheduler, so Claude, OpenCode, and Codex (through the built-in Sparky
adapter) behave the same. Each provider already attaches the per-thread Sparky MCP
session, which is where the tools come from.

## Data

One row per thread in `thread_heartbeats` (migration `040_ThreadHeartbeats`):
`prompt`, `delay_seconds` (60 to 3600), `recurring`, `active`, `next_fire_at`, and
the last fired and skipped times. `heartbeat_set` upserts the calling thread's row
and marks it active. `heartbeat_clear` sets `active = 0`. The database is the source
of truth and there is no in-memory timer, so a restart loses nothing.

## Tick

A server fiber runs every 10 seconds. It reads up to 100 active rows with
`next_fire_at <= now`, oldest first:

| Thread state | Action | Next fire |
| --- | --- | --- |
| Missing or archived | Deactivate | none |
| Running | Skip, send nothing | recurring: now + delay; one-shot: now + 60s |
| Idle, recurring | Send prompt as a new turn | now + delay |
| Idle, one-shot | Send prompt as a new turn | deactivated |

A recurring beat measures its next interval from when it fires, not from its old
due time, so after an outage it fires once instead of replaying missed beats. A
one-shot beat that lands on a running thread is retried after 60 seconds. Agents
often set a beat and then end their own turn, so dropping it would lose the wake-up.

## Idempotence

Before a turn is sent, the tick claims the row with a compare-and-set on
`next_fire_at` and `active = 1`. If the agent replaced or cleared the heartbeat
mid-tick, the claim matches nothing and the stale beat is dropped. Delivery is
at-most-once: a crash after the claim loses that beat rather than duplicating it.

The turn uses the thread's current runtime mode, interaction mode, and model, read
at fire time, so a heartbeat grants no access the thread does not already have.

## Tools and UI

`heartbeat_set({ delaySeconds, prompt, recurring? })`, `heartbeat_clear({})`, and
`heartbeat_list({})` register through the shared `toolkitRegistration.ts`, which the
threads toolkit also uses. No parameter names a thread, so an agent can only
schedule itself. The tools are also in Sparky Flash.

The chat header shows an active heartbeat as a chip ("Wakes in 4m", or
"Every 5m · next in 3m") with a clear button. The web app polls
`threadHeartbeats.list` every 30 seconds and calls `threadHeartbeats.clear`.

## Out of scope

Several heartbeats per thread, heartbeats that create threads or run commands, and
delays outside 60 seconds to one hour.
