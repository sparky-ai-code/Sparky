import * as vm from "node:vm";

import {
  UI_CUSTOM_CSS_MAX_LENGTH,
  UI_CUSTOM_JS_MAX_LENGTH,
  wrapCustomUiScript,
} from "@sparky/shared/uiCustomization";

/**
 * Returns an error message when the CSS or JS cannot be used, or `null` when valid.
 *
 * JS is compiled as a classic script, exactly as the browser will parse the wrapped
 * text, and is never executed. Compiling is a syntax check only: it does not limit what
 * the script can do, which is why JS also needs the user's approval before it runs.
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
      new vm.Script(wrapCustomUiScript(input.js), { filename: "sparky-custom-ui.js" });
    } catch (error) {
      return `JavaScript does not compile: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  return null;
}
