/**
 * Shared rules for Sparky's customisable UI: size limits and the wrapper that runs the
 * approved JavaScript in the web app.
 *
 * The renderer runs CSS as a stylesheet and approved JS as an inline `<script>` element.
 * The desktop CSP allows inline scripts but not `eval`, so JS is never run through
 * `new Function` in the renderer.
 */

export const UI_CUSTOM_CSS_MAX_LENGTH = 100_000;
export const UI_CUSTOM_JS_MAX_LENGTH = 200_000;

/** Global the web app installs before running custom JS. */
export const UI_CUSTOM_GLOBAL = "__sparkyCustomUi";

/**
 * Wraps custom JS so that it has its own function scope (a leading "use strict" still
 * applies) and so that a thrown error is reported through `sparky.reportError` instead
 * of stopping the app. `sparky` is the helper object the web app provides.
 */
export function wrapCustomUiScript(js: string): string {
  return [
    `(function (sparky) {`,
    `try {`,
    `(function () {`,
    js,
    `})();`,
    `} catch (error) { sparky.reportError(error); }`,
    `})(window.${UI_CUSTOM_GLOBAL});`,
  ].join("\n");
}
