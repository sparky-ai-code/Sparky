import * as Effect from "effect/Effect";

import * as ServerSettings from "../../serverSettings.ts";
import { validateUiCustomizationSource } from "@sparky/shared/uiCustomization";
import { UiCustomizationToolkit } from "./uiCustomizationTools.ts";

const handlers = {
  sparky_ui_get: (input) =>
    Effect.gen(function* () {
      const settings = yield* ServerSettings.ServerSettingsService;
      const ui = (yield* settings.getSettings).uiCustomization;
      const section = input.section ?? "all";
      return {
        revision: ui.revision,
        ...(section !== "js" ? { css: ui.css } : {}),
        ...(section !== "css" ? { js: ui.js } : {}),
        hasPrevious: ui.previousCss !== ui.css || ui.previousJs !== ui.js,
      };
    }),
  sparky_ui_update: (input) =>
    Effect.gen(function* () {
      if (input.css === undefined && input.js === undefined) {
        return { error: "Pass css, js, or both." };
      }
      const settings = yield* ServerSettings.ServerSettingsService;
      const current = (yield* settings.getSettings).uiCustomization;
      const css = input.css ?? current.css;
      const js = input.js ?? current.js;
      const problem = validateUiCustomizationSource({ css, js });
      if (problem) return { error: problem, applied: false, revision: current.revision };
      const revision = current.revision + 1;
      yield* settings.updateSettings({
        uiCustomization: {
          css,
          js,
          revision,
          previousCss: current.css,
          previousJs: current.js,
        },
      });
      return { applied: true, revision, cssLength: css.length, jsLength: js.length };
    }),
  sparky_ui_restore: (input) =>
    Effect.gen(function* () {
      const settings = yield* ServerSettings.ServerSettingsService;
      const current = (yield* settings.getSettings).uiCustomization;
      const next =
        input.mode === "default"
          ? { css: "", js: "" }
          : { css: current.previousCss, js: current.previousJs };
      yield* settings.updateSettings({
        uiCustomization: {
          ...next,
          revision: current.revision + 1,
          previousCss: current.css,
          previousJs: current.js,
        },
      });
      return { restored: true, mode: input.mode, revision: current.revision + 1 };
    }),
} satisfies Parameters<typeof UiCustomizationToolkit.toLayer>[0];

export const UiCustomizationToolkitHandlersLive = UiCustomizationToolkit.toLayer(handlers);
