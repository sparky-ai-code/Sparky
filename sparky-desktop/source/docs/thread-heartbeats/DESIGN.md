# Thread heartbeats

An agent schedules its own wake-up. The server stores the schedule and sends the
prompt to the thread as a new turn when it fires. No provider scheduler is involved,
so Claude, OpenCode, and Codex (through the built-in Sparky adapter) behave the same.

**Data.** One row per thread in `thread_heartbeats` (migration 040): prompt, delay
(60 to 3600 s), recurring, active, next fire time. The database is the source of
truth, so a restart loses nothing.

**Tick.** Every 10 s the server reads active rows that are due, oldest first:

| Thread | Action | Next fire |
| --- | --- | --- |
| Missing or archived | Deactivate | none |
| Running | Skip, send nothing | recurring: now + delay; one-shot: now + 60 s |
| Idle | Send prompt as a new turn | recurring: now + delay; one-shot: deactivate |

The clock is read after the thread lookup, so timing reflects when the turn is sent.
A recurring beat counts its next interval from firing, so an outage fires once
instead of replaying missed beats. A one-shot beat that lands on a running thread
is retried after 60 s rather than dropped.

**Idempotence.** Before sending, the tick claims the row with a compare-and-set on
`next_fire_at`. A beat replaced or cleared mid-tick is dropped. Delivery is
at-most-once: a crash after the claim loses that beat instead of duplicating it.
The turn takes the thread's model at acceptance and its current runtime and
interaction modes, so a heartbeat grants no extra access.

**Startup.** The loop starts in the reactor phase, after the provider reactors
subscribe. A beat already due at boot is never published before anyone is listening.

**Tools.** `heartbeat_set({ delaySeconds, prompt, recurring? })`, `heartbeat_clear({})`,
and `heartbeat_list({})`. No parameter names a thread, so an agent only schedules
itself. They are also in Sparky Flash.

**Known limitations.** A thread left `running` by a server crash keeps its beats
skipped until the orchestration turn is settled; settling orphaned turns is a change
to the provider reaper. The idle check and the turn start are two steps, so a user
message in between is not rejected; closing that needs a guard in turn acceptance.
