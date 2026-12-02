import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";

import * as ServerSettings from "../../serverSettings.ts";
import { validateUiCustomizationSource } from "../uiCustomizationSource.ts";
import { UiCustomizationToolkit } from "./uiCustomizationTools.ts";

// Read-modify-write of the customization must not interleave: two concurrent calls
// would otherwise read the same revision and one edit would be lost.
const uiCustomizationLock = Semaphore.makeUnsafe(1);

const handlers = {
  sparky_ui_get: (input) =>
    Effect.gen(function* () {
      const settings = yield* ServerSettings.ServerSettingsService;
      const ui = (yield* settings.getSettings).uiCustomization;
      const section = input.section ?? "all";
      return {
        revision: ui.revision,
        ...(section !== "js" ? { css: ui.css } : {}),
        ...(section !== "css" ? { js: ui.js, jsApprovedByUser: ui.jsApproved } : {}),
        hasPrevious: ui.previousCss !== ui.css || ui.previousJs !== ui.js,
      };
    }),
  sparky_ui_update: (input) =>
    uiCustomizationLock.withPermits(1)(
      Effect.gen(function* () {
        if (input.css === undefined && input.js === undefined) {
          return { error: "Pass css, js, or both." };
        }
        const settings = yield* ServerSettings.ServerSettingsService;
        const current = (yield* settings.getSettings).uiCustomization;
        const css = input.css ?? current.css;
        const js = input.js ?? current.js;
        if (css === current.css && js === current.js) {
          return { applied: false, unchanged: true, revision: current.revision };
        }
        const problem = validateUiCustomizationSource({ css, js });
        if (problem) return { error: problem, applied: false, revision: current.revision };
        const revision = current.revision + 1;
        // Changing the JavaScript revokes approval: the user must review the new code.
        const jsChanged = js !== current.js;
        // Every change is also saved as a design in the library, named by the agent or "Design N".
        const contentChanged = css !== current.css || js !== current.js;
        const designName = input.name?.trim() || `Design ${current.designs.length + 1}`;
        yield* settings.updateSettings({
          uiCustomization: {
            css,
            js,
            jsApproved: jsChanged ? false : current.jsApproved,
            revision,
            previousCss: current.css,
            previousJs: current.js,
            ...(contentChanged
              ? { designCreate: { id: crypto.randomUUID(), name: designName } }
              : {}),
          },
        });
        return {
          applied: true,
          revision,
          cssLength: css.length,
          jsLength: js.length,
          ...(jsChanged && js.trim()
            ? {
                jsNote:
                  "The JavaScript is saved but will not run until the user approves it in Settings > Appearance.",
              }
            : {}),
        };
      }),
    ),
  sparky_ui_restore: (input) =>
    uiCustomizationLock.withPermits(1)(
      Effect.gen(function* () {
        const settings = yield* ServerSettings.ServerSettingsService;
        const current = (yield* settings.getSettings).uiCustomization;
        const next =
          input.mode === "default"
            ? { css: "", js: "" }
            : { css: current.previousCss, js: current.previousJs };
        const jsChanged = next.js !== current.js;
        yield* settings.updateSettings({
          uiCustomization: {
            ...next,
            jsApproved: jsChanged ? false : current.jsApproved,
            revision: current.revision + 1,
            previousCss: current.css,
            previousJs: current.js,
          },
        });
        return { restored: true, mode: input.mode, revision: current.revision + 1 };
      }),
    ),
} satisfies Parameters<typeof UiCustomizationToolkit.toLayer>[0];

export const UiCustomizationToolkitHandlersLive = UiCustomizationToolkit.toLayer(handlers);
