import { scopedThreadKey } from "@sparky/client-runtime/environment";
import {
  COMMANDER_IMAGE_ICON_MAX_BYTES,
  ScopedThreadRef,
  type CommanderIcon,
} from "@sparky/contracts";
import * as Schema from "effect/Schema";

import { DraftId } from "../../composerDraftStore";

export const OPEN_THREAD_TABS_STORAGE_KEY = "sparky:open-thread-tabs:v1";
export const OPEN_THREAD_TAB_LIMIT = 16;
export const RECENTLY_CLOSED_TAB_LIMIT = 6;

const OpenThreadTabSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("server"), threadRef: ScopedThreadRef }),
  Schema.Struct({
    kind: Schema.Literal("draft"),
    threadRef: ScopedThreadRef,
    draftId: DraftId,
  }),
]);
export const OpenThreadTabsSchema = Schema.Array(OpenThreadTabSchema);
export type OpenThreadTab = typeof OpenThreadTabSchema.Type;

/** The identity stays the same when the first message promotes a draft. */
export function threadTabKey(tab: OpenThreadTab): string {
  return scopedThreadKey(tab.threadRef);
}

export function sameThreadTab(left: OpenThreadTab, right: OpenThreadTab): boolean {
  return (
    threadTabKey(left) === threadTabKey(right) &&
    (left.kind === "server"
      ? right.kind === "server"
      : right.kind === "draft" && left.draftId === right.draftId)
  );
}

export function rememberThreadTab(
  tabs: ReadonlyArray<OpenThreadTab>,
  next: OpenThreadTab,
): ReadonlyArray<OpenThreadTab> {
  const index = tabs.findIndex((tab) => threadTabKey(tab) === threadTabKey(next));
  if (index < 0) return [...tabs, next].slice(-OPEN_THREAD_TAB_LIMIT);
  if (sameThreadTab(tabs[index]!, next)) return tabs;
  return tabs.map((tab, i) => (i === index ? next : tab));
}

export function normalizeOpenThreadTabs(
  tabs: ReadonlyArray<OpenThreadTab>,
): ReadonlyArray<OpenThreadTab> {
  return tabs
    .slice(-OPEN_THREAD_TAB_LIMIT)
    .reduce(rememberThreadTab, [] as ReadonlyArray<OpenThreadTab>);
}

/** Pick the next visible tab to the right, then the left; never reopen the closed tab. */
export function nextThreadTabOnClose<T extends { readonly key: string }>(
  visible: ReadonlyArray<T>,
  key: string,
): T | null {
  const index = visible.findIndex((tab) => tab.key === key);
  if (index < 0) return null;
  return visible[index + 1] ?? visible[index - 1] ?? null;
}

export function threadTabFocusIndex(
  key: string,
  index: number,
  count: number,
  rtl: boolean,
): number | null {
  if (count === 0) return null;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (key !== "ArrowLeft" && key !== "ArrowRight") return null;
  const next = (key === "ArrowRight") !== rtl;
  return (index + (next ? 1 : count - 1)) % count;
}

export type ThreadTabIdentity =
  | { readonly kind: "commander"; readonly icon: CommanderIcon; readonly description: "Commander" }
  | { readonly kind: "model"; readonly model: string; readonly description: string }
  | { readonly kind: "thread" };

/** A real tab follows its server model, not the global composer or an unsent override. */
export function resolveThreadTabIdentity(input: {
  readonly routeKind: OpenThreadTab["kind"];
  readonly commanderIcon: CommanderIcon | null;
  readonly serverModel: string | null;
  readonly draftModel?: string | undefined;
}): ThreadTabIdentity {
  if (input.routeKind === "server" && input.commanderIcon) {
    return { kind: "commander", icon: input.commanderIcon, description: "Commander" };
  }
  const draft = input.routeKind === "draft";
  const model = draft ? input.draftModel : input.serverModel;
  if (!model) return { kind: "thread" };
  return { kind: "model", model, description: `${draft ? "Draft model" : "Model"}: ${model}` };
}

/** Only inline raster images are rendered; never follow an arbitrary image URL. */
export function isCommanderTabImageDataUrl(url: string): boolean {
  const maxLength = Math.ceil(COMMANDER_IMAGE_ICON_MAX_BYTES / 3) * 4 + 32;
  return (
    url.length <= maxLength &&
    /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/]+={0,2}$/iu.test(url)
  );
}
