import type {
  PreviewAutomationResizeInput,
  PreviewViewportPresetId,
  PreviewViewportSetting,
} from "@sparky/contracts";
import { PREVIEW_VIEWPORT_PRESET_IDS } from "@sparky/contracts";

export interface PreviewViewportPreset {
  readonly id: PreviewViewportPresetId;
  readonly label: string;
  readonly category: "Desktop" | "Tablet" | "Phone";
  readonly detail: string;
  readonly width: number;
  readonly height: number;
}

type PreviewViewportPresetDefinition = Omit<PreviewViewportPreset, "id">;

// Ordered by form factor. Dimensions are CSS viewport sizes (device pixels
// divided by the device pixel ratio). Add or remove an entry together with its
// ID in PREVIEW_VIEWPORT_PRESET_IDS (packages/contracts); removed IDs move to
// the legacy list there so stored sessions keep decoding.
const PREVIEW_VIEWPORT_PRESET_DEFINITIONS = {
  "iphone-16": {
    label: "iPhone 16",
    category: "Phone",
    detail: "393 × 852",
    width: 393,
    height: 852,
  },
  "iphone-16-pro": {
    label: "iPhone 16 Pro",
    category: "Phone",
    detail: "402 × 874",
    width: 402,
    height: 874,
  },
  "iphone-17": {
    label: "iPhone 17",
    category: "Phone",
    detail: "402 × 874",
    width: 402,
    height: 874,
  },
  "iphone-17-pro-max": {
    label: "iPhone 17 Pro Max",
    category: "Phone",
    detail: "440 × 956",
    width: 440,
    height: 956,
  },
  "pixel-9": {
    label: "Pixel 9",
    category: "Phone",
    detail: "412 × 923",
    width: 412,
    height: 923,
  },
  "samsung-galaxy-s25": {
    label: "Samsung Galaxy S25",
    category: "Phone",
    detail: "360 × 780",
    width: 360,
    height: 780,
  },
  "samsung-galaxy-z-fold-6": {
    label: "Samsung Galaxy Z Fold 6",
    category: "Phone",
    detail: "369 × 905",
    width: 369,
    height: 905,
  },
  "google-pixel-fold": {
    label: "Google Pixel Fold",
    category: "Phone",
    detail: "411 × 797",
    width: 411,
    height: 797,
  },
  "ipad-air-m3": {
    label: "iPad Air M3",
    category: "Tablet",
    detail: "1024 × 1366",
    width: 1024,
    height: 1366,
  },
  "ipad-pro-m5": {
    label: "iPad Pro M5",
    category: "Tablet",
    detail: "1032 × 1376",
    width: 1032,
    height: 1376,
  },
  "surface-pro-11": {
    label: "Surface Pro 11",
    category: "Tablet",
    detail: "960 × 1440",
    width: 960,
    height: 1440,
  },
  "asus-zenbook-fold": {
    label: "Asus Zenbook Fold",
    category: "Tablet",
    detail: "853 × 1280",
    width: 853,
    height: 1280,
  },
} as const satisfies Record<PreviewViewportPresetId, PreviewViewportPresetDefinition>;

export const PREVIEW_VIEWPORT_PRESETS: ReadonlyArray<PreviewViewportPreset> =
  PREVIEW_VIEWPORT_PRESET_IDS.map((id) => ({
    id,
    ...PREVIEW_VIEWPORT_PRESET_DEFINITIONS[id],
  }));

export function resolvePreviewViewport(
  input: PreviewAutomationResizeInput,
): PreviewViewportSetting {
  if (input.mode === "fill") return { _tag: "fill" };
  if (input.mode === "preset" && input.preset !== undefined) {
    const preset = PREVIEW_VIEWPORT_PRESETS.find((candidate) => candidate.id === input.preset);
    if (!preset) throw new Error(`Unknown preview viewport preset: ${input.preset}`);
    const landscape = input.orientation === "landscape";
    const portrait = input.orientation === "portrait";
    const nativePortrait = preset.height >= preset.width;
    const shouldSwap = (landscape && nativePortrait) || (portrait && !nativePortrait);
    return {
      _tag: "preset",
      width: shouldSwap ? preset.height : preset.width,
      height: shouldSwap ? preset.width : preset.height,
      presetId: preset.id,
    };
  }
  if (input.width === undefined || input.height === undefined) {
    throw new Error("Custom preview viewport requires width and height");
  }
  return {
    _tag: "freeform",
    width: input.width,
    height: input.height,
  };
}

export function previewViewportLabel(viewport: PreviewViewportSetting): string {
  return viewport._tag === "fill" ? "Fill panel" : `${viewport.width} × ${viewport.height}`;
}

export function previewViewportPresetOrientation(
  viewport: PreviewViewportSetting,
): "portrait" | "landscape" | null {
  if (viewport._tag === "fill" || viewport.width === viewport.height) return null;
  return viewport.width > viewport.height ? "landscape" : "portrait";
}
