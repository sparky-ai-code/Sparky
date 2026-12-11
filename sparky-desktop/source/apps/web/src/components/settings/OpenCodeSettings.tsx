import { useAtomValue } from "@effect/atom-react";
import { useCallback, useState } from "react";
import { OpenCodeSettings, ProviderDriverKind, ProviderInstanceId } from "@sparky/contracts";
import { LoaderIcon } from "lucide-react";
import * as Schema from "effect/Schema";

import { usePrimarySettings, useUpdatePrimarySettings } from "../../hooks/useSettings";
import { OpenCodeLogo } from "../chat/providerIconUtils";
import { usePrimaryEnvironment } from "../../state/environments";
import { primaryServerProvidersAtom, serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { DraftInput } from "../ui/draft-input";
import { Switch } from "../ui/switch";
import { SettingsRow, SettingsSection } from "./settingsLayout";

const instanceId = ProviderInstanceId.make("opencode");
const decodeConfig = Schema.decodeUnknownSync(OpenCodeSettings);

/**
 * OpenCode setup. Detection runs on the server when the provider is enabled.
 * If OpenCode is missing, the user confirms the npm install before anything runs.
 */
export function OpenCodeProviderSettings() {
  const settings = usePrimarySettings();
  const update = useUpdatePrimarySettings();
  const environment = usePrimaryEnvironment();
  const providers = useAtomValue(primaryServerProvidersAtom);
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const updateProvider = useAtomCommand(serverEnvironment.updateProvider, {
    reportFailure: false,
  });
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installFailed, setInstallFailed] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const snapshot = providers.find((provider) => provider.instanceId === instanceId);
  const explicit = settings.providerInstances[instanceId];
  let config = settings.providers.opencode;
  if (explicit) {
    try {
      config = decodeConfig(explicit.config ?? {});
    } catch {
      // Saving a field below repairs a malformed config.
    }
  }
  const enabled = explicit ? (explicit.enabled ?? true) : settings.providers.opencode.enabled;

  const save = (patch: Partial<Pick<typeof config, "enabled" | "binaryPath">>) => {
    if (!explicit) {
      update({ providers: { ...settings.providers, opencode: { ...settings.providers.opencode, ...patch } } });
      return;
    }
    const { enabled: nextEnabled, ...configPatch } = patch;
    update({
      providerInstances: {
        ...settings.providerInstances,
        [instanceId]: {
          ...explicit,
          ...(nextEnabled !== undefined ? { enabled: nextEnabled } : {}),
          config: { ...config, ...configPatch },
        },
      },
    });
  };

  const refresh = useCallback(async () => {
    if (!environment) return;
    setChecking(true);
    try {
      await refreshProviders({ environmentId: environment.environmentId, input: { instanceId } });
    } finally {
      setChecking(false);
    }
  }, [environment, refreshProviders]);

  const installOpenCode = async () => {
    if (!environment) return;
    setConfirmOpen(false);
    setInstalling(true);
    setInstallFailed(false);
    try {
      const result = await updateProvider({
        environmentId: environment.environmentId,
        input: { provider: ProviderDriverKind.make("opencode"), instanceId },
      });
      setInstallFailed(result._tag === "Failure");
      await refresh();
    } catch {
      setInstallFailed(true);
    } finally {
      setInstalling(false);
    }
  };

  const installed = snapshot?.installed === true;
  const status = installing
    ? "Installing OpenCode…"
    : installFailed
      ? "Install failed. Run `npm install -g opencode-ai` on this environment, then refresh."
      : checking
        ? "Checking OpenCode…"
        : !enabled
          ? "Not set up yet. Sparky can detect OpenCode and list its models."
          : (snapshot?.message ??
            (installed
              ? `${snapshot?.version ?? "OpenCode detected"} · ${snapshot?.models.length ?? 0} models`
              : "Waiting for provider status…"));

  return (
    <>
      <SettingsSection title="OpenCode" icon={<OpenCodeLogo className="size-3.5" />}>
        <SettingsRow
          title="OpenCode CLI"
          description={
            <>
              Runs OpenCode in ACP mode (<code>opencode acp</code>). Models come from your OpenCode
              sign-in; run <code>opencode auth login</code> on this environment if none are listed.
            </>
          }
          status={status}
          control={
            <>
              {!installed && enabled ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!environment || installing}
                  onClick={() => setConfirmOpen(true)}
                >
                  {installing ? <LoaderIcon className="size-3.5 animate-spin" /> : null}
                  Install OpenCode
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!environment || checking || installing}
                  onClick={refresh}
                >
                  Refresh
                </Button>
              )}
              <Switch
                checked={enabled}
                disabled={!environment}
                onCheckedChange={(next) => {
                  save({ enabled: next });
                  if (next) void refresh();
                }}
                aria-label="Enable OpenCode"
              />
            </>
          }
        />
        <details className="border-t border-border/60 px-4 py-3.5 sm:px-5">
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
            Advanced settings
          </summary>
          <div className="-mx-4 mt-3 sm:-mx-5">
            <SettingsRow
              title="Executable"
              description="Override the detected OpenCode executable. Leave blank to use opencode on PATH."
            >
              <DraftInput
                className="mb-4 mt-3"
                aria-label="OpenCode executable"
                placeholder="opencode"
                value={config.binaryPath === "opencode" ? "" : config.binaryPath}
                onCommit={(value) => save({ binaryPath: value.trim() || "opencode" })}
              />
            </SettingsRow>
          </div>
        </details>
      </SettingsSection>
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogPopup className="max-w-md">
          <DialogHeader>
            <DialogTitle>Install OpenCode?</DialogTitle>
            <DialogDescription>
              OpenCode was not found on this environment. Sparky can install it with npm. This runs{" "}
              <code>npm install -g opencode-ai</code>.
            </DialogDescription>
          </DialogHeader>
          <DialogPanel className="text-sm text-muted-foreground">
            Installing does not change your OpenCode sign-in. You can cancel and install it yourself.
          </DialogPanel>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button onClick={installOpenCode}>Install</Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </>
  );
}
