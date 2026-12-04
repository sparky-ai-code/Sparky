import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import { EnvironmentId, ThreadId } from "@sparky/contracts";
import type { LeaderConfig } from "@sparky/contracts/settings";
import { DEFAULT_LEADER_MASCOT_ID } from "@sparky/contracts/settings";
import { scopeThreadRef } from "@sparky/client-runtime/environment";
import { createModelSelection } from "@sparky/shared/model";
import { useState } from "react";

import {
  useClientSettings,
  usePrimarySettings,
  useUpdateClientSettings,
} from "../../hooks/useSettings";
import {
  getCustomModelOptionsByInstance,
  resolveAppModelSelectionState,
} from "../../modelSelection";
import {
  applyProviderInstanceSettings,
  deriveProviderInstanceEntries,
  sortProviderInstanceEntries,
} from "../../providerInstances";
import { usePrimaryEnvironment } from "../../state/environments";
import { useThread } from "../../state/entities";
import { primaryServerProvidersAtom } from "../../state/server";
import { buildThreadRouteParams } from "../../threadRoutes";
import { LeaderAvatar } from "../leader/LeaderAvatar";
import { useLeaderActions } from "../leader/leaderRuntime";
import { LEADER_MASCOTS, resolveLeaderMascot } from "../leader/mascots";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Switch } from "../ui/switch";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim().length > 0 ? error.message : fallback;
}

function formatLastReorganize(iso: string | null): string {
  if (iso === null) {
    return "never";
  }
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "unknown" : date.toLocaleString();
}

/** Model picker inputs for a leader or a new one, falling back to the app's text model. */
function useLeaderModelOptions(selection: LeaderConfig["modelSelection"] | null) {
  const settings = usePrimarySettings();
  const serverProviders = useAtomValue(primaryServerProvidersAtom);
  const modelState = resolveAppModelSelectionState(
    {
      ...settings,
      textGenerationModelSelection: selection ?? settings.textGenerationModelSelection,
    },
    serverProviders,
  );
  const modelOptionsByInstance = getCustomModelOptionsByInstance(
    settings,
    serverProviders,
    modelState.instanceId,
    modelState.model,
  );
  const instanceEntries = sortProviderInstanceEntries(
    applyProviderInstanceSettings(deriveProviderInstanceEntries(serverProviders), settings),
  );
  return { modelState, modelOptionsByInstance, instanceEntries };
}

function MascotPicker({
  selectedId,
  onSelect,
  label,
}: {
  readonly selectedId: string;
  readonly onSelect: (mascotId: string) => void;
  readonly label: string;
}) {
  return (
    <div
      className="grid grid-cols-6 gap-1.5 p-3 sm:grid-cols-9"
      role="radiogroup"
      aria-label={label}
    >
      {LEADER_MASCOTS.map((mascot) => {
        const selected = mascot.id === selectedId;
        return (
          <button
            key={mascot.id}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={mascot.name}
            title={mascot.name}
            onClick={() => onSelect(mascot.id)}
            className={`flex items-center justify-center rounded-lg border p-1 transition-colors ${
              selected ? "border-primary bg-accent" : "border-border/60 hover:bg-accent/60"
            }`}
          >
            <LeaderAvatar mascotId={mascot.id} state="idle" size={36} still />
          </button>
        );
      })}
    </div>
  );
}

function LeaderSettingsSection({ leader }: { readonly leader: LeaderConfig }) {
  const navigate = useNavigate();
  const { updateLeader, removeLeader, requestReorganize } = useLeaderActions();
  const { modelState, modelOptionsByInstance, instanceEntries } = useLeaderModelOptions(
    leader.modelSelection,
  );
  const threadRef = scopeThreadRef(
    EnvironmentId.make(leader.thread.environmentId),
    ThreadId.make(leader.thread.threadId),
  );
  const threadDetail = useThread(threadRef);
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const handleReorganize = async () => {
    if (!threadDetail) {
      return;
    }
    setPending(true);
    setActionError(null);
    try {
      await requestReorganize(leader, { runtimeMode: threadDetail.runtimeMode });
    } catch (error) {
      setActionError(errorMessage(error, "Could not start the memory pass."));
    } finally {
      setPending(false);
    }
  };

  return (
    <SettingsSection title={leader.name}>
      <MascotPicker
        label={`${leader.name} mascot`}
        selectedId={leader.mascotId}
        onSelect={(mascotId) => updateLeader(leader.id, { mascotId })}
      />
      <SettingsRow
        title="Locked model"
        description="This leader always runs on this model. Changing it moves the leader thread to the new model."
        control={
          <ProviderModelPicker
            activeInstanceId={modelState.instanceId}
            model={modelState.model}
            lockedProvider={null}
            instanceEntries={instanceEntries}
            modelOptionsByInstance={modelOptionsByInstance}
            triggerVariant="outline"
            triggerClassName="min-w-0 max-w-none shrink-0 text-foreground/90 hover:text-foreground"
            onInstanceModelChange={(instanceId, model) =>
              updateLeader(leader.id, {
                modelSelection: createModelSelection(instanceId, model),
              })
            }
          />
        }
      />
      <SettingsRow
        title="Open leader"
        description="Jump to this leader's thread."
        control={
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              void navigate({
                to: "/$environmentId/$threadId",
                params: buildThreadRouteParams(threadRef),
              })
            }
          >
            Open
          </Button>
        }
      />
      <SettingsRow
        title="Reorganize memory"
        description={`Runs a memory pass now. This leader also reorganizes at least every 2 days while idle. Last pass: ${formatLastReorganize(leader.lastReorganizedAt)}.`}
        control={
          <Button
            size="sm"
            variant="outline"
            disabled={
              pending || threadDetail === null || threadDetail?.latestTurn?.state === "running"
            }
            onClick={() => void handleReorganize()}
          >
            {pending ? "Starting..." : "Reorganize now"}
          </Button>
        }
      />
      <SettingsRow
        title="Remove leader"
        description="Stops managing this leader. Its thread stays in your chats."
        control={
          <Button size="sm" variant="outline" onClick={() => removeLeader(leader.id)}>
            Remove
          </Button>
        }
      />
      {actionError ? <p className="px-4 pb-3 text-xs text-destructive">{actionError}</p> : null}
    </SettingsSection>
  );
}

function NewLeaderSection() {
  const enabled = useClientSettings((settings) => settings.leaderEnabled);
  const environmentId = usePrimaryEnvironment()?.environmentId ?? null;
  const { createLeader } = useLeaderActions();
  const [name, setName] = useState("");
  const [mascotId, setMascotId] = useState(DEFAULT_LEADER_MASCOT_ID);
  const [pickedModel, setPickedModel] = useState<LeaderConfig["modelSelection"]>(null);
  const { modelState, modelOptionsByInstance, instanceEntries } =
    useLeaderModelOptions(pickedModel);
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const selectedMascot = resolveLeaderMascot(mascotId);

  const handleCreate = async () => {
    if (!environmentId) {
      return;
    }
    setPending(true);
    setActionError(null);
    try {
      await createLeader({
        environmentId,
        name: name.trim() || "Leader",
        mascotId,
        modelSelection: createModelSelection(modelState.instanceId, modelState.model),
      });
      setName("");
    } catch (error) {
      setActionError(errorMessage(error, "Could not create the leader."));
    } finally {
      setPending(false);
    }
  };

  return (
    <SettingsSection title="New leader">
      <SettingsRow
        title="Name"
        description="Shown on the leader card and as the thread title."
        control={
          <Input
            className="w-48"
            placeholder="Leader"
            value={name}
            maxLength={40}
            onChange={(event) => setName(event.target.value)}
            aria-label="Leader name"
          />
        }
      />
      <MascotPicker
        label="New leader mascot"
        selectedId={selectedMascot.id}
        onSelect={setMascotId}
      />
      <SettingsRow
        title="Locked model"
        description="The new leader runs on this model."
        control={
          <ProviderModelPicker
            activeInstanceId={modelState.instanceId}
            model={modelState.model}
            lockedProvider={null}
            instanceEntries={instanceEntries}
            modelOptionsByInstance={modelOptionsByInstance}
            triggerVariant="outline"
            triggerClassName="min-w-0 max-w-none shrink-0 text-foreground/90 hover:text-foreground"
            onInstanceModelChange={(instanceId, model) =>
              setPickedModel(createModelSelection(instanceId, model))
            }
          />
        }
      />
      <SettingsRow
        title="Create leader"
        description="Creates a new leader thread. Leaders can only be created from this page."
        control={
          <Button
            size="sm"
            disabled={!enabled || !environmentId || pending}
            onClick={() => void handleCreate()}
          >
            {pending ? "Creating..." : "Create leader"}
          </Button>
        }
      />
      {!enabled ? (
        <p className="px-4 pb-3 text-xs text-muted-foreground">
          Turn leaders on above to create one.
        </p>
      ) : null}
      {actionError ? <p className="px-4 pb-3 text-xs text-destructive">{actionError}</p> : null}
    </SettingsSection>
  );
}

export function LeaderSettingsPanel() {
  const enabled = useClientSettings((clientSettings) => clientSettings.leaderEnabled);
  const leaders = useClientSettings((clientSettings) => clientSettings.leaders);
  const updateClientSettings = useUpdateClientSettings();

  return (
    <SettingsPageContainer>
      <SettingsSection title="Leaders">
        <SettingsRow
          title="Enable leaders"
          description="Leaders are long-running agents, each with its own memory, pinned to the top of the sidebar. They can start projects and threads and change Sparky settings for you. Turn this off to hide them and pause their memory passes."
          control={
            <Switch
              checked={enabled}
              onCheckedChange={(checked) =>
                updateClientSettings({ leaderEnabled: Boolean(checked) })
              }
              aria-label="Enable leaders"
            />
          }
        />
      </SettingsSection>

      {leaders.map((leader) => (
        <LeaderSettingsSection key={leader.id} leader={leader} />
      ))}

      <NewLeaderSection />
    </SettingsPageContainer>
  );
}
