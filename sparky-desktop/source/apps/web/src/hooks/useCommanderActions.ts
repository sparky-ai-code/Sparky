import { useMemo } from "react";
import type {
  CommanderDeleteInput,
  CommanderIconInput,
  CommanderPromoteInput,
  CommanderRecord,
} from "@sparky/contracts";

import { usePrimaryEnvironmentId } from "../state/environments";
import { useEnvironmentQuery } from "../state/query";
import { serverEnvironment } from "../state/server";
import { useAtomCommand } from "../state/use-atom-command";

/**
 * Commander list and actions for the primary environment. The sidebar uses
 * `commanderThreadIds` to pin Commanders and to choose which menu items to show.
 */
export function useCommanderActions() {
  const environmentId = usePrimaryEnvironmentId();
  const listQuery = useEnvironmentQuery(
    environmentId === null
      ? null
      : serverEnvironment.commanderList({ environmentId, input: {} }),
  );
  const promoteCommand = useAtomCommand(serverEnvironment.commanderPromote);
  const setIconCommand = useAtomCommand(serverEnvironment.commanderSetIcon);
  const uncommandCommand = useAtomCommand(serverEnvironment.commanderUncommand);
  const recommandCommand = useAtomCommand(serverEnvironment.commanderRecommand);
  const deleteCommand = useAtomCommand(serverEnvironment.commanderDelete);

  const commanders: readonly CommanderRecord[] = useMemo(
    () => listQuery.data?.commanders ?? [],
    [listQuery.data],
  );
  const commanderThreadIds = useMemo(
    () => new Set(commanders.filter((commander) => commander.active).map((c) => c.threadId)),
    [commanders],
  );
  const commanderIcons = useMemo(
    () =>
      new Map(
        commanders
          .filter((commander) => commander.active)
          .map((commander) => [commander.threadId, commander.icon] as const),
      ),
    [commanders],
  );

  return {
    environmentId,
    commanders,
    commanderThreadIds,
    commanderIcons,
    refresh: () => listQuery.refresh(),
    promote: (input: CommanderPromoteInput) =>
      environmentId === null
        ? Promise.reject(new Error("No environment is connected."))
        : promoteCommand({ environmentId, input }),
    setIcon: (threadId: string, icon: CommanderIconInput) =>
      environmentId === null
        ? Promise.reject(new Error("No environment is connected."))
        : setIconCommand({ environmentId, input: { threadId, icon } }),
    recommand: (threadId: string) =>
      environmentId === null
        ? Promise.reject(new Error("No environment is connected."))
        : recommandCommand({ environmentId, input: { threadId } }),
    uncommand: (threadId: string) =>
      environmentId === null
        ? Promise.reject(new Error("No environment is connected."))
        : uncommandCommand({ environmentId, input: { threadId } }),
    remove: (input: CommanderDeleteInput) =>
      environmentId === null
        ? Promise.reject(new Error("No environment is connected."))
        : deleteCommand({ environmentId, input }),
  };
}
