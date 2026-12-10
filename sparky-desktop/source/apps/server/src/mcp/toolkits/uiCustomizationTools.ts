import * as Schema from "effect/Schema";
import { Tool, Toolkit } from "effect/unstable/ai";

const UI_TOOL_GUIDE =
  "Sparky's UI runs in the desktop web app (React + Tailwind). Your CSS is injected as a stylesheet, after the app's own styles, so it can override any element. Your JavaScript runs as an inline script with a `sparky` helper: `sparky.root` (the <html> element), `sparky.onCleanup(fn)` (register teardown that runs before the next revision), and `sparky.reportError(error)`. CSS applies live. JavaScript does not run until the user reviews and approves it in Settings > Appearance; any change to the JavaScript needs a new approval. Do not put secrets or credentials in the CSS or JavaScript.";

export const UiGet = Tool.make("sparky_ui_get", {
  description: `Read the current custom CSS and JavaScript for Sparky's own UI, with its revision number. ${UI_TOOL_GUIDE}`,
  parameters: Schema.Struct({ section: Schema.optional(Schema.Literals(["css", "js", "all"])) }),
  success: Schema.Unknown,
  failure: Schema.Never,
})
  .annotate(Tool.Title, "Read Sparky UI customization")
  .annotate(Tool.OpenWorld, false)
  .annotate(Tool.Destructive, false);

export const UiUpdate = Tool.make("sparky_ui_update", {
  description: `Change Sparky's own UI: set its custom CSS and/or JavaScript. Omitted fields keep their current value; pass an empty string to clear one. The whole field is replaced, so call sparky_ui_get first when editing. The previous version is kept, so sparky_ui_restore can undo this change. Use this when the user asks you to change how Sparky looks or behaves. ${UI_TOOL_GUIDE}`,
  // Changing JavaScript requires the user's approval before it runs.
  parameters: Schema.Struct({
    css: Schema.optional(Schema.String),
    js: Schema.optional(Schema.String),
    // Name for the design saved in the user's customization library, for example "Dark sidebar".
    name: Schema.optional(Schema.String),
  }),
  success: Schema.Unknown,
  failure: Schema.Never,
})
  .annotate(Tool.Title, "Update Sparky UI")
  .annotate(Tool.OpenWorld, false)
  .annotate(Tool.Destructive, true);

export const UiRestore = Tool.make("sparky_ui_restore", {
  description:
    "Restore Sparky's UI customization. mode 'previous' undoes the last sparky_ui_update (calling it again redoes it). mode 'default' removes all custom CSS and JavaScript and returns Sparky to its stock look.",
  parameters: Schema.Struct({ mode: Schema.Literals(["previous", "default"]) }),
  success: Schema.Unknown,
  failure: Schema.Never,
})
  .annotate(Tool.Title, "Restore Sparky UI")
  .annotate(Tool.OpenWorld, false)
  .annotate(Tool.Destructive, true);

export const UiCustomizationToolkit = Toolkit.make(UiGet, UiUpdate, UiRestore);
