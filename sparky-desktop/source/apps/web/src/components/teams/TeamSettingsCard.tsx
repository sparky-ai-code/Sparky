import { useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";

import {
  TEAM_MODEL_OPTIONS,
  findMember,
  isValidUsername,
  pickSubscription,
  type SubscriptionProvider,
  type Team,
} from "../../teams/teamsModel";
import { useTeamsStore } from "../../teams/teamsStore";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";
import { SettingsRow, SettingsSection } from "../settings/settingsLayout";
import { ConsentToggles } from "./JoinTeamDialog";

const PROVIDERS: ReadonlyArray<SubscriptionProvider> = ["ChatGPT", "Claude", "Gemini", "Other"];

export function TeamSettingsCard({
  team,
  username,
}: {
  readonly team: Team;
  readonly username: string;
}) {
  const navigate = useNavigate();
  const invite = useTeamsStore((s) => s.invite);
  const updateConsent = useTeamsStore((s) => s.updateConsent);
  const leaveTeam = useTeamsStore((s) => s.leaveTeam);
  const deleteTeam = useTeamsStore((s) => s.deleteTeam);
  const setFeatureEnabled = useTeamsStore((s) => s.setFeatureEnabled);
  const removeFeature = useTeamsStore((s) => s.removeFeature);
  const setDefaultModel = useTeamsStore((s) => s.setDefaultModel);
  const setShareNotesWithReplies = useTeamsStore((s) => s.setShareNotesWithReplies);
  const addSubscription = useTeamsStore((s) => s.addSubscription);
  const setSubscriptionEnabled = useTeamsStore((s) => s.setSubscriptionEnabled);
  const removeSubscription = useTeamsStore((s) => s.removeSubscription);
  const addProject = useTeamsStore((s) => s.addProject);
  const removeProject = useTeamsStore((s) => s.removeProject);
  const deleteProfileNote = useTeamsStore((s) => s.deleteProfileNote);
  const clearProfileNotes = useTeamsStore((s) => s.clearProfileNotes);
  const sendMessage = useTeamsStore((s) => s.sendMessage);

  const me = findMember(team, username);
  const isAdmin = me?.role === "owner" || me?.role === "admin";
  const [inviteName, setInviteName] = useState("");
  const [inviteMessage, setInviteMessage] = useState<string | null>(null);
  const [featureName, setFeatureName] = useState("");
  const [featureText, setFeatureText] = useState("");
  const [provider, setProvider] = useState<SubscriptionProvider>("ChatGPT");
  const [plan, setPlan] = useState("");
  const [repo, setRepo] = useState("");
  const [repoError, setRepoError] = useState<string | null>(null);

  if (!me) return null;
  const mySubscription = pickSubscription(team, username);
  const myNotes = team.profileNotes.filter((note) => note.username === username);

  const submitInvite = (event: FormEvent) => {
    event.preventDefault();
    if (!isValidUsername(inviteName)) {
      setInviteMessage("Usernames are 3–30 characters: letters, numbers, - or _.");
      return;
    }
    void invite(team.id, username, inviteName).then((result) => {
      setInviteMessage(
        result.ok
          ? `Invite sent to @${inviteName.trim().replace(/^@/, "").toLowerCase()}. They get a notification and review permissions before joining.`
          : result.message,
      );
      if (result.ok) setInviteName("");
    });
  };

  const submitFeature = (event: FormEvent) => {
    event.preventDefault();
    if (!featureName.trim() || !featureText.trim()) return;
    // Same path as telling @Sparky in chat, so there is exactly one implementation.
    sendMessage(
      team.id,
      username,
      `@Sparky add feature ${featureName.trim()}: ${featureText.trim()}`,
    );
    setFeatureName("");
    setFeatureText("");
  };

  const submitRepo = (event: FormEvent) => {
    event.preventDefault();
    void addProject(team.id, repo, username).then((result) => {
      if (!result.ok) {
        setRepoError(result.message);
        return;
      }
      setRepoError(null);
      setRepo("");
    });
  };

  return (
    <div className="flex flex-col gap-8" data-testid={`team-settings-${team.id}`}>
      <SettingsSection
        title={team.name}
        headerAction={
          <div className="flex gap-1.5">
            <Button
              size="xs"
              variant="outline"
              onClick={() =>
                void navigate({ to: "/teams/$teamId/chat", params: { teamId: team.id } })
              }
            >
              Open chat
            </Button>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                if (
                  window.confirm(
                    `Leave ${team.name}? What you shared and what was learned about you is removed.`,
                  )
                ) {
                  leaveTeam(team.id, username);
                }
              }}
            >
              Leave
            </Button>
            {me.role === "owner" ? (
              <Button
                size="xs"
                variant="destructive-outline"
                onClick={() => {
                  if (window.confirm(`Delete ${team.name} for everyone?`)) deleteTeam(team.id);
                }}
              >
                Delete
              </Button>
            ) : null}
          </div>
        }
      >
        <SettingsRow
          title="Members"
          description={team.members.map((m) => `@${m.username} (${m.role})`).join(", ")}
        >
          {isAdmin ? (
            <form onSubmit={submitInvite} className="flex flex-wrap items-center gap-2 pb-3.5">
              <Input
                value={inviteName}
                onChange={(event) => setInviteName(event.currentTarget.value)}
                placeholder="Invite by username"
                aria-label="Invite by username"
                data-testid="team-invite-name"
                className="w-52"
              />
              <Button type="submit" size="sm" variant="outline" data-testid="team-invite-submit">
                Send invite
              </Button>
              {inviteMessage ? (
                <p className="w-full text-xs text-muted-foreground">{inviteMessage}</p>
              ) : null}
            </form>
          ) : null}
        </SettingsRow>
        <SettingsRow
          title="@Sparky default model"
          description="Used when someone mentions @Sparky in team chat."
          control={
            <Select
              value={team.defaultModel}
              onValueChange={(value) => value && isAdmin && setDefaultModel(team.id, value)}
            >
              <SelectTrigger aria-label="Team default model" disabled={!isAdmin}>
                <SelectValue />
              </SelectTrigger>
              <SelectPopup>
                {[...new Set([team.defaultModel, ...TEAM_MODEL_OPTIONS])].map((model) => (
                  <SelectItem key={model} value={model}>
                    {model}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
      </SettingsSection>

      <SettingsSection title="@Sparky replies">
        <SettingsRow
          title="Use members' learned notes in replies"
          description={
            team.shareNotesWithReplies
              ? "On. @Sparky includes what it has learned about members in replies, including replies that run on a teammate's machine. Those notes go to that person's model provider."
              : "Off (default). @Sparky leaves learned notes out of replies, so they never reach anyone's model provider. Members still see and control their own notes."
          }
          control={
            <Switch
              aria-label="Use members' learned notes in replies"
              checked={team.shareNotesWithReplies}
              disabled={!isAdmin}
              onCheckedChange={(checked) => void setShareNotesWithReplies(team.id, checked)}
            />
          }
        />
      </SettingsSection>

      <SettingsSection title="Your permissions in this team">
        <div className="space-y-3 p-4 sm:px-5">
          <p className="text-xs leading-5 text-muted-foreground">
            These apply only to you. Turning one off takes effect immediately.
          </p>
          <ConsentToggles
            value={me.consent}
            onChange={(next) => updateConsent(team.id, username, next)}
          />
        </div>
      </SettingsSection>

      <SettingsSection title="Features">
        {team.features.map((feature) => (
          <SettingsRow
            key={feature.id}
            title={
              <span className="flex items-center gap-2">
                {feature.name}
                {feature.kind === "custom" ? <Badge variant="outline">custom</Badge> : null}
              </span>
            }
            description={feature.description}
            control={
              <div className="flex items-center gap-2">
                {feature.kind === "custom" && isAdmin ? (
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => removeFeature(team.id, feature.id)}
                  >
                    Remove
                  </Button>
                ) : null}
                <Switch
                  aria-label={`${feature.name} enabled`}
                  checked={feature.enabled}
                  disabled={!isAdmin}
                  onCheckedChange={(checked) => setFeatureEnabled(team.id, feature.id, checked)}
                />
              </div>
            }
          />
        ))}
        {isAdmin ? (
          <SettingsRow
            title="Add a feature"
            description="Describe it and @Sparky starts following it, no Sparky update needed. You can also just ask @Sparky in team chat."
          >
            <form onSubmit={submitFeature} className="space-y-2 pb-3.5">
              <Input
                value={featureName}
                onChange={(event) => setFeatureName(event.currentTarget.value)}
                placeholder="Name, e.g. PR etiquette"
                aria-label="Feature name"
              />
              <Textarea
                value={featureText}
                onChange={(event) => setFeatureText(event.currentTarget.value)}
                placeholder="What should @Sparky do? e.g. Remind us to add tests before opening a PR."
                aria-label="Feature instructions"
              />
              <Button type="submit" size="sm" disabled={!featureName.trim() || !featureText.trim()}>
                Add feature
              </Button>
            </form>
          </SettingsRow>
        ) : null}
      </SettingsSection>

      <SettingsSection title="Subscriptions">
        <SettingsRow
          title="Your turns run on"
          description={
            mySubscription
              ? `${mySubscription.provider} ${mySubscription.plan} from @${mySubscription.ownerUsername}`
              : "No shared subscription available; you use your own configured models."
          }
        />
        {team.subscriptions.map((subscription) => {
          const mine = subscription.ownerUsername === username;
          return (
            <SettingsRow
              key={subscription.id}
              title={`${subscription.provider} ${subscription.plan}`}
              description={`Account of @${subscription.ownerUsername}${
                subscription.enabled
                  ? ""
                  : " — not in use (owner hasn't allowed sharing, or it's switched off)"
              }`}
              control={
                mine ? (
                  <div className="flex items-center gap-2">
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => removeSubscription(team.id, subscription.id)}
                    >
                      Remove
                    </Button>
                    <Switch
                      aria-label={`${subscription.provider} enabled`}
                      checked={subscription.enabled}
                      onCheckedChange={(checked) =>
                        setSubscriptionEnabled(team.id, subscription.id, checked)
                      }
                    />
                  </div>
                ) : (
                  <Badge variant="outline">{subscription.enabled ? "shared" : "off"}</Badge>
                )
              }
            />
          );
        })}
        <SettingsRow
          title="Add your subscription"
          description={
            me.consent.shareSubscription
              ? "Teammates' turns can run on your account while it's switched on."
              : "Turn on “Let the team use my model subscription” above first."
          }
        >
          <div className="flex flex-wrap items-center gap-2 pb-3.5">
            <Select
              value={provider}
              onValueChange={(value) => value && setProvider(value as SubscriptionProvider)}
            >
              <SelectTrigger aria-label="Subscription provider" className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectPopup>
                {PROVIDERS.map((p) => (
                  <SelectItem key={p} value={p}>
                    {p}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
            <Input
              value={plan}
              onChange={(event) => setPlan(event.currentTarget.value)}
              placeholder="Plan, e.g. Pro"
              aria-label="Plan"
              className="w-36"
            />
            <Button
              size="sm"
              variant="outline"
              disabled={!me.consent.shareSubscription}
              onClick={() => {
                addSubscription(team.id, { provider, plan, ownerUsername: username });
                setPlan("");
              }}
            >
              Add
            </Button>
          </div>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="Projects">
        {team.projects.map((project) => (
          <SettingsRow
            key={project.id}
            title={project.repo}
            description={`Added by @${project.addedBy}. Saved to every member's Sparky memory.`}
            control={
              isAdmin ? (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => removeProject(team.id, project.id)}
                >
                  Remove
                </Button>
              ) : undefined
            }
          />
        ))}
        <SettingsRow title="Add a GitHub repo" description="owner/repo or a github.com URL.">
          <form onSubmit={submitRepo} className="flex flex-wrap items-center gap-2 pb-3.5">
            <Input
              value={repo}
              onChange={(event) => setRepo(event.currentTarget.value)}
              placeholder="sparky-ai-code/sparky"
              aria-label="GitHub repository"
              data-testid="team-project-repo"
              className="w-64"
            />
            <Button type="submit" size="sm" variant="outline" data-testid="team-project-add">
              Add project
            </Button>
            {repoError ? <p className="w-full text-xs text-destructive">{repoError}</p> : null}
          </form>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection
        title="What @Sparky has learned about you"
        headerAction={
          myNotes.length > 0 ? (
            <Button size="xs" variant="ghost" onClick={() => clearProfileNotes(team.id, username)}>
              Forget all
            </Button>
          ) : undefined
        }
      >
        {me.consent.learnProfile ? (
          myNotes.length === 0 ? (
            <p className="px-4 py-3.5 text-xs text-muted-foreground sm:px-5">
              Nothing yet. @Sparky picks up preferences from what you say in team chat.
            </p>
          ) : (
            myNotes.map((note) => (
              <SettingsRow
                key={note.id}
                title={note.text}
                description={`Learned ${new Date(note.learnedAt).toLocaleDateString()}`}
                control={
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => deleteProfileNote(team.id, note.id)}
                  >
                    Delete
                  </Button>
                }
              />
            ))
          )
        ) : (
          <p className="px-4 py-3.5 text-xs text-muted-foreground sm:px-5">
            You've opted out. @Sparky keeps nothing about you in this team.
          </p>
        )}
      </SettingsSection>
    </div>
  );
}
