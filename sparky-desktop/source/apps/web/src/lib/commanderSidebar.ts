import {
  BookOpenIcon,
  BotIcon,
  BrainIcon,
  CodeIcon,
  CompassIcon,
  CpuIcon,
  CrownIcon,
  FlameIcon,
  GlobeIcon,
  HeartIcon,
  LightbulbIcon,
  RocketIcon,
  ShieldIcon,
  SparklesIcon,
  StarIcon,
  TerminalIcon,
  WandSparklesIcon,
  ZapIcon,
  type LucideIcon,
} from "lucide-react";
import { COMMANDER_LUCIDE_ICON_NAMES, type CommanderLucideIconName } from "@sparky/contracts";

/** Maps each curated icon name from the contracts to its lucide component. */
export const COMMANDER_ICON_COMPONENTS: Record<CommanderLucideIconName, LucideIcon> = {
  bot: BotIcon,
  brain: BrainIcon,
  rocket: RocketIcon,
  terminal: TerminalIcon,
  "wand-sparkles": WandSparklesIcon,
  shield: ShieldIcon,
  compass: CompassIcon,
  crown: CrownIcon,
  zap: ZapIcon,
  star: StarIcon,
  flame: FlameIcon,
  cpu: CpuIcon,
  globe: GlobeIcon,
  "book-open": BookOpenIcon,
  code: CodeIcon,
  sparkles: SparklesIcon,
  heart: HeartIcon,
  lightbulb: LightbulbIcon,
};

export const COMMANDER_ICON_IMAGE_SIZE_PX = 96;

/**
 * Stable partition: Commander threads first, in their existing order, then the rest.
 * Used by the sidebar so Commanders stay pinned above regular threads.
 */
export function pinCommandersToTop<T extends { readonly id: string }>(
  items: readonly T[],
  commanderIds: ReadonlySet<string>,
): T[] {
  const pinned: T[] = [];
  const rest: T[] = [];
  for (const item of items) {
    (commanderIds.has(item.id) ? pinned : rest).push(item);
  }
  return [...pinned, ...rest];
}

export function isCommanderIconName(value: string): value is CommanderLucideIconName {
  return (COMMANDER_LUCIDE_ICON_NAMES as readonly string[]).includes(value);
}

/**
 * Resize an uploaded image to a small square PNG data URL, centre-cropped.
 * The server caps the stored size, so resizing happens here before upload.
 */
export async function resizeImageToIconDataUrl(
  file: Blob,
  size: number = COMMANDER_ICON_IMAGE_SIZE_PX,
): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const side = Math.min(bitmap.width, bitmap.height);
    const sx = (bitmap.width - side) / 2;
    const sy = (bitmap.height - side) / 2;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser cannot resize images.");
    context.drawImage(bitmap, sx, sy, side, side, 0, 0, size, size);
    return canvas.toDataURL("image/png");
  } finally {
    bitmap.close();
  }
}
