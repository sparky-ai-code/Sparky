import type { ProjectIcon, ProjectIconGlyphName } from "@sparky/contracts";
import {
  BoxIcon,
  CircleIcon,
  CodeIcon,
  CompassIcon,
  FolderIcon,
  GlobeIcon,
  HexagonIcon,
  LayersIcon,
  type LucideIcon,
  SquareIcon,
  StarIcon,
  TriangleIcon,
  BookOpenIcon,
} from "lucide-react";

import { resolveProjectIcon } from "./projectIconHelpers";
import { cn } from "~/lib/utils";

export const PROJECT_GLYPH_COMPONENTS: Record<ProjectIconGlyphName, LucideIcon> = {
  folder: FolderIcon,
  box: BoxIcon,
  layers: LayersIcon,
  hexagon: HexagonIcon,
  circle: CircleIcon,
  square: SquareIcon,
  triangle: TriangleIcon,
  "book-open": BookOpenIcon,
  code: CodeIcon,
  globe: GlobeIcon,
  compass: CompassIcon,
  star: StarIcon,
};

/** Renders one project icon at the given size. Letters, a glyph, or an uploaded image. */
export function ProjectIconMark(props: {
  readonly icon: ProjectIcon;
  readonly className?: string;
}) {
  const { icon, className } = props;
  if (icon.kind === "image") {
    return (
      <img
        src={icon.dataUrl}
        alt=""
        aria-hidden="true"
        className={cn("size-full rounded-[3px] object-cover", className)}
      />
    );
  }
  if (icon.kind === "glyph") {
    const Glyph = PROJECT_GLYPH_COMPONENTS[icon.name];
    return <Glyph className={cn("size-3.5 shrink-0", className)} aria-hidden="true" />;
  }
  return (
    <span
      className={cn(
        "flex size-full items-center justify-center text-[9px] leading-none font-semibold",
        className,
      )}
    >
      {icon.text}
    </span>
  );
}

/**
 * The small square shown before a project's name in the thread header. It uses the
 * project's icon, or its initial when no icon is set.
 */
export function ProjectBadge(props: {
  readonly name: string;
  readonly icon: ProjectIcon | undefined;
  readonly className?: string;
}) {
  return (
    <span
      data-testid="project-badge"
      aria-hidden="true"
      className={cn(
        "inline-flex size-5 shrink-0 items-center justify-center overflow-hidden rounded-[5px] border border-foreground bg-foreground text-background shadow-[0_0_8px_0_color-mix(in_srgb,var(--foreground)_45%,transparent)]",
        props.className,
      )}
    >
      <ProjectIconMark icon={resolveProjectIcon(props.name, props.icon)} className="size-3.5" />
    </span>
  );
}
