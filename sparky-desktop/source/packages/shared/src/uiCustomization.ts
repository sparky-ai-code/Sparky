/**
 * Shared rules for Sparky's customisable UI: size limits, source validation on the
 * server, and the wrapper that runs user/agent JavaScript in the web app.
 *
 * The renderer runs CSS as a stylesheet and JS as an inline `<script>` element. The
 * desktop CSP allows inline scripts but not `eval`, so JS is never run through
 * `new Function` in the renderer.
 */

export const UI_CUSTOM_CSS_MAX_LENGTH = 100_000;
export const UI_CUSTOM_JS_MAX_LENGTH = 200_000;

/** Global the web app installs before running custom JS. */
export const UI_CUSTOM_GLOBAL = "__sparkyCustomUi";

/**
 * Wraps custom JS so that a thrown error is reported through `sparky.reportError`
 * instead of stopping the app. `sparky` is the helper object the web app provides.
 */
export function wrapCustomUiScript(js: string): string {
  return [
    `(function (sparky) {`,
    `try {`,
    js,
    `} catch (error) { sparky.reportError(error); }`,
    `})(window.${UI_CUSTOM_GLOBAL});`,
  ].join("\n");
}

/**
 * Returns an error message when the CSS or JS cannot be used, or `null` when valid.
 * JS is compiled, not run, so the check is safe to do on the server.
 */
export function validateUiCustomizationSource(input: {
  readonly css: string;
  readonly js: string;
}): string | null {
  if (input.css.length > UI_CUSTOM_CSS_MAX_LENGTH) {
    return `CSS is too large (limit ${UI_CUSTOM_CSS_MAX_LENGTH} characters).`;
  }
  if (input.js.length > UI_CUSTOM_JS_MAX_LENGTH) {
    return `JavaScript is too large (limit ${UI_CUSTOM_JS_MAX_LENGTH} characters).`;
  }
  if (input.js.trim().length > 0) {
    try {
      // Compile only. The function is never invoked.
      new Function("sparky", wrapCustomUiScript(input.js));
    } catch (error) {
      return `JavaScript does not compile: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  return null;
}
