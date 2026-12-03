import { isProviderAvailable, type ModelSelection, type ServerProvider } from "@sparky/contracts";

/**
 * Finds the provider instance on this machine that serves the team's model. The
 * reply uses the requester's own provider login, so it is always the requester's
 * subscription, never a teammate's.
 *
 * There is deliberately no fallback to another model. If the team's model isn't
 * connected here, this returns null and the request fails with a message.
 */
export function pickRunnerModelSelection(
  providers: ReadonlyArray<ServerProvider>,
  teamModel: string,
): ModelSelection | null {
  for (const provider of providers) {
    if (!provider.enabled || !isProviderAvailable(provider)) continue;
    if (provider.models.some((model) => model.slug === teamModel)) {
      return { instanceId: provider.instanceId, model: teamModel };
    }
  }
  return null;
}
