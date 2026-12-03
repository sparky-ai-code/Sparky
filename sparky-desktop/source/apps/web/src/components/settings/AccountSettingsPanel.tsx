import { UserRoundIcon } from "lucide-react";

import { findMember } from "../../teams/teamsModel";
import { useTeamsStore } from "../../teams/teamsStore";
import { setPreviewIdentity, useTeamIdentity } from "../../teams/useTeamIdentity";
import { Button } from "../ui/button";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";

export function AccountSettingsPanel() {
  const identity = useTeamIdentity();
  const teams = useTeamsStore((state) => state.teams);

  if (identity.status !== "signed-in") {
    return (
      <SettingsPageContainer>
        <SettingsSection title="Account" icon={<UserRoundIcon className="size-3.5" />}>
          <p className="px-4 py-3.5 text-xs text-muted-foreground sm:px-5">
            Sign in to Sparky from Settings → Teams to see your account.
          </p>
        </SettingsSection>
      </SettingsPageContainer>
    );
  }

  const teamCount = teams.filter((team) => findMember(team, identity.username)).length;
  return (
    <SettingsPageContainer>
      <SettingsSection title="Account" icon={<UserRoundIcon className="size-3.5" />}>
        <SettingsRow
          title="Username"
          description={
            identity.usernameDerived
              ? "Teammates invite you by this name. Pick a permanent username in your Sparky account once it's available."
              : "Teammates invite you by this name."
          }
          control={
            <span data-testid="account-username" className="font-mono text-sm">
              @{identity.username}
            </span>
          }
        />
        {identity.email ? (
          <SettingsRow
            title="Email"
            description="Used for sign-in only."
            control={<span className="text-sm">{identity.email}</span>}
          />
        ) : null}
        <SettingsRow
          title="Teams"
          description="Teams you belong to."
          control={<span className="text-sm">{teamCount}</span>}
        />
        {identity.source === "preview" ? (
          <SettingsRow
            title="Dev preview identity"
            description="You're using the development-only preview identity for this tab, not a real account."
            control={
              <Button size="xs" variant="outline" onClick={() => setPreviewIdentity(null)}>
                Exit preview
              </Button>
            }
          />
        ) : null}
      </SettingsSection>
    </SettingsPageContainer>
  );
}
