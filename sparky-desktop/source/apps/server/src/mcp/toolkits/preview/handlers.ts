import * as Effect from "effect/Effect";
import type {
  PreviewAutomationError,
  PreviewAutomationOperation,
  PreviewAutomationRecordingArtifact,
  PreviewAutomationRecordingStatus,
  PreviewAutomationResizeResult,
  PreviewAutomationSnapshot,
  PreviewAutomationStatus,
  PreviewTabId,
} from "@sparky/contracts";

import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as PreviewAutomationBroker from "../../PreviewAutomationBroker.ts";
import { PreviewSnapshotToolkit, PreviewStandardToolkit, PreviewToolkit } from "./tools.ts";

/** Fields every browser tool accepts; everything else is operation-specific. */
interface CommonInput {
  readonly tabId?: PreviewTabId | undefined;
  readonly timeoutMs?: number | undefined;
  readonly [key: string]: unknown;
}

type InvokeServices =
  | McpInvocationContext.McpInvocationContext
  | PreviewAutomationBroker.PreviewAutomationBroker;

/**
 * The single path from a tool call to the desktop host. `tabId` selects the
 * tab and `timeoutMs` bounds the request for every operation alike; the host
 * receives the remaining fields (plus `timeoutMs`, which long-running host
 * operations such as waitFor also honor themselves).
 */
const invoke = Effect.fn("PreviewToolkit.invoke")(function* <A>(
  operation: PreviewAutomationOperation,
  input: CommonInput,
): Effect.fn.Return<A, PreviewAutomationError, InvokeServices> {
  const scope = yield* McpInvocationContext.requireMcpCapability("preview");
  const broker = yield* PreviewAutomationBroker.PreviewAutomationBroker;
  const { tabId, ...operationInput } = input;
  return yield* broker.invoke<A>({
    scope,
    operation,
    input: operationInput,
    ...(input.timeoutMs === undefined ? {} : { timeoutMs: input.timeoutMs }),
    ...(tabId === undefined ? {} : { tabId }),
  });
});

/** Operations that return structured data to the agent. */
const returning =
  <A>(operation: PreviewAutomationOperation) =>
  (input: CommonInput | undefined) =>
    invoke<A>(operation, input ?? {});

/** Operations that act on the page and report success with `null`. */
const acting = (operation: PreviewAutomationOperation) => (input: CommonInput | undefined) =>
  invoke<void>(operation, input ?? {}).pipe(Effect.as(null));

const handlers = {
  preview_status: returning<PreviewAutomationStatus>("status"),
  preview_open: (input) =>
    invoke<PreviewAutomationStatus>("open", {
      ...input,
      show: input.show ?? true,
      reuseExistingTab: input.reuseExistingTab ?? true,
    }),
  preview_navigate: returning<PreviewAutomationStatus>("navigate"),
  preview_resize: returning<PreviewAutomationResizeResult>("resize"),
  preview_snapshot: returning<PreviewAutomationSnapshot>("snapshot"),
  preview_click: acting("click"),
  preview_type: acting("type"),
  preview_press: acting("press"),
  preview_scroll: acting("scroll"),
  preview_evaluate: (input) =>
    invoke<unknown>("evaluate", input).pipe(Effect.map((result) => result ?? null)),
  preview_wait_for: acting("waitFor"),
  preview_recording_start: returning<PreviewAutomationRecordingStatus>("recordingStart"),
  preview_recording_stop: returning<PreviewAutomationRecordingArtifact>("recordingStop"),
} satisfies Parameters<typeof PreviewToolkit.toLayer>[0];

const { preview_snapshot, ...standardHandlers } = handlers;

export const PreviewStandardToolkitHandlersLive = PreviewStandardToolkit.toLayer(standardHandlers);

export const PreviewSnapshotToolkitHandlersLive = PreviewSnapshotToolkit.toLayer({
  preview_snapshot,
});

export const PreviewToolkitHandlersLive = PreviewToolkit.toLayer(handlers);
