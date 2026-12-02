import {
  ServerSettings,
  type McpServerConfig,
  type ServerSettingsPatch,
  type UiCustomization,
  type UiDesign,
} from "@sparky/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { deepMerge } from "./Struct.ts";
import { fromLenientJson } from "./schemaJson.ts";
import { createModelSelection } from "./model.ts";

const ServerSettingsJson = fromLenientJson(ServerSettings);
const decodeServerSettingsJson = Schema.decodeUnknownOption(ServerSettingsJson);

export interface PersistedServerObservabilitySettings {
  readonly otlpTracesUrl: string | undefined;
  readonly otlpMetricsUrl: string | undefined;
}

export function normalizePersistedServerSettingString(
  value: string | null | undefined,
): string | undefined {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

export function extractPersistedServerObservabilitySettings(input: {
  readonly observability?: {
    readonly otlpTracesUrl?: string;
    readonly otlpMetricsUrl?: string;
  };
}): PersistedServerObservabilitySettings {
  return {
    otlpTracesUrl: normalizePersistedServerSettingString(input.observability?.otlpTracesUrl),
    otlpMetricsUrl: normalizePersistedServerSettingString(input.observability?.otlpMetricsUrl),
  };
}

export function parsePersistedServerObservabilitySettings(
  raw: string,
): PersistedServerObservabilitySettings {
  const decoded = decodeServerSettingsJson(raw);
  if (Option.isSome(decoded)) {
    return extractPersistedServerObservabilitySettings(decoded.value);
  }
  return { otlpTracesUrl: undefined, otlpMetricsUrl: undefined };
}

function shouldReplaceTextGenerationModelSelection(
  patch: ServerSettingsPatch["textGenerationModelSelection"] | undefined,
): boolean {
  return Boolean(patch && (patch.instanceId !== undefined || patch.model !== undefined));
}

function mergeModelSelectionOptionsById(input: {
  current: ReadonlyArray<{ readonly id: string; readonly value: string | boolean }> | undefined;
  patch: ReadonlyArray<{ readonly id: string; readonly value: string | boolean }> | undefined;
}): Array<{ id: string; value: string | boolean }> | undefined {
  if (input.patch === undefined) {
    return input.current ? [...input.current] : undefined;
  }
  if (input.patch.length === 0) {
    return undefined;
  }

  const merged = new Map((input.current ?? []).map((selection) => [selection.id, selection.value]));
  for (const selection of input.patch) {
    merged.set(selection.id, selection.value);
  }
  return [...merged.entries()].map(([id, value]) => ({ id, value }));
}

/**
 * Applies a server settings patch while treating textGenerationModelSelection as
 * replace-on-provider/model updates. This prevents stale nested options from
 * surviving a reset patch that intentionally omits options.
 */
type UiCustomizationPatch = NonNullable<ServerSettingsPatch["uiCustomization"]>;

/**
 * Applies MCP server intents to the list as it is now. An add whose name is already
 * taken is ignored, so a stale client cannot create a duplicate.
 */
function applyMcpServerIntents(
  servers: ReadonlyArray<McpServerConfig>,
  intents: {
    readonly mcpServerAdd?: McpServerConfig | undefined;
    readonly mcpServerRemove?: string | undefined;
    readonly mcpServerEnabled?: { readonly id: string; readonly enabled: boolean } | undefined;
  },
): McpServerConfig[] {
  let result = [...servers];
  if (intents.mcpServerRemove !== undefined) {
    const id = intents.mcpServerRemove;
    result = result.filter((server) => server.id !== id);
  }
  if (intents.mcpServerEnabled !== undefined) {
    const { id, enabled } = intents.mcpServerEnabled;
    result = result.map((server) => (server.id === id ? { ...server, enabled } : server));
  }
  if (intents.mcpServerAdd !== undefined) {
    const added = intents.mcpServerAdd;
    const nameTaken = result.some(
      (server) => server.name.toLowerCase() === added.name.toLowerCase(),
    );
    if (!nameTaken) result = [...result, added];
  }
  return result;
}

/** Finds a design whose CSS and JavaScript match exactly, preferring one that is not archived. */
function designMatching(designs: ReadonlyArray<UiDesign>, css: string, js: string): string {
  const matches = designs.filter((design) => design.css === css && design.js === js);
  return (matches.find((design) => !design.archived) ?? matches[0])?.id ?? "";
}

/**
 * Adds a design to the library for new CSS and JavaScript and makes it the active one.
 * `jsApproved` is the approval that carries over to the design.
 */
export function recordUiDesign(
  current: UiCustomization,
  design: {
    readonly id: string;
    readonly name: string;
    readonly css: string;
    readonly js: string;
    readonly jsApproved: boolean;
    readonly now: number;
  },
): UiCustomization {
  return {
    ...current,
    designs: [
      ...current.designs,
      {
        id: design.id,
        name: design.name,
        css: design.css,
        js: design.js,
        jsApproved: design.jsApproved,
        archived: false,
        createdAt: design.now,
        updatedAt: design.now,
      },
    ],
    activeDesignId: design.id,
  };
}

/**
 * Applies a customization patch to the customization as it is now. `action`,
 * `designAction` and `approveRevision` are intents; the remaining fields are plain
 * values merged as before.
 */
function applyUiCustomizationPatch(
  current: UiCustomization,
  patch: UiCustomizationPatch | undefined,
): UiCustomization {
  if (!patch) return current;
  const {
    action,
    designAction,
    designCreate,
    designRename,
    designDuplicate,
    approveRevision,
    ...values
  } = patch;
  let ui: UiCustomization = { ...current, ...values };

  if (action === "undo") {
    const hasPrevious = current.previousCss !== current.css || current.previousJs !== current.js;
    if (!hasPrevious) return current;
    ui = {
      ...ui,
      css: current.previousCss,
      js: current.previousJs,
      // Undo brings back the previous JavaScript, which must be approved again if it differs.
      jsApproved: current.previousJs === current.js ? current.jsApproved : false,
      previousCss: current.css,
      previousJs: current.js,
      revision: current.revision + 1,
    };
    ui = { ...ui, activeDesignId: designMatching(ui.designs, ui.css, ui.js) };
  } else if (action === "remove") {
    if (current.css === "" && current.js === "") return current;
    ui = {
      ...ui,
      css: "",
      js: "",
      jsApproved: false,
      previousCss: current.css,
      previousJs: current.js,
      revision: current.revision + 1,
      activeDesignId: "",
    };
  }

  if (designCreate && !ui.designs.some((design) => design.id === designCreate.id)) {
    // The design records the JavaScript approval the content has right now. New JavaScript
    // is never approved by being added (the agent path always changes it to unapproved).
    ui = recordUiDesign(ui, {
      id: designCreate.id,
      name: designCreate.name,
      css: ui.css,
      js: ui.js,
      jsApproved: ui.jsApproved,
      now: Date.now(),
    });
  }

  if (designRename) {
    const { id, name } = designRename;
    if (ui.designs.some((design) => design.id === id)) {
      ui = {
        ...ui,
        designs: ui.designs.map((design) => (design.id === id ? { ...design, name } : design)),
      };
    }
  }

  if (designDuplicate && !ui.designs.some((design) => design.id === designDuplicate.id)) {
    const source = ui.designs.find((design) => design.id === designDuplicate.sourceId);
    if (source) {
      const now = Date.now();
      ui = {
        ...ui,
        designs: [
          ...ui.designs,
          {
            id: designDuplicate.id,
            name: designDuplicate.name,
            css: source.css,
            js: source.js,
            // A copy never inherits approval; its JavaScript is reviewed again before it runs.
            jsApproved: false,
            archived: false,
            createdAt: now,
            updatedAt: now,
          },
        ],
      };
    }
  }

  if (designAction) {
    const { type, id } = designAction;
    const design = ui.designs.find((candidate) => candidate.id === id);
    if (type === "archive" || type === "unarchive") {
      if (design) {
        ui = {
          ...ui,
          designs: ui.designs.map((candidate) =>
            candidate.id === id ? { ...candidate, archived: type === "archive" } : candidate,
          ),
        };
      }
    } else if (type === "activate") {
      if (design) {
        const sameContent = design.css === ui.css && design.js === ui.js;
        ui = sameContent
          ? { ...ui, activeDesignId: id, jsApproved: design.jsApproved }
          : {
              ...ui,
              css: design.css,
              js: design.js,
              jsApproved: design.jsApproved,
              previousCss: ui.css,
              previousJs: ui.js,
              revision: ui.revision + 1,
              activeDesignId: id,
            };
      }
    } else if (type === "delete") {
      if (design) {
        const wasActive = ui.activeDesignId === id;
        ui = {
          ...ui,
          designs: ui.designs.filter((candidate) => candidate.id !== id),
          ...(wasActive
            ? {
                css: "",
                js: "",
                jsApproved: false,
                previousCss: ui.css,
                previousJs: ui.js,
                revision: ui.revision + 1,
                activeDesignId: "",
              }
            : {}),
        };
      }
    }
  }

  // Approval applies only to the revision the user actually reviewed. It is also kept on
  // the active design, so switching back to that design does not ask again.
  if (approveRevision !== undefined && approveRevision === ui.revision && ui.js.trim() !== "") {
    ui = {
      ...ui,
      jsApproved: true,
      designs: ui.designs.map((candidate) =>
        candidate.id === ui.activeDesignId ? { ...candidate, jsApproved: true } : candidate,
      ),
    };
  }
  return ui;
}

export function applyServerSettingsPatch(
  current: ServerSettings,
  patch: ServerSettingsPatch,
): ServerSettings {
  const selectionPatch = patch.textGenerationModelSelection;
  const {
    automaticGitFetchInterval,
    mcpServerAdd,
    mcpServerRemove,
    mcpServerEnabled,
    uiCustomization: uiPatch,
    ...patchForMerge
  } = patch;
  const next = deepMerge(current, patchForMerge);
  const nextWithReplacements = {
    ...next,
    ...(patch.providerInstances !== undefined
      ? { providerInstances: patch.providerInstances }
      : {}),
    ...(automaticGitFetchInterval !== undefined ? { automaticGitFetchInterval } : {}),
    mcpServers: applyMcpServerIntents(next.mcpServers, {
      mcpServerAdd,
      mcpServerRemove,
      mcpServerEnabled,
    }),
    uiCustomization: applyUiCustomizationPatch(current.uiCustomization, uiPatch),
  };
  if (!selectionPatch) {
    return nextWithReplacements;
  }

  const instanceId = selectionPatch.instanceId ?? current.textGenerationModelSelection.instanceId;
  const model = selectionPatch.model ?? current.textGenerationModelSelection.model;
  const options = shouldReplaceTextGenerationModelSelection(selectionPatch)
    ? selectionPatch.options
    : mergeModelSelectionOptionsById({
        current: current.textGenerationModelSelection.options,
        patch: selectionPatch.options,
      });

  return {
    ...nextWithReplacements,
    textGenerationModelSelection: createModelSelection(instanceId, model, options),
  };
}
