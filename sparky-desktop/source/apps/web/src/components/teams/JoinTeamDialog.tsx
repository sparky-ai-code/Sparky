import { ShieldAlertIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { DEFAULT_CONSENT, type MemberConsent, type TeamInvite } from "../../teams/teamsModel";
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
import { Switch } from "../ui/switch";

export const CONSENT_COPY: ReadonlyArray<{
  key: keyof MemberConsent;
  title: string;
  warning: string;
}> = [
  {
    key: "allowSparkyThreads",
    title: "Let @Sparky start threads on my machine",
    warning:
      "Teammates can ask @Sparky to create Sparky threads that run on your computer, using your files and tools. Threads appear in the team folder and nothing runs until you start it. Off by default.",
  },
  {
    key: "shareSubscription",
    title: "Let the team use my model subscription",
    warning:
      "Team usage can run on a subscription from your account (for example ChatGPT). It counts against your plan limits. Off by default.",
  },
  {
    key: "useTeamSubscriptions",
    title: "Use subscriptions shared by teammates",
    warning: "Your team turns can run on subscriptions other members chose to share.",
  },
  {
    key: "learnProfile",
    title: "Let @Sparky learn how I work",
    warning:
      "@Sparky remembers your preferences and what bothers you, so it stops repeating mistakes. On by default; you can see, delete or switch this off anytime.",
  },
];

export function ConsentToggles({
  value,
  onChange,
}: {
  readonly value: MemberConsent;
  readonly onChange: (next: MemberConsent) => void;
}) {
  return (
    <ul className="divide-y divide-border/60 rounded-lg border border-border/70">
      {CONSENT_COPY.map((item) => (
        <li key={item.key} className="flex items-start gap-3 p-3">
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium text-foreground">{item.title}</p>
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{item.warning}</p>
          </div>
          <Switch
            aria-label={item.title}
            checked={value[item.key]}
            onCheckedChange={(checked) => onChange({ ...value, [item.key]: checked })}
          />
        </li>
      ))}
    </ul>
  );
}

export function JoinTeamDialog({
  invite,
  open,
  onOpenChange,
  onJoin,
}: {
  readonly invite: TeamInvite | null;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onJoin: (invite: TeamInvite, consent: MemberConsent) => void;
}) {
  const [consent, setConsent] = useState<MemberConsent>(DEFAULT_CONSENT);
  useEffect(() => {
    if (open) setConsent(DEFAULT_CONSENT);
  }, [open, invite?.id]);

  return (
    <Dialog open={open && invite !== null} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Join {invite?.teamName}?</DialogTitle>
          <DialogDescription>
            @{invite?.fromUsername} invited you. Review what joining lets the team and @Sparky do.
            You can change every one of these later in Settings → Teams.
          </DialogDescription>
        </DialogHeader>
        <DialogPanel className="space-y-4">
          <div className="flex gap-2.5 rounded-lg border border-warning/40 bg-warning/8 p-3 text-xs leading-5 text-foreground">
            <ShieldAlertIcon className="mt-0.5 size-4 shrink-0 text-warning" />
            <p>
              Teams can run agents and spend model usage. Only turn on what you are comfortable
              with; declining an option never blocks you from joining.
            </p>
          </div>
          <ConsentToggles value={consent} onChange={setConsent} />
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Not now
          </Button>
          <Button onClick={() => invite && onJoin(invite, consent)}>Join team</Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
