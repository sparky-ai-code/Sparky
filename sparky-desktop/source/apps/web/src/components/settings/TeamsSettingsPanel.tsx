import { LogInIcon, UsersIcon } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";

import { useAccountSignIn } from "../../account/AccountAuthProvider";
import { findMember, isValidUsername } from "../../teams/teamsModel";
import { useRemoteTeamsStore } from "../../teams/remoteTeamsStore";
import { useTeamsStore } from "../../teams/teamsStore";
import {
  PREVIEW_IDENTITY_ENABLED,
  setPreviewIdentity,
  useTeamIdentity,
} from "../../teams/useTeamIdentity";
import { JoinTeamDialog } from "../teams/JoinTeamDialog";
import { TeamSettingsCard } from "../teams/TeamSettingsCard";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import type { TeamInvite } from "../../teams/teamsModel";

function SignInGate() {
  const signIn = useAccountSignIn();
  const [previewName, setPreviewName] = useState("");
  const [previewError, setPreviewError] = useState<string | null>(null);

  const submitPreview = (event: FormEvent) => {
    event.preventDefault();
    if (!isValidUsername(previewName)) {
      setPreviewError("3–30 characters: letters, numbers, - or _.");
      return;
    }
    setPreviewError(null);
    setPreviewIdentity(previewName);
  };

  return (
    <SettingsPageContainer>
      <SettingsSection title="Teams" icon={<UsersIcon className="size-3.5" />}>
        <div className="space-y-4 px-4 py-6 sm:px-5" data-testid="teams-signin-gate">
          <div className="space-y-1.5">
            <h3 className="text-sm font-semibold">Sign in to Sparky to use Teams</h3>
            <p className="text-xs leading-5 text-muted-foreground">
              Teams need a Sparky account so teammates can find you by username, invite you, and
              chat. Once you sign in and pick a username, an Account tab appears in Settings.
            </p>
          </div>
          <Button size="sm" onClick={signIn} data-testid="teams-signin-button">
            <LogInIcon className="size-3.5" /> Sign in to Sparky
          </Button>
          {PREVIEW_IDENTITY_ENABLED ? (
            <form
              onSubmit={submitPreview}
              className="space-y-2 rounded-lg border border-dashed border-border p-3"
              data-testid="teams-preview-signin"
            >
              <p className="text-xs font-medium">Dev preview only</p>
              <p className="text-xs leading-5 text-muted-foreground">
                This build is a development build, so you can pretend to be a user in this tab to
                try invites and chat with a second tab. It does not exist in production builds and
                it is not real authentication.
              </p>
              <div className="flex gap-2">
                <Input
                  value={previewName}
                  onChange={(event) => setPreviewName(event.currentTarget.value)}
                  placeholder="username, e.g. alice"
                  aria-label="Preview username"
                  className="max-w-56"
                />
                <Button type="submit" size="sm" variant="outline">
                  Continue as preview user
                </Button>
              </div>
              {previewError ? <p className="text-xs text-destructive">{previewError}</p> : null}
            </form>
          ) : null}
        </div>
      </SettingsSection>
    </SettingsPageContainer>
  );
}

export function TeamsSettingsPanel() {
  const identity = useTeamIdentity();
  const teams = useTeamsStore((state) => state.teams);
  const invites = useTeamsStore((state) => state.invites);
  const createTeam = useTeamsStore((state) => state.createTeam);
  const respondToInvite = useTeamsStore((state) => state.respondToInvite);
  const [name, setName] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<TeamInvite | null>(null);
  const syncError = useRemoteTeamsStore((state) => state.syncError);
  const username = identity.status === "signed-in" ? identity.username : null;

  const myTeams = useMemo(
    () => (username ? teams.filter((team) => findMember(team, username)) : []),
    [teams, username],
  );
  const myInvites = useMemo(
    () =>
      username ? invites.filter((i) => i.toUsername === username && i.status === "pending") : [],
    [invites, username],
  );

  if (identity.status !== "signed-in" || username === null) return <SignInGate />;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void createTeam(name, username).then((result) => {
      if (result.ok) {
        setName("");
        setCreateError(null);
      } else {
        setCreateError(result.message);
      }
    });
  };

  return (
    <SettingsPageContainer>
      {syncError ? (
        <div
          role="alert"
          data-testid="teams-sync-error"
          className="rounded-lg border border-warning/40 bg-warning/8 p-3 text-xs leading-5"
        >
          {syncError.code === "username_required"
            ? "Teams needs a Sparky username. Add one to your Sparky account, then sign in again."
            : syncError.message}
        </div>
      ) : null}
      {myInvites.length > 0 ? (
        <SettingsSection title="Invitations">
          {myInvites.map((invite) => (
            <SettingsRow
              key={invite.id}
              title={invite.teamName}
              description={`@${invite.fromUsername} invited you`}
              control={
                <div className="flex gap-1.5">
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => respondToInvite(invite.id, false)}
                  >
                    Decline
                  </Button>
                  <Button size="xs" onClick={() => setReviewing(invite)}>
                    Review
                  </Button>
                </div>
              }
            />
          ))}
        </SettingsSection>
      ) : null}

      <SettingsSection title="Teams" icon={<UsersIcon className="size-3.5" />}>
        <SettingsRow
          title="Create a team"
          description={
            createError ?? "Teams get their own folder in the sidebar, a team chat, and @Sparky."
          }
          control={
            <form onSubmit={submit} className="flex gap-2">
              <Input
                value={name}
                onChange={(event) => setName(event.currentTarget.value)}
                placeholder="Team name"
                aria-label="Team name"
                data-testid="team-create-name"
                className="w-44"
              />
              <Button
                type="submit"
                size="sm"
                disabled={!name.trim()}
                data-testid="team-create-submit"
              >
                Create
              </Button>
            </form>
          }
        />
      </SettingsSection>

      {myTeams.map((team) => (
        <TeamSettingsCard key={team.id} team={team} username={username} />
      ))}

      <JoinTeamDialog
        invite={reviewing}
        open={reviewing !== null}
        onOpenChange={(open) => {
          if (!open) setReviewing(null);
        }}
        onJoin={(invite, consent) => {
          respondToInvite(invite.id, true, consent);
          setReviewing(null);
        }}
      />
    </SettingsPageContainer>
  );
}
