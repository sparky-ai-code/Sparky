import {
  PreviewAutomationClickInput,
  PreviewAutomationError,
  PreviewAutomationEvaluateInput,
  PreviewAutomationNavigateInput,
  PreviewAutomationOpenInput,
  PreviewAutomationPressInput,
  PreviewAutomationRecordingArtifact,
  PreviewAutomationRecordingStatus,
  PreviewAutomationResizeInput,
  PreviewAutomationResizeResult,
  PreviewAutomationScrollInput,
  PreviewAutomationSnapshot,
  PreviewAutomationStatus,
  PreviewAutomationTabTargetInput,
  PreviewAutomationTypeInput,
  PreviewAutomationWaitForInput,
} from "@sparky/contracts";
import * as Schema from "effect/Schema";
import { Tool, Toolkit } from "effect/unstable/ai";

import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as PreviewAutomationBroker from "../../PreviewAutomationBroker.ts";

const dependencies = [
  McpInvocationContext.McpInvocationContext,
  PreviewAutomationBroker.PreviewAutomationBroker,
];

/**
 * Every browser tool shares one annotation policy so clients can reason about
 * approval and retry behavior uniformly:
 * - observe:  read-only and idempotent (status, snapshot, wait_for)
 * - adjust:   changes browser state but cannot damage page data (open, navigate, ...)
 * - interact: acts on the page itself and may change its data (click, type, ...)
 * All of them reach the open web through the collaborative browser.
 */
const ANNOTATION_POLICIES = {
  observe: { readonly: true, destructive: false, idempotent: true },
  adjust: { readonly: false, destructive: false, idempotent: false },
  interact: { readonly: false, destructive: true, idempotent: false },
} as const;

const browserTool = <T extends Tool.Any>(
  tool: T,
  policy: keyof typeof ANNOTATION_POLICIES,
  title: string,
  options: { readonly idempotent?: boolean } = {},
): T => {
  const { readonly, destructive, idempotent } = ANNOTATION_POLICIES[policy];
  let annotated = tool
    .annotate(Tool.Title, title)
    .annotate(Tool.OpenWorld, true)
    .annotate(Tool.Destructive, destructive);
  if (readonly) annotated = annotated.annotate(Tool.Readonly, true);
  if (options.idempotent ?? idempotent) annotated = annotated.annotate(Tool.Idempotent, true);
  return annotated as T;
};

/** Shared tail of every description so tab targeting is explained identically. */
const TAB_CLAUSE =
  "Pass tabId to target a specific tab; omit it to use this agent session's current tab.";
const describe = (summary: string): string => `${summary} ${TAB_CLAUSE}`;

export const PreviewStatusTool = browserTool(
  Tool.make("preview_status", {
    description: describe(
      "Report whether a collaborative browser tab is automation-capable, including its URL, title, visibility, loading state, viewport mode, and measured CSS-pixel size.",
    ),
    parameters: PreviewAutomationTabTargetInput,
    success: PreviewAutomationStatus,
    failure: PreviewAutomationError,
    dependencies,
  }),
  "observe",
  "Get preview status",
);

export const PreviewOpenTool = browserTool(
  Tool.make("preview_open", {
    description: describe(
      "Show and initialize a collaborative browser tab. Set reuseExistingTab=false to create another tab instead of reusing one; tabId and reuseExistingTab=false cannot be combined.",
    ),
    parameters: PreviewAutomationOpenInput,
    success: PreviewAutomationStatus,
    failure: PreviewAutomationError,
    dependencies,
  }),
  "adjust",
  "Open browser preview",
);

export const PreviewNavigateTool = browserTool(
  Tool.make("preview_navigate", {
    description: describe(
      "Navigate a collaborative browser tab, using {url:'https://example.com'} for a website or {target:{kind:'environment-port',port:5173}} for a dev server. Exactly one of url or target is required.",
    ),
    parameters: PreviewAutomationNavigateInput,
    success: PreviewAutomationStatus,
    failure: PreviewAutomationError,
    dependencies,
  }),
  "adjust",
  "Navigate browser preview",
);

export const PreviewResizeTool = browserTool(
  Tool.make("preview_resize", {
    description: describe(
      "Resize a collaborative browser tab with {mode:'fill'}, {mode:'freeform',width:1024,height:768}, or {mode:'preset',preset:'iphone-16-pro',orientation:'portrait'}. This changes CSS layout breakpoints without changing the desktop browser user agent.",
    ),
    parameters: PreviewAutomationResizeInput,
    success: PreviewAutomationResizeResult,
    failure: PreviewAutomationError,
    dependencies,
  }),
  "adjust",
  "Resize browser viewport",
  { idempotent: true },
);

export const PreviewSnapshotTool = browserTool(
  Tool.make("preview_snapshot", {
    description: describe(
      "Inspect a page before interacting. Returns page state, semantic elements, diagnostics, action history, and a PNG screenshot.",
    ),
    parameters: PreviewAutomationTabTargetInput,
    success: PreviewAutomationSnapshot,
    failure: PreviewAutomationError,
    dependencies,
  }),
  "observe",
  "Inspect browser page",
);

export const PreviewClickTool = browserTool(
  Tool.make("preview_click", {
    description: describe(
      "Click exactly one target. Prefer a Playwright locator; selector accepts legacy CSS; x and y must be supplied together.",
    ),
    parameters: PreviewAutomationClickInput,
    success: Schema.Null,
    failure: PreviewAutomationError,
    dependencies,
  }),
  "interact",
  "Click preview page",
);

export const PreviewTypeTool = browserTool(
  Tool.make("preview_type", {
    description: describe(
      "Insert literal text into one input, or into the focused element when no locator or selector is given. Prefer a Playwright locator; set clear=true to replace existing text.",
    ),
    parameters: PreviewAutomationTypeInput,
    success: Schema.Null,
    failure: PreviewAutomationError,
    dependencies,
  }),
  "interact",
  "Type into preview page",
);

export const PreviewPressTool = browserTool(
  Tool.make("preview_press", {
    description: describe(
      "Press one keyboard key. Examples: {key:'Enter'}, {key:'Escape'}, or {key:'a',modifiers:['Meta']}.",
    ),
    parameters: PreviewAutomationPressInput,
    success: Schema.Null,
    failure: PreviewAutomationError,
    dependencies,
  }),
  "interact",
  "Press key in preview page",
);

export const PreviewScrollTool = browserTool(
  Tool.make("preview_scroll", {
    description: describe(
      "Scroll the page or a container. Positive deltaY scrolls down and positive deltaX scrolls right; a locator/selector targets a container.",
    ),
    parameters: PreviewAutomationScrollInput,
    success: Schema.Null,
    failure: PreviewAutomationError,
    dependencies,
  }),
  "adjust",
  "Scroll preview page",
);

export const PreviewEvaluateTool = browserTool(
  Tool.make("preview_evaluate", {
    description: describe(
      "Evaluate JavaScript in the page. Returns a serializable result up to 64 KB; the expression may mutate page state.",
    ),
    parameters: PreviewAutomationEvaluateInput,
    success: Schema.Unknown,
    failure: PreviewAutomationError,
    dependencies,
  }),
  "interact",
  "Evaluate JavaScript in preview",
);

export const PreviewWaitForTool = browserTool(
  Tool.make("preview_wait_for", {
    description: describe(
      "Wait until all supplied locator, selector, text, and URL conditions match. Use after click/type when the page changes asynchronously.",
    ),
    parameters: PreviewAutomationWaitForInput,
    success: Schema.Null,
    failure: PreviewAutomationError,
    dependencies,
  }),
  "observe",
  "Wait for preview page condition",
);

export const PreviewRecordingStartTool = browserTool(
  Tool.make("preview_recording_start", {
    description: describe("Start recording a collaborative browser tab."),
    parameters: PreviewAutomationTabTargetInput,
    success: PreviewAutomationRecordingStatus,
    failure: PreviewAutomationError,
    dependencies,
  }),
  "adjust",
  "Start browser recording",
);

export const PreviewRecordingStopTool = browserTool(
  Tool.make("preview_recording_stop", {
    description: describe(
      "Stop the active browser recording and save it as a local evidence artifact.",
    ),
    parameters: PreviewAutomationTabTargetInput,
    success: PreviewAutomationRecordingArtifact,
    failure: PreviewAutomationError,
    dependencies,
  }),
  "adjust",
  "Stop browser recording",
);

export const PreviewToolkit = Toolkit.make(
  PreviewStatusTool,
  PreviewOpenTool,
  PreviewNavigateTool,
  PreviewResizeTool,
  PreviewSnapshotTool,
  PreviewClickTool,
  PreviewTypeTool,
  PreviewPressTool,
  PreviewScrollTool,
  PreviewEvaluateTool,
  PreviewWaitForTool,
  PreviewRecordingStartTool,
  PreviewRecordingStopTool,
);

export const PreviewStandardToolkit = Toolkit.make(
  PreviewStatusTool,
  PreviewOpenTool,
  PreviewNavigateTool,
  PreviewResizeTool,
  PreviewClickTool,
  PreviewTypeTool,
  PreviewPressTool,
  PreviewScrollTool,
  PreviewEvaluateTool,
  PreviewWaitForTool,
  PreviewRecordingStartTool,
  PreviewRecordingStopTool,
);

export const PreviewSnapshotToolkit = Toolkit.make(PreviewSnapshotTool);
