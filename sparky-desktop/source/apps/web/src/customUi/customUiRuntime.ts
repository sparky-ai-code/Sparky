/**
 * Applies Sparky's customised UI (custom CSS and JavaScript from server settings).
 *
 * CSS goes into one `<style>` element. JS runs as an inline `<script>` element, which
 * the desktop CSP allows, instead of `new Function`, which it does not. Each revision
 * runs once: the teardown functions registered by the previous revision are called
 * before the new JS runs, so a revision can replace the previous one cleanly.
 */
import { UI_CUSTOM_GLOBAL, wrapCustomUiScript } from "@sparky/shared/uiCustomization";

const STYLE_ELEMENT_ID = "sparky-custom-ui-style";

export interface CustomUiSource {
  readonly revision: number;
  readonly css: string;
  readonly js: string;
}

interface AppliedState {
  readonly source: CustomUiSource;
  readonly cleanups: Array<() => void>;
}

interface CustomUiApi {
  readonly root: HTMLElement;
  onCleanup(fn: () => void): void;
  reportError(error: unknown): void;
}

let applied: AppliedState | null = null;

function sameSource(a: CustomUiSource, b: CustomUiSource): boolean {
  return a.revision === b.revision && a.css === b.css && a.js === b.js;
}

function runCleanups(state: AppliedState): void {
  for (const cleanup of state.cleanups.splice(0)) {
    try {
      cleanup();
    } catch (error) {
      console.error("[Sparky custom UI] cleanup failed", error);
    }
  }
}

function applyStyle(css: string, doc: Document): void {
  let style = doc.getElementById(STYLE_ELEMENT_ID) as HTMLStyleElement | null;
  if (!css) {
    style?.remove();
    return;
  }
  if (!style) {
    style = doc.createElement("style");
    style.id = STYLE_ELEMENT_ID;
    doc.head.appendChild(style);
  }
  style.textContent = css;
}

/**
 * Makes the page match `source`. Safe to call on every render: if the revision and
 * contents are unchanged, nothing happens.
 */
export function applyCustomUi(source: CustomUiSource, doc: Document = document): void {
  if (applied && sameSource(applied.source, source)) return;

  if (applied) runCleanups(applied);
  applied = null;

  applyStyle(source.css, doc);

  const state: AppliedState = { source, cleanups: [] };
  applied = state;
  if (!source.js.trim()) return;

  const api: CustomUiApi = {
    root: doc.documentElement,
    onCleanup: (fn) => {
      state.cleanups.push(fn);
    },
    reportError: (error) => {
      console.error("[Sparky custom UI]", error);
    },
  };
  (globalThis as unknown as Record<string, unknown>)[UI_CUSTOM_GLOBAL] = api;

  const script = doc.createElement("script");
  script.textContent = wrapCustomUiScript(source.js);
  doc.head.appendChild(script);
  script.remove();
}
