import type { CommanderIcon as CommanderIconValue } from "@sparky/contracts";

import { COMMANDER_ICON_COMPONENTS } from "../lib/commanderSidebar";

/** Renders a Commander's custom icon: a curated Lucide glyph or an uploaded image. */
export function CommanderIcon(props: {
  readonly icon: CommanderIconValue;
  readonly className?: string;
  readonly onImageError?: () => void;
}) {
  const { icon, className = "size-3.5" } = props;
  if (icon.kind === "image") {
    return (
      <img
        src={icon.dataUrl}
        alt=""
        aria-hidden="true"
        onError={props.onImageError}
        className={`${className} rounded-sm object-cover`}
      />
    );
  }
  const Glyph = COMMANDER_ICON_COMPONENTS[icon.name];
  return <Glyph className={className} aria-hidden="true" />;
}
