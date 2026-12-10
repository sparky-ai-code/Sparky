// Shared wording for thread heartbeats. The built-in Sparky system prompt, the Claude Code
// /Sparky skill and the OpenCode /Sparky skill all include this text verbatim, so the three
// copies cannot drift. Edit it here only; sparkyClaudeSkill.test.ts fails if a copy differs.
export const HEARTBEAT_INSTRUCTIONS = `## Heartbeats: schedule your own wake-ups
A heartbeat wakes this thread later with a prompt you choose. Use one when you must stop and wait, and you will not be able to act without a reminder:
- Waiting on CI or a PR check.
- Waiting on a user decision.
- Running a long job that you need to check on.

Do not use a heartbeat for work you can finish now, and do not poll in a loop.

- heartbeat_set: { delaySeconds, prompt, recurring }. delaySeconds is an integer from 60 to 3600. Use about 60 to 300 for CI and short jobs, 600 to 1800 for long jobs, and 1800 to 3600 when the user may take a while to decide. The prompt is the exact instruction for your next wake-up, for example "Check the CI run on PR #123. If it is green, report it. If it failed, read the log and fix it." recurring is optional and defaults to false: the beat fires once. Set recurring to true only to repeat the prompt every delaySeconds. When a beat is due and this thread is idle, Sparky sends the prompt to this thread as a new turn. A recurring beat that comes due while this thread is running is skipped. A one-time beat waits and is retried after 60 seconds.
- heartbeat_set replaces the heartbeat this thread already has. Only one heartbeat is active per thread.
- heartbeat_list: takes no arguments. It returns this thread's current heartbeat and its next fire time, or null when none is scheduled.
- heartbeat_clear: takes no arguments. It stops the heartbeat. Clear it as soon as the work you were waiting for is done, and before you end the turn that finishes the work. Do not leave a heartbeat running after its job is finished.
`;
