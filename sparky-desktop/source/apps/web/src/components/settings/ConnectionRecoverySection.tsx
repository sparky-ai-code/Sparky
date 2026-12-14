import { useAtomValue } from "@effect/atom-react";
import {
  AVAILABLE_CONNECTION_STATE,
  type ConnectionTarget,
} from "@sparky/client-runtime/connection";
import { useState } from "react";

import { environmentCatalog } from "../../connection/catalog";
import { ensureLocalApi } from "../../localApi";
import { useEnvironmentConnectionState, useEnvironments } from "../../state/environments";
import { environmentShell } from "../../state/shell";
import { useAtomCommand } from "../../state/use-atom-command";
import { ConnectionRecoveryRow, type ConnectionAction } from "./ConnectionRecoveryRow";
import { forgetConnectionPrompt, presentConnectionRecovery } from "./ConnectionRecovery.logic";
import { SettingsSection } from "./settingsLayout";

function ConnectionRow({ target }: { readonly target: ConnectionTarget }) {
  const { environmentId } = target;
  const state = useEnvironmentConnectionState(environmentId).data ?? AVAILABLE_CONNECTION_STATE;
  const network = useAtomValue(environmentCatalog.networkStatusValueAtom);
  const shell = useAtomValue(environmentShell.stateValueAtom(environmentId));
  const view = presentConnectionRecovery(target, state, network, shell);
  const setPaused = useAtomCommand(environmentCatalog.setPaused, { reportFailure: false });
  const retry = useAtomCommand(environmentCatalog.retryNow, { reportFailure: false });
  const forget = useAtomCommand(environmentCatalog.forgetSaved, { reportFailure: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: ConnectionAction) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (
        action === "forget" &&
        !(await ensureLocalApi().dialogs.confirm(forgetConnectionPrompt(target)))
      ) {
        return;
      }
      const result =
        action === "forget"
          ? await forget(target)
          : action === "retry"
            ? await retry(environmentId)
            : await setPaused({ environmentId, paused: action === "pause" });
      if (result._tag === "Failure") {
        setError("Could not " + action + " this connection. Check its status and try again.");
      }
    } catch {
      setError("Could not update this connection. Check its status and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ConnectionRecoveryRow
      label={target.label}
      view={view}
      busy={busy}
      error={error}
      onAction={(action) => void run(action)}
    />
  );
}

export function ConnectionRecoverySection() {
  const { environments } = useEnvironments();
  if (environments.length === 0) return null;
  return (
    <SettingsSection title="Connections">
      {environments.map(({ entry }) => (
        <ConnectionRow key={entry.target.environmentId} target={entry.target} />
      ))}
    </SettingsSection>
  );
}
