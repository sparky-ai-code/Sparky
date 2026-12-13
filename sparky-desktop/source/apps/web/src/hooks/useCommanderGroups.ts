import { useMemo } from "react";
import type { CommanderGroupCreateInput, CommanderGroupRecord } from "@sparky/contracts";

import { usePrimaryEnvironmentId } from "../state/environments";
import { useEnvironmentQuery } from "../state/query";
import { serverEnvironment } from "../state/server";
import { useAtomCommand } from "../state/use-atom-command";

/** Commander groups for the primary environment. A Commander may sit in several groups. */
export function useCommanderGroups() {
  const environmentId = usePrimaryEnvironmentId();
  const listQuery = useEnvironmentQuery(
    environmentId === null ? null : serverEnvironment.commanderGroupList({ environmentId, input: {} }),
  );
  const createCommand = useAtomCommand(serverEnvironment.commanderGroupCreate);

  const groups: readonly CommanderGroupRecord[] = useMemo(
    () => listQuery.data?.groups ?? [],
    [listQuery.data],
  );

  return {
    environmentId,
    groups,
    refresh: () => listQuery.refresh(),
    create: (input: CommanderGroupCreateInput) =>
      environmentId === null
        ? Promise.reject(new Error("No environment is connected."))
        : createCommand({ environmentId, input }),
  };
}
