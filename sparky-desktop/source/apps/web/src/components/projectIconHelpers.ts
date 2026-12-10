import {
  PROJECT_ICON_LETTER_LIMIT,
  type ProjectIcon,
  type ProjectIconGlyphName,
} from "@sparky/contracts";

/** The letters a project shows when it has no icon: its first character. */
export function projectInitial(name: string): string {
  const first = Array.from(name.trim())[0];
  return first ? first.toLocaleUpperCase() : "?";
}

/**
 * Normalizes typed letters: trims, uppercases, then caps the length. Uppercasing can
 * expand a character (`ﬃ` becomes `FFI`), so the limit must apply after it.
 */
export function normalizeProjectLetters(raw: string): string {
  return Array.from(raw.trim().toLocaleUpperCase()).slice(0, PROJECT_ICON_LETTER_LIMIT).join("");
}

/** The icon shown for a project: its chosen icon, or its initial when none is set. */
export function resolveProjectIcon(name: string, icon: ProjectIcon | undefined): ProjectIcon {
  return icon ?? { kind: "letters", text: projectInitial(name) };
}

export const PROJECT_ICON_GLYPH_LABELS: Record<ProjectIconGlyphName, string> = {
  folder: "Folder",
  box: "Box",
  layers: "Layers",
  hexagon: "Hexagon",
  circle: "Circle",
  square: "Square",
  triangle: "Triangle",
  "book-open": "Book",
  code: "Code",
  globe: "Globe",
  compass: "Compass",
  star: "Star",
};
