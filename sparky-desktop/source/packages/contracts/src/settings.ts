import * as Effect from "effect/Effect";
import * as Duration from "effect/Duration";
import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";
import { TrimmedNonEmptyString, TrimmedString } from "./baseSchemas.ts";
import { DEFAULT_GIT_TEXT_GENERATION_MODEL, ProviderOptionSelections } from "./model.ts";
import { ModelSelection } from "./orchestration.ts";
import { ProviderInstanceConfig, ProviderInstanceId } from "./providerInstance.ts";

// ── Client Settings (local-only) ───────────────────────────────

export const AppLanguage = Schema.Literals(["en", "ar", "es"]);
export type AppLanguage = typeof AppLanguage.Type;
export const DEFAULT_APP_LANGUAGE: AppLanguage = "en";

export const TimestampFormat = Schema.Literals(["locale", "12-hour", "24-hour"]);
export type TimestampFormat = typeof TimestampFormat.Type;
export const DEFAULT_TIMESTAMP_FORMAT: TimestampFormat = "locale";

export const StreamingTextAnimation = Schema.Literals(["lift", "words"]);
export type StreamingTextAnimation = typeof StreamingTextAnimation.Type;
export const DEFAULT_STREAMING_TEXT_ANIMATION: StreamingTextAnimation = "lift";

export const ModelSelectorStyle = Schema.Literals(["menu", "slider"]);
export type ModelSelectorStyle = typeof ModelSelectorStyle.Type;
export const DEFAULT_MODEL_SELECTOR_STYLE: ModelSelectorStyle = "menu";

export const SidebarProjectSortOrder = Schema.Literals(["updated_at", "created_at", "manual"]);
export type SidebarProjectSortOrder = typeof SidebarProjectSortOrder.Type;
export const DEFAULT_SIDEBAR_PROJECT_SORT_ORDER: SidebarProjectSortOrder = "updated_at";

export const SidebarThreadSortOrder = Schema.Literals(["updated_at", "created_at"]);
export type SidebarThreadSortOrder = typeof SidebarThreadSortOrder.Type;
export const DEFAULT_SIDEBAR_THREAD_SORT_ORDER: SidebarThreadSortOrder = "updated_at";

// "vertical": labeled New chat / Schedule / Search rows.
// "horizontal": icon-only buttons in one row, with the thread list directly below.
export const SidebarLayout = Schema.Literals(["vertical", "horizontal"]);
export type SidebarLayout = typeof SidebarLayout.Type;
export const DEFAULT_SIDEBAR_LAYOUT: SidebarLayout = "horizontal";

export const SidebarProjectGroupingMode = Schema.Literals([
  "repository",
  "repository_path",
  "separate",
]);
export type SidebarProjectGroupingMode = typeof SidebarProjectGroupingMode.Type;
export const DEFAULT_SIDEBAR_PROJECT_GROUPING_MODE: SidebarProjectGroupingMode = "repository";
export const MIN_SIDEBAR_THREAD_PREVIEW_COUNT = 1;
export const MAX_SIDEBAR_THREAD_PREVIEW_COUNT = 24;
export const SidebarThreadPreviewCount = Schema.Int.check(
  Schema.isBetween({
    minimum: MIN_SIDEBAR_THREAD_PREVIEW_COUNT,
    maximum: MAX_SIDEBAR_THREAD_PREVIEW_COUNT,
  }),
);
export type SidebarThreadPreviewCount = typeof SidebarThreadPreviewCount.Type;
export const DEFAULT_SIDEBAR_THREAD_PREVIEW_COUNT: SidebarThreadPreviewCount = 18;

export const PullRequestReviewFocus = Schema.Literals(["security", "all", "critical", "simple"]);
export type PullRequestReviewFocus = typeof PullRequestReviewFocus.Type;
export const DEFAULT_PULL_REQUEST_REVIEW_FOCUS: PullRequestReviewFocus = "all";

export const PullRequestReviewEffort = Schema.Literals(["quick", "thorough", "deep"]);
export type PullRequestReviewEffort = typeof PullRequestReviewEffort.Type;
export const DEFAULT_PULL_REQUEST_REVIEW_EFFORT: PullRequestReviewEffort = "thorough";

/** Neutral glyphs a project can use as its icon. Keep in sync with the web icon map. */
export const PROJECT_ICON_GLYPH_NAMES = [
  "folder",
  "box",
  "layers",
  "hexagon",
  "circle",
  "square",
  "triangle",
  "book-open",
  "code",
  "globe",
  "compass",
  "star",
] as const;
export const ProjectIconGlyphName = Schema.Literals(PROJECT_ICON_GLYPH_NAMES);
export type ProjectIconGlyphName = typeof ProjectIconGlyphName.Type;

/** Uploaded project images are resized on the client to a small PNG data URL. */
export const PROJECT_ICON_IMAGE_MAX_LENGTH = 512 * 1024;

/** A letters icon holds at most this many code points, matching the icon editor. */
export const PROJECT_ICON_LETTER_LIMIT = 2;

/**
 * Counts code points rather than UTF-16 units, so astral characters such as `𐐀` count
 * once, as the editor does. `Schema.isMaxLength` counts UTF-16 units and would reject
 * a letters icon the editor accepted.
 */
const ProjectIconLetters = TrimmedNonEmptyString.check(
  Schema.makeFilter(
    (text) =>
      Array.from(text).length <= PROJECT_ICON_LETTER_LIMIT ||
      `Letters icons hold at most ${PROJECT_ICON_LETTER_LIMIT} characters.`,
  ),
);

/** A project's icon. Stored locally, keyed by project id, so it survives restarts. */
export const ProjectIcon = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("letters"),
    text: ProjectIconLetters,
  }),
  Schema.Struct({
    kind: Schema.Literal("glyph"),
    name: ProjectIconGlyphName,
  }),
  Schema.Struct({
    kind: Schema.Literal("image"),
    dataUrl: Schema.String.check(Schema.isMaxLength(PROJECT_ICON_IMAGE_MAX_LENGTH)),
  }),
]);
export type ProjectIcon = typeof ProjectIcon.Type;

// Read-aloud voice settings. The voice names come from the speech model at runtime,
// so only the default is fixed here; the speed and pause bounds are enforced on decode.
export const DEFAULT_READ_ALOUD_VOICE = "F2";
export const MIN_READ_ALOUD_SPEED = 0.5;
export const MAX_READ_ALOUD_SPEED = 2;
export const DEFAULT_READ_ALOUD_SPEED = 1;
export const MAX_READ_ALOUD_WORD_PAUSE_MS = 500;
export const DEFAULT_READ_ALOUD_WORD_PAUSE_MS = 0;
export const ReadAloudSpeed = Schema.Number.check(
  Schema.isBetween({ minimum: MIN_READ_ALOUD_SPEED, maximum: MAX_READ_ALOUD_SPEED }),
);
export const ReadAloudWordPauseMs = Schema.Int.check(
  Schema.isBetween({ minimum: 0, maximum: MAX_READ_ALOUD_WORD_PAUSE_MS }),
);

export const ClientSettingsSchema = Schema.Struct({
  language: AppLanguage.pipe(Schema.withDecodingDefault(Effect.succeed(DEFAULT_APP_LANGUAGE))),
  onboardingCompleted: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  onboardingUseCase: TrimmedString.pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  cloudDataSharingEnabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  profileName: TrimmedString.pipe(Schema.withDecodingDefault(Effect.succeed("Your profile"))),
  profileImage: TrimmedString.pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  autoOpenPlanSidebar: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  persistentBrowserProfileEnabled: Schema.Boolean.pipe(
    Schema.withDecodingDefault(Effect.succeed(true)),
  ),
  confirmThreadArchive: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  confirmThreadDelete: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  dismissedProviderUpdateNotificationKeys: Schema.Array(TrimmedNonEmptyString).pipe(
    Schema.withDecodingDefault(Effect.succeed([])),
  ),
  diffIgnoreWhitespace: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  // Model favorites. Historically keyed by provider kind, now
  // widened to `ProviderInstanceId` so users can favorite a specific model
  // on a custom provider instance (e.g. "Codex Personal · gpt-5") without
  // the UI collapsing it into the same bucket as the default Codex. The
  // widening is backward-compatible by construction: prior provider-kind
  // strings satisfy the `ProviderInstanceId` slug schema, so previously
  // persisted favorites decode unchanged and continue to point at the
  // default instance for their kind (because `defaultInstanceIdForDriver(kind)`
  // uses the same slug). The field name is kept as `provider` for storage
  // stability; new call sites should treat the value as an instance id.
  favorites: Schema.Array(
    Schema.Struct({
      provider: ProviderInstanceId,
      model: TrimmedNonEmptyString,
    }),
  ).pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  providerModelPreferences: Schema.Record(
    ProviderInstanceId,
    Schema.Struct({
      hiddenModels: Schema.Array(Schema.String).pipe(
        Schema.withDecodingDefault(Effect.succeed([])),
      ),
      modelOrder: Schema.Array(Schema.String).pipe(Schema.withDecodingDefault(Effect.succeed([]))),
    }),
  ).pipe(Schema.withDecodingDefault(Effect.succeed({}))),
  sidebarProjectGroupingMode: SidebarProjectGroupingMode.pipe(
    Schema.withDecodingDefault(Effect.succeed(DEFAULT_SIDEBAR_PROJECT_GROUPING_MODE)),
  ),
  sidebarProjectGroupingOverrides: Schema.Record(
    TrimmedNonEmptyString,
    SidebarProjectGroupingMode,
  ).pipe(Schema.withDecodingDefault(Effect.succeed({}))),
  sidebarProjectSortOrder: SidebarProjectSortOrder.pipe(
    Schema.withDecodingDefault(Effect.succeed(DEFAULT_SIDEBAR_PROJECT_SORT_ORDER)),
  ),
  sidebarThreadSortOrder: SidebarThreadSortOrder.pipe(
    Schema.withDecodingDefault(Effect.succeed(DEFAULT_SIDEBAR_THREAD_SORT_ORDER)),
  ),
  sidebarThreadPreviewCount: SidebarThreadPreviewCount.pipe(
    Schema.withDecodingDefault(Effect.succeed(DEFAULT_SIDEBAR_THREAD_PREVIEW_COUNT)),
  ),
  sidebarThreadsGroupedByProject: Schema.Boolean.pipe(
    Schema.withDecodingDefault(Effect.succeed(false)),
  ),
  autoScrollThreads: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  notifyOnAgentAttention: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  sidebarLayout: SidebarLayout.pipe(
    Schema.withDecodingDefault(Effect.succeed(DEFAULT_SIDEBAR_LAYOUT)),
  ),
  timestampFormat: TimestampFormat.pipe(
    Schema.withDecodingDefault(Effect.succeed(DEFAULT_TIMESTAMP_FORMAT)),
  ),
  streamingTextAnimation: StreamingTextAnimation.pipe(
    Schema.withDecodingDefault(Effect.succeed(DEFAULT_STREAMING_TEXT_ANIMATION)),
  ),
  modelSelectorStyle: ModelSelectorStyle.pipe(
    Schema.withDecodingDefault(Effect.succeed(DEFAULT_MODEL_SELECTOR_STYLE)),
  ),
  pullRequestReviewModelSelection: Schema.NullOr(ModelSelection).pipe(
    Schema.withDecodingDefault(Effect.succeed(null)),
  ),
  pullRequestReviewFocus: PullRequestReviewFocus.pipe(
    Schema.withDecodingDefault(Effect.succeed(DEFAULT_PULL_REQUEST_REVIEW_FOCUS)),
  ),
  pullRequestReviewEffort: PullRequestReviewEffort.pipe(
    Schema.withDecodingDefault(Effect.succeed(DEFAULT_PULL_REQUEST_REVIEW_EFFORT)),
  ),
  wordWrap: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  readAloudVoice: TrimmedNonEmptyString.pipe(
    Schema.withDecodingDefault(Effect.succeed(DEFAULT_READ_ALOUD_VOICE)),
  ),
  readAloudSpeed: ReadAloudSpeed.pipe(
    Schema.withDecodingDefault(Effect.succeed(DEFAULT_READ_ALOUD_SPEED)),
  ),
  readAloudWordPauseMs: ReadAloudWordPauseMs.pipe(
    Schema.withDecodingDefault(Effect.succeed(DEFAULT_READ_ALOUD_WORD_PAUSE_MS)),
  ),
  projectIcons: Schema.Record(TrimmedNonEmptyString, ProjectIcon).pipe(
    Schema.withDecodingDefault(Effect.succeed({})),
  ),
});
export type ClientSettings = typeof ClientSettingsSchema.Type;

export const DEFAULT_CLIENT_SETTINGS: ClientSettings = Schema.decodeSync(ClientSettingsSchema)({});

// ── Server Settings (server-authoritative) ────────────────────

export const ThreadEnvMode = Schema.Literals(["local", "worktree"]);
export type ThreadEnvMode = typeof ThreadEnvMode.Type;

const makeBinaryPathSetting = (fallback: string) =>
  TrimmedString.pipe(
    Schema.decodeTo(
      Schema.String,
      SchemaTransformation.transformOrFail({
        decode: (value) => Effect.succeed(value || fallback),
        encode: (value) => Effect.succeed(value),
      }),
    ),
    Schema.withDecodingDefault(Effect.succeed(fallback)),
  );

export type ProviderSettingsFormControl = "text" | "password" | "textarea" | "switch";

export interface ProviderSettingsFormAnnotation {
  readonly control?: ProviderSettingsFormControl | undefined;
  readonly placeholder?: string | undefined;
  readonly hidden?: boolean | undefined;
  readonly clearWhenEmpty?: "omit" | "persist" | undefined;
}

export interface ProviderSettingsFormSchemaAnnotation {
  readonly order?: readonly string[] | undefined;
}

declare module "effect/Schema" {
  namespace Annotations {
    interface Annotations {
      readonly providerSettingsForm?: ProviderSettingsFormAnnotation | undefined;
      readonly providerSettingsFormSchema?: ProviderSettingsFormSchemaAnnotation | undefined;
    }
  }
}

export type ProviderSettingsOrder<Fields extends Schema.Struct.Fields> = readonly Extract<
  keyof Fields,
  string
>[];

export function makeProviderSettingsSchema<const Fields extends Schema.Struct.Fields>(
  fields: Fields,
  options?: {
    readonly order?: ProviderSettingsOrder<Fields> | undefined;
  },
): Schema.Struct<Fields> {
  return Schema.Struct(fields).pipe(
    Schema.annotate({
      providerSettingsFormSchema:
        options?.order === undefined ? undefined : { order: options.order },
    }),
  );
}

export const CodexSettings = makeProviderSettingsSchema(
  {
    enabled: Schema.Boolean.pipe(
      Schema.withDecodingDefault(Effect.succeed(true)),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
    binaryPath: makeBinaryPathSetting("codex").pipe(
      Schema.annotateKey({
        title: "Binary path",
        description: "Path to the Codex binary used by this instance.",
        providerSettingsForm: { placeholder: "codex", clearWhenEmpty: "omit" },
      }),
    ),
    homePath: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "CODEX_HOME path",
        description: "Custom Codex home and config directory.",
        providerSettingsForm: {
          placeholder: "~/.codex",
          clearWhenEmpty: "omit",
        },
      }),
    ),
    shadowHomePath: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Shadow home path",
        description:
          "Account-specific Codex home. Keeps auth.json separate while sharing state from CODEX_HOME.",
        providerSettingsForm: {
          placeholder: "~/.codex-t3/personal",
          clearWhenEmpty: "omit",
        },
      }),
    ),
    launchArgs: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Launch arguments",
        description: "Additional CLI arguments passed to codex app-server on session start.",
      }),
    ),
    customModels: Schema.Array(Schema.String).pipe(
      Schema.withDecodingDefault(Effect.succeed([])),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
  },
  {
    order: ["binaryPath", "homePath", "shadowHomePath", "launchArgs"],
  },
);
export type CodexSettings = typeof CodexSettings.Type;

export const ClaudeSettings = makeProviderSettingsSchema(
  {
    enabled: Schema.Boolean.pipe(
      Schema.withDecodingDefault(Effect.succeed(true)),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
    binaryPath: makeBinaryPathSetting("claude").pipe(
      Schema.annotateKey({
        title: "Binary path",
        description: "Path to the Claude binary used by this instance.",
        providerSettingsForm: { placeholder: "claude", clearWhenEmpty: "omit" },
      }),
    ),
    homePath: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "CLAUDE_CONFIG_DIR path",
        description:
          "Custom Claude home and config directory. Keeps .claude.json and .claude separate.",
        providerSettingsForm: { placeholder: "~/.claude", clearWhenEmpty: "omit" },
      }),
    ),
    customModels: Schema.Array(Schema.String).pipe(
      Schema.withDecodingDefault(Effect.succeed([])),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
    launchArgs: Schema.String.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Launch arguments",
        description: "Additional CLI arguments passed on session start.",
        providerSettingsForm: {
          placeholder: "e.g. --chrome",
          clearWhenEmpty: "omit",
        },
      }),
    ),
  },
  {
    order: ["binaryPath", "homePath", "launchArgs"],
  },
);
export type ClaudeSettings = typeof ClaudeSettings.Type;

export const CursorSettings = makeProviderSettingsSchema(
  {
    enabled: Schema.Boolean.pipe(
      Schema.withDecodingDefault(Effect.succeed(false)),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
    binaryPath: makeBinaryPathSetting("cursor-agent").pipe(
      Schema.annotateKey({
        title: "Binary path",
        description: "Path to the Cursor agent binary.",
        providerSettingsForm: { placeholder: "cursor-agent", clearWhenEmpty: "omit" },
      }),
    ),
    apiEndpoint: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "API endpoint",
        description: "Override the Cursor API endpoint for this instance.",
        providerSettingsForm: {
          placeholder: "https://...",
          clearWhenEmpty: "omit",
        },
      }),
    ),
    customModels: Schema.Array(Schema.String).pipe(
      Schema.withDecodingDefault(Effect.succeed([])),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
  },
  {
    order: ["binaryPath", "apiEndpoint"],
  },
);
export type CursorSettings = typeof CursorSettings.Type;

export const GrokSettings = makeProviderSettingsSchema(
  {
    enabled: Schema.Boolean.pipe(
      Schema.withDecodingDefault(Effect.succeed(true)),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
    binaryPath: makeBinaryPathSetting("grok").pipe(
      Schema.annotateKey({
        title: "Binary path",
        description: "Path to the Grok CLI binary.",
        providerSettingsForm: { placeholder: "grok", clearWhenEmpty: "omit" },
      }),
    ),
    customModels: Schema.Array(Schema.String).pipe(
      Schema.withDecodingDefault(Effect.succeed([])),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
  },
  {
    order: ["binaryPath"],
  },
);
export type GrokSettings = typeof GrokSettings.Type;

export const OpenCodeSettings = makeProviderSettingsSchema(
  {
    enabled: Schema.Boolean.pipe(
      Schema.withDecodingDefault(Effect.succeed(true)),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
    binaryPath: makeBinaryPathSetting("opencode").pipe(
      Schema.annotateKey({
        title: "Binary path",
        description: "Path to the OpenCode binary.",
        providerSettingsForm: {
          placeholder: "opencode",
          clearWhenEmpty: "omit",
        },
      }),
    ),
    serverUrl: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Server URL",
        description: "Leave blank to let Sparky spawn the server when needed.",
        providerSettingsForm: {
          placeholder: "http://127.0.0.1:4096",
          clearWhenEmpty: "omit",
        },
      }),
    ),
    serverPassword: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Server password",
        description: "Stored in plain text on disk.",
        providerSettingsForm: {
          control: "password",
          placeholder: "Optional",
          clearWhenEmpty: "omit",
        },
      }),
    ),
    customModels: Schema.Array(Schema.String).pipe(
      Schema.withDecodingDefault(Effect.succeed([])),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
  },
  {
    order: ["binaryPath", "serverUrl", "serverPassword"],
  },
);
export type OpenCodeSettings = typeof OpenCodeSettings.Type;

export const ObservabilitySettings = Schema.Struct({
  otlpTracesUrl: TrimmedString.pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  otlpMetricsUrl: TrimmedString.pipe(Schema.withDecodingDefault(Effect.succeed(""))),
});
export type ObservabilitySettings = typeof ObservabilitySettings.Type;

export const DEFAULT_AUTOMATIC_GIT_FETCH_INTERVAL = Duration.seconds(30);

/** Personality presets that modify Sparky's system prompt tone and behavior. */
export const SparkyPersonality = Schema.Literals(["coding", "everyday"]);
export type SparkyPersonality = typeof SparkyPersonality.Type;

const PositiveCheckpointInteger = Schema.Int.check(Schema.isGreaterThan(0));
export const CheckpointSettings = Schema.Struct({
  enabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  maximumCheckpointsPerProject: PositiveCheckpointInteger.pipe(
    Schema.withDecodingDefault(Effect.succeed(200)),
  ),
  maximumTotalStorageBytes: PositiveCheckpointInteger.pipe(
    Schema.withDecodingDefault(Effect.succeed(10 * 1024 * 1024 * 1024)),
  ),
  maximumFileSizeBytes: PositiveCheckpointInteger.pipe(
    Schema.withDecodingDefault(Effect.succeed(50 * 1024 * 1024)),
  ),
  ignoredPaths: Schema.Array(TrimmedNonEmptyString).pipe(
    Schema.withDecodingDefault(Effect.succeed([])),
  ),
  beforeTerminalCommands: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  afterTerminalCommands: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  automaticCleanup: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
});
export type CheckpointSettings = typeof CheckpointSettings.Type;

export const McpServerConnectionStatus = Schema.Struct({
  id: TrimmedNonEmptyString,
  status: Schema.Literals(["online", "offline"]),
  checkedAt: Schema.Number,
  toolCount: Schema.Number,
});
export type McpServerConnectionStatus = typeof McpServerConnectionStatus.Type;

export const McpServerTransport = Schema.Literals(["http", "stdio"]);
export type McpServerTransport = typeof McpServerTransport.Type;

const McpServerBaseFields = {
  id: TrimmedNonEmptyString,
  name: TrimmedNonEmptyString,
  args: Schema.Array(Schema.String).pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  authorizationToken: TrimmedString.pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  authorizationTokenRedacted: Schema.Boolean.pipe(
    Schema.withDecodingDefault(Effect.succeed(false)),
  ),
  enabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
};

// A streamable HTTP server. Entries saved before `transport` existed are HTTP servers.
export const HttpMcpServerConfig = Schema.Struct({
  ...McpServerBaseFields,
  transport: Schema.Literal("http").pipe(
    Schema.withDecodingDefault(Effect.succeed("http" as const)),
  ),
  url: Schema.String.check(Schema.isPattern(/^https?:\/\/\S+$/u)),
  command: Schema.String.pipe(Schema.withDecodingDefault(Effect.succeed(""))),
});

// A local server started as a process: `command` plus `args`, with no shell.
export const StdioMcpServerConfig = Schema.Struct({
  ...McpServerBaseFields,
  transport: Schema.Literal("stdio"),
  url: Schema.String.pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  command: TrimmedNonEmptyString,
});

export const McpServerConfig = Schema.Union([StdioMcpServerConfig, HttpMcpServerConfig]);
export type McpServerConfig = typeof McpServerConfig.Type;

// Sparky's own UI, customised at runtime by the agent (via the sparky_ui_* tools)
// or by the user. `css` is injected as a stylesheet and `js` runs once per revision
// as an inline script with a `sparky` helper object. The previous version is kept so
// a change can be reverted.
// JavaScript never runs until the user approves that exact revision in Settings. Any
// change to `js` made through the agent tools clears approval, so a prompt-injected
// script cannot execute on its own.
// A saved design in the customization library. Each design keeps its own JavaScript
// approval, so switching to it re-applies exactly what the user approved for it.
export const UiDesign = Schema.Struct({
  id: TrimmedNonEmptyString,
  name: TrimmedNonEmptyString,
  css: Schema.String.pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  js: Schema.String.pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  jsApproved: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  archived: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  createdAt: Schema.Number.pipe(Schema.withDecodingDefault(Effect.succeed(0))),
  updatedAt: Schema.Number.pipe(Schema.withDecodingDefault(Effect.succeed(0))),
});
export type UiDesign = typeof UiDesign.Type;

export const UiCustomization = Schema.Struct({
  css: Schema.String.pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  js: Schema.String.pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  jsApproved: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  // The library of designs, and the id of the design currently applied ("" when none).
  designs: Schema.Array(UiDesign).pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  activeDesignId: Schema.String.pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  revision: Schema.Number.pipe(Schema.withDecodingDefault(Effect.succeed(0))),
  previousCss: Schema.String.pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  previousJs: Schema.String.pipe(Schema.withDecodingDefault(Effect.succeed(""))),
});
export type UiCustomization = typeof UiCustomization.Type;

// Intents are applied by the server to the latest settings, under the settings write lock.
// They never send a whole list or record, so a stale client cannot overwrite a newer change.
const UiCustomizationPatch = Schema.Struct({
  // "undo" restores the previous revision; "remove" clears CSS and JS.
  action: Schema.optionalKey(Schema.Literals(["undo", "remove"])),
  // Adds the current CSS and JavaScript to the library as a new design, with the given id and name.
  // The design never starts approved, so it cannot grant approval by being added.
  designCreate: Schema.optionalKey(
    Schema.Struct({ id: TrimmedNonEmptyString, name: TrimmedNonEmptyString }),
  ),
  // Library actions: apply a design, archive or restore it, or delete it.
  designAction: Schema.optionalKey(
    Schema.Struct({
      type: Schema.Literals(["activate", "archive", "unarchive", "delete"]),
      id: TrimmedNonEmptyString,
    }),
  ),
  // Renames a library design. The name is the only field that changes.
  designRename: Schema.optionalKey(
    Schema.Struct({ id: TrimmedNonEmptyString, name: TrimmedNonEmptyString }),
  ),
  // Copies a library design to a new id and name. The copy never starts approved, so its
  // JavaScript must be reviewed again before it runs.
  designDuplicate: Schema.optionalKey(
    Schema.Struct({
      sourceId: TrimmedNonEmptyString,
      id: TrimmedNonEmptyString,
      name: TrimmedNonEmptyString,
    }),
  ),
  // Approves the JavaScript only if the stored revision still equals this value.
  approveRevision: Schema.optionalKey(Schema.Number),
  css: Schema.optionalKey(Schema.String),
  js: Schema.optionalKey(Schema.String),
  jsApproved: Schema.optionalKey(Schema.Boolean),
  revision: Schema.optionalKey(Schema.Number),
  previousCss: Schema.optionalKey(Schema.String),
  previousJs: Schema.optionalKey(Schema.String),
});

export const ComputerUseSettings = Schema.Struct({
  enabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  customInstructions: TrimmedString.pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  cursorThemeId: TrimmedString.pipe(Schema.withDecodingDefault(Effect.succeed("cua.default"))),
});
export type ComputerUseSettings = typeof ComputerUseSettings.Type;

export const ServerSettings = Schema.Struct({
  mcpServers: Schema.Array(McpServerConfig).pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  computerUse: ComputerUseSettings.pipe(Schema.withDecodingDefault(Effect.succeed({}))),
  uiCustomization: UiCustomization.pipe(Schema.withDecodingDefault(Effect.succeed({}))),
  customInstructions: TrimmedString.pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  sparkyPersonality: SparkyPersonality.pipe(
    Schema.withDecodingDefault(Effect.succeed("coding" as const)),
  ),
  // Keep the live assistant text visible while tools and plans are running.
  // Buffered delivery makes the final segment appear to be missing until the
  // user interrupts or the provider emits turn.completed.
  enableAssistantStreaming: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  sparkyProcessPrewarming: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  checkpoints: CheckpointSettings.pipe(Schema.withDecodingDefault(Effect.succeed({}))),
  enableProviderUpdateChecks: Schema.Boolean.pipe(
    Schema.withDecodingDefault(Effect.succeed(false)),
  ),
  automaticGitFetchInterval: Schema.DurationFromMillis.pipe(
    Schema.withDecodingDefault(
      Effect.succeed(Duration.toMillis(DEFAULT_AUTOMATIC_GIT_FETCH_INTERVAL)),
    ),
  ),
  defaultThreadEnvMode: ThreadEnvMode.pipe(
    Schema.withDecodingDefault(Effect.succeed("local" as const satisfies ThreadEnvMode)),
  ),
  newWorktreesStartFromOrigin: Schema.Boolean.pipe(
    Schema.withDecodingDefault(Effect.succeed(true)),
  ),
  addProjectBaseDirectory: TrimmedString.pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  textGenerationModelSelection: ModelSelection.pipe(
    Schema.withDecodingDefault(
      Effect.succeed({
        instanceId: ProviderInstanceId.make("sparky"),
        model: "openai/gpt-4o-mini",
      }),
    ),
  ),
  sparkyCloudUrl: TrimmedString.pipe(Schema.withDecodingDefault(Effect.succeed(""))),

  // Legacy single-instance-per-driver settings. Continues to be the source
  // of truth until `providerInstances` (below) lands per-driver migration
  // shims and the server starts hydrating instances from it. Driver-specific
  // schemas live here for the duration of the migration; once each driver
  // owns its config in its own package, this struct shrinks to nothing and
  // is removed entirely.
  providers: Schema.Struct({
    codex: CodexSettings.pipe(Schema.withDecodingDefault(Effect.succeed({}))),
    claudeAgent: ClaudeSettings.pipe(Schema.withDecodingDefault(Effect.succeed({}))),
    cursor: CursorSettings.pipe(Schema.withDecodingDefault(Effect.succeed({}))),
    grok: GrokSettings.pipe(Schema.withDecodingDefault(Effect.succeed({}))),
    opencode: OpenCodeSettings.pipe(Schema.withDecodingDefault(Effect.succeed({}))),
  }).pipe(Schema.withDecodingDefault(Effect.succeed({}))),
  // New driver-agnostic instance map. Keyed by `ProviderInstanceId`; values
  // are `ProviderInstanceConfig` envelopes. The driver-specific config blob
  // is `Schema.Unknown` at this layer so envelopes with unknown drivers
  // (forks, downgrades, in-flight PR branches) round-trip without loss.
  // See providerInstance.ts for the forward/backward compatibility invariant.
  providerInstances: Schema.Record(ProviderInstanceId, ProviderInstanceConfig).pipe(
    Schema.withDecodingDefault(Effect.succeed({})),
  ),
  observability: ObservabilitySettings.pipe(Schema.withDecodingDefault(Effect.succeed({}))),
});
export type ServerSettings = typeof ServerSettings.Type;

export const DEFAULT_SERVER_SETTINGS: ServerSettings = Schema.decodeSync(ServerSettings)({});

export const ServerSettingsOperation = Schema.Literals([
  "normalize",
  "check-exists",
  "read-file",
  "read-secret",
  "remove-secret",
  "remove-stale-secret",
  "write-secret",
  "write-file",
  "prepare-directory",
]);
export type ServerSettingsOperation = typeof ServerSettingsOperation.Type;

export class ServerSettingsError extends Schema.TaggedErrorClass<ServerSettingsError>()(
  "ServerSettingsError",
  {
    settingsPath: Schema.String,
    operation: ServerSettingsOperation,
    providerInstanceId: Schema.optional(Schema.String),
    environmentVariable: Schema.optional(Schema.String),
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    const provider =
      this.providerInstanceId === undefined ? "" : ` for provider ${this.providerInstanceId}`;
    const variable =
      this.environmentVariable === undefined
        ? ""
        : ` and environment variable ${this.environmentVariable}`;
    return `Server settings ${this.operation} failed${provider}${variable} at ${this.settingsPath}.`;
  }
}

// ── Unified type ─────────────────────────────────────────────────────

export type UnifiedSettings = ServerSettings & ClientSettings;
export const DEFAULT_UNIFIED_SETTINGS: UnifiedSettings = {
  ...DEFAULT_SERVER_SETTINGS,
  ...DEFAULT_CLIENT_SETTINGS,
};

// ── Server Settings Patch (replace with a Schema.deepPartial if available) ──────────────────────────────────────────

const ModelSelectionPatch = Schema.Struct({
  instanceId: Schema.optionalKey(ProviderInstanceId),
  model: Schema.optionalKey(TrimmedNonEmptyString),
  options: Schema.optionalKey(ProviderOptionSelections),
});

const ComputerUseSettingsPatch = Schema.Struct({
  enabled: Schema.optionalKey(Schema.Boolean),
  customInstructions: Schema.optionalKey(TrimmedString),
  cursorThemeId: Schema.optionalKey(TrimmedString),
});

const CodexSettingsPatch = Schema.Struct({
  enabled: Schema.optionalKey(Schema.Boolean),
  binaryPath: Schema.optionalKey(TrimmedString),
  homePath: Schema.optionalKey(TrimmedString),
  shadowHomePath: Schema.optionalKey(TrimmedString),
  launchArgs: Schema.optionalKey(TrimmedString),
  customModels: Schema.optionalKey(Schema.Array(Schema.String)),
});

const ClaudeSettingsPatch = Schema.Struct({
  enabled: Schema.optionalKey(Schema.Boolean),
  binaryPath: Schema.optionalKey(TrimmedString),
  homePath: Schema.optionalKey(TrimmedString),
  customModels: Schema.optionalKey(Schema.Array(Schema.String)),
  launchArgs: Schema.optionalKey(TrimmedString),
});

const CursorSettingsPatch = Schema.Struct({
  enabled: Schema.optionalKey(Schema.Boolean),
  binaryPath: Schema.optionalKey(TrimmedString),
  apiEndpoint: Schema.optionalKey(TrimmedString),
  customModels: Schema.optionalKey(Schema.Array(Schema.String)),
});

const GrokSettingsPatch = Schema.Struct({
  enabled: Schema.optionalKey(Schema.Boolean),
  binaryPath: Schema.optionalKey(TrimmedString),
  customModels: Schema.optionalKey(Schema.Array(Schema.String)),
});

const OpenCodeSettingsPatch = Schema.Struct({
  enabled: Schema.optionalKey(Schema.Boolean),
  binaryPath: Schema.optionalKey(TrimmedString),
  serverUrl: Schema.optionalKey(TrimmedString),
  serverPassword: Schema.optionalKey(TrimmedString),
  customModels: Schema.optionalKey(Schema.Array(Schema.String)),
});

const CheckpointSettingsPatch = Schema.Struct({
  enabled: Schema.optionalKey(Schema.Boolean),
  maximumCheckpointsPerProject: Schema.optionalKey(PositiveCheckpointInteger),
  maximumTotalStorageBytes: Schema.optionalKey(PositiveCheckpointInteger),
  maximumFileSizeBytes: Schema.optionalKey(PositiveCheckpointInteger),
  ignoredPaths: Schema.optionalKey(Schema.Array(TrimmedNonEmptyString)),
  beforeTerminalCommands: Schema.optionalKey(Schema.Boolean),
  afterTerminalCommands: Schema.optionalKey(Schema.Boolean),
  automaticCleanup: Schema.optionalKey(Schema.Boolean),
});

export const ServerSettingsPatch = Schema.Struct({
  mcpServers: Schema.optionalKey(Schema.Array(McpServerConfig)),
  // Intents for MCP servers: applied to the latest list, so concurrent edits are kept.
  mcpServerAdd: Schema.optionalKey(McpServerConfig),
  mcpServerRemove: Schema.optionalKey(TrimmedNonEmptyString),
  mcpServerEnabled: Schema.optionalKey(
    Schema.Struct({ id: TrimmedNonEmptyString, enabled: Schema.Boolean }),
  ),
  computerUse: Schema.optionalKey(ComputerUseSettingsPatch),
  uiCustomization: Schema.optionalKey(UiCustomizationPatch),
  // Server settings
  customInstructions: Schema.optionalKey(TrimmedString),
  sparkyPersonality: Schema.optionalKey(SparkyPersonality),
  enableAssistantStreaming: Schema.optionalKey(Schema.Boolean),
  sparkyProcessPrewarming: Schema.optionalKey(Schema.Boolean),
  checkpoints: Schema.optionalKey(CheckpointSettingsPatch),
  enableProviderUpdateChecks: Schema.optionalKey(Schema.Boolean),
  automaticGitFetchInterval: Schema.optionalKey(Schema.DurationFromMillis),
  defaultThreadEnvMode: Schema.optionalKey(ThreadEnvMode),
  newWorktreesStartFromOrigin: Schema.optionalKey(Schema.Boolean),
  addProjectBaseDirectory: Schema.optionalKey(TrimmedString),
  textGenerationModelSelection: Schema.optionalKey(ModelSelectionPatch),
  sparkyCloudUrl: Schema.optionalKey(TrimmedString),
  observability: Schema.optionalKey(
    Schema.Struct({
      otlpTracesUrl: Schema.optionalKey(TrimmedString),
      otlpMetricsUrl: Schema.optionalKey(TrimmedString),
    }),
  ),
  providers: Schema.optionalKey(
    Schema.Struct({
      codex: Schema.optionalKey(CodexSettingsPatch),
      claudeAgent: Schema.optionalKey(ClaudeSettingsPatch),
      cursor: Schema.optionalKey(CursorSettingsPatch),
      grok: Schema.optionalKey(GrokSettingsPatch),
      opencode: Schema.optionalKey(OpenCodeSettingsPatch),
    }),
  ),
  // Whole-map replacement for the new instance config. Patching individual
  // entries is intentionally out of scope: the map is small, and partial
  // patches risk leaving driver-specific config in a half-merged state.
  // The web UI sends a fully-formed map every time it edits this field.
  providerInstances: Schema.optionalKey(Schema.Record(ProviderInstanceId, ProviderInstanceConfig)),
});
export type ServerSettingsPatch = typeof ServerSettingsPatch.Type;

export const ClientSettingsPatch = Schema.Struct({
  language: Schema.optionalKey(AppLanguage),
  onboardingCompleted: Schema.optionalKey(Schema.Boolean),
  onboardingUseCase: Schema.optionalKey(TrimmedString),
  cloudDataSharingEnabled: Schema.optionalKey(Schema.Boolean),
  profileName: Schema.optionalKey(TrimmedString),
  profileImage: Schema.optionalKey(TrimmedString),
  autoOpenPlanSidebar: Schema.optionalKey(Schema.Boolean),
  confirmThreadArchive: Schema.optionalKey(Schema.Boolean),
  confirmThreadDelete: Schema.optionalKey(Schema.Boolean),
  diffIgnoreWhitespace: Schema.optionalKey(Schema.Boolean),
  favorites: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        provider: ProviderInstanceId,
        model: TrimmedNonEmptyString,
      }),
    ),
  ),
  providerModelPreferences: Schema.optionalKey(
    Schema.Record(
      ProviderInstanceId,
      Schema.Struct({
        hiddenModels: Schema.Array(Schema.String).pipe(
          Schema.withDecodingDefault(Effect.succeed([])),
        ),
        modelOrder: Schema.Array(Schema.String).pipe(
          Schema.withDecodingDefault(Effect.succeed([])),
        ),
      }),
    ),
  ),
  sidebarProjectGroupingMode: Schema.optionalKey(SidebarProjectGroupingMode),
  sidebarProjectGroupingOverrides: Schema.optionalKey(
    Schema.Record(TrimmedNonEmptyString, SidebarProjectGroupingMode),
  ),
  sidebarProjectSortOrder: Schema.optionalKey(SidebarProjectSortOrder),
  sidebarThreadSortOrder: Schema.optionalKey(SidebarThreadSortOrder),
  sidebarThreadPreviewCount: Schema.optionalKey(SidebarThreadPreviewCount),
  sidebarThreadsGroupedByProject: Schema.optionalKey(Schema.Boolean),
  sidebarLayout: Schema.optionalKey(SidebarLayout),
  timestampFormat: Schema.optionalKey(TimestampFormat),
  streamingTextAnimation: Schema.optionalKey(StreamingTextAnimation),
  pullRequestReviewModelSelection: Schema.optionalKey(Schema.NullOr(ModelSelection)),
  pullRequestReviewFocus: Schema.optionalKey(PullRequestReviewFocus),
  pullRequestReviewEffort: Schema.optionalKey(PullRequestReviewEffort),
  wordWrap: Schema.optionalKey(Schema.Boolean),
  readAloudVoice: Schema.optionalKey(TrimmedNonEmptyString),
  readAloudSpeed: Schema.optionalKey(ReadAloudSpeed),
  readAloudWordPauseMs: Schema.optionalKey(ReadAloudWordPauseMs),
  projectIcons: Schema.optionalKey(Schema.Record(TrimmedNonEmptyString, ProjectIcon)),
  autoScrollThreads: Schema.optionalKey(Schema.Boolean),
  notifyOnAgentAttention: Schema.optionalKey(Schema.Boolean),
  persistentBrowserProfileEnabled: Schema.optionalKey(Schema.Boolean),
});
export type ClientSettingsPatch = typeof ClientSettingsPatch.Type;
