/**
 * Applies Sparky's customised UI (custom CSS and JavaScript from server settings).
 *
 * CSS goes into one `<style>` element. JavaScript runs as an inline `<script>` element,
 * which the desktop CSP allows, instead of `new Function`, which it does not. JavaScript
 * runs only when the user has approved this revision in Settings. Each revision runs
 * once: the teardown functions registered by the previous revision are called before
 * the new one runs.
 */
import { UI_CUSTOM_GLOBAL, wrapCustomUiScript } from "@sparky/shared/uiCustomization";

const STYLE_ELEMENT_ID = "sparky-custom-ui-style";

export interface CustomUiSource {
  readonly revision: number;
  readonly css: string;
  readonly js: string;
  readonly jsApproved: boolean;
}

interface RevisionState {
  readonly revision: number;
  readonly css: string;
  readonly js: string;
  /** Teardown callbacks registered by this revision's script. */
  readonly cleanups: Array<() => void>;
  disposed: boolean;
}

interface CustomUiApi {
  readonly root: HTMLElement;
  onCleanup(fn: () => void): void;
  reportError(error: unknown): void;
}

let applied: RevisionState | null = null;

/** Runs a cleanup now if its revision has already been replaced (for example, an async disposer). */
function runCleanup(cleanup: () => void): void {
  try {
    cleanup();
  } catch (error) {
    console.error("[Sparky custom UI] cleanup failed", error);
  }
}

function disposeRevision(state: RevisionState): void {
  state.disposed = true;
  for (const cleanup of state.cleanups.splice(0)) runCleanup(cleanup);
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
  // JavaScript that the user has not approved is treated as absent.
  const js = source.jsApproved ? source.js : "";
  if (
    applied &&
    applied.revision === source.revision &&
    applied.css === source.css &&
    applied.js === js
  ) {
    return;
  }

  if (applied) disposeRevision(applied);
  applied = null;

  applyStyle(source.css, doc);

  const state: RevisionState = {
    revision: source.revision,
    css: source.css,
    js,
    cleanups: [],
    disposed: false,
  };
  applied = state;
  if (!js.trim()) return;

  const api: CustomUiApi = {
    root: doc.documentElement,
    onCleanup: (fn) => {
      if (state.disposed) {
        runCleanup(fn);
        return;
      }
      state.cleanups.push(fn);
    },
    reportError: (error) => {
      console.error("[Sparky custom UI]", error);
    },
  };
  (globalThis as unknown as Record<string, unknown>)[UI_CUSTOM_GLOBAL] = api;

  const script = doc.createElement("script");
  script.textContent = wrapCustomUiScript(js);
  doc.head.appendChild(script);
  script.remove();
}
