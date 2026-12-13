import type { CommanderIcon as CommanderIconValue } from "@sparky/contracts";

import { CommanderIcon } from "../CommanderIcon";

/** Most avatars drawn before the rest collapse into a "+N" badge. */
export const GROUP_AVATAR_STACK_LIMIT = 4;

export interface CommanderGroupAvatarMember {
  readonly threadId: string;
  readonly icon: CommanderIconValue;
}

/** Member Commander icons, overlapping like avatars, for one group row. */
export function CommanderGroupAvatarStack(props: {
  readonly members: readonly CommanderGroupAvatarMember[];
  readonly label: string;
}) {
  const { members, label } = props;
  const visible = members.slice(0, GROUP_AVATAR_STACK_LIMIT);
  const overflow = members.length - visible.length;

  return (
    <span role="img" aria-label={label} className="inline-flex shrink-0 items-center pl-1.5">
      {visible.map((member, index) => (
        <span
          key={member.threadId}
          data-testid="commander-group-avatar"
          className={`inline-flex size-5 items-center justify-center rounded-full bg-background text-muted-foreground ring-2 ring-background ${
            index > 0 ? "-ml-1.5" : ""
          }`}
          style={{ zIndex: visible.length - index }}
        >
          <CommanderIcon icon={member.icon} className="size-3" />
        </span>
      ))}
      {overflow > 0 ? (
        <span
          className="-ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-muted px-1 text-[9px] font-medium text-muted-foreground ring-2 ring-background"
          data-testid="commander-group-avatar-overflow"
        >
          +{overflow}
        </span>
      ) : null}
    </span>
  );
}
