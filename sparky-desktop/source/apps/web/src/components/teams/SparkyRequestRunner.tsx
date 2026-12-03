import * as Cause from "effect/Cause";
import { useEffect, useRef } from "react";

import type { ServerProvider } from "@sparky/contracts";

import { useServerConfigs } from "../../state/entities";
import { usePrimaryEnvironment } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand as useWebAtomCommand } from "../../state/use-atom-command";
import { pickRunnerModelSelection } from "../../teams/sparkyRunner";
import { sparkyRequestsApi, type SparkyRequestDto } from "../../teams/teamsApi";
import { useTeamIdentity } from "../../teams/useTeamIdentity";

const POLL_MS = 8_000;
const noModelMessage = (model: string) =>
  `This machine doesn't have ${model} connected, so I couldn't answer. Connect it in Settings → Models, then mention @Sparky again.`;

function failureMessage(cause: Cause.Cause<unknown>): string {
  const error = Cause.squash(cause);
  return error instanceof Error && error.message.trim()
    ? error.message.trim().slice(0, 300)
    : "The model call failed.";
}

/**
 * Answers team @Sparky requests addressed to this user. The answer runs on this
 * machine through the user's own provider login (their own subscription), and
 * the reply is posted back to team chat. Renders nothing.
 */
export function SparkyRequestRunner() {
  const identity = useTeamIdentity();
  const enabled = identity.status === "signed-in" && identity.backend === "remote";
  const environment = usePrimaryEnvironment();
  const environmentId = environment?.environmentId ?? null;
  const serverConfigs = useServerConfigs();
  const providers: ReadonlyArray<ServerProvider> =
    environmentId === null ? [] : (serverConfigs.get(environmentId)?.providers ?? []);
  const runChatReply = useWebAtomCommand(serverEnvironment.textGenerateChatReply, {
    reportFailure: false,
  });

  // The poll loop reads the latest values through a ref so it never restarts on re-render.
  const latest = useRef({ environmentId, providers, runChatReply });
  useEffect(() => {
    latest.current = { environmentId, providers, runChatReply };
  });

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let running = false;
    const inFlight = new Set<string>();

    const finish = (request: SparkyRequestDto, outcome: { text: string } | { error: string }) =>
      sparkyRequestsApi.complete(request.teamId, request.requestId, outcome).catch(() => undefined);

    const answer = async (request: SparkyRequestDto) => {
      // A 409 means another tab or device claimed it first, so there is nothing to do.
      const claimed = await sparkyRequestsApi.claim(request.teamId, request.requestId).catch(() => null);
      if (!claimed) return;

      const { environmentId: envId, providers: available, runChatReply: run } = latest.current;
      const selection = envId === null ? null : pickRunnerModelSelection(available, claimed.model);
      if (envId === null || selection === null) {
        await finish(request, { error: noModelMessage(claimed.model) });
        return;
      }
      const result = await run({
        environmentId: envId,
        input: {
          modelSelection: selection,
          systemPrompt: claimed.systemPrompt,
          prompt: claimed.prompt,
        },
      });
      if (result._tag === "Success") {
        await finish(request, { text: result.value.text });
      } else {
        await finish(request, { error: failureMessage(result.cause) });
      }
    };

    const tick = async () => {
      if (stopped || running) return;
      running = true;
      try {
        const { requests } = await sparkyRequestsApi.pending();
        for (const request of requests) {
          if (stopped) return;
          if (inFlight.has(request.requestId)) continue;
          inFlight.add(request.requestId);
          try {
            await answer(request);
          } finally {
            inFlight.delete(request.requestId);
          }
        }
      } catch {
        // Offline or signed out: try again on the next tick.
      } finally {
        running = false;
      }
    };

    void tick();
    const timer = window.setInterval(() => void tick(), POLL_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [enabled]);

  return null;
}
