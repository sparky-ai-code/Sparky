import * as Cause from "effect/Cause";
import * as Crypto from "effect/Crypto";
import * as Clock from "effect/Clock";
import * as Data from "effect/Data";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/unstable/sql/SqlClient";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import {
  DEFAULT_AUTOMATIC_GIT_FETCH_INTERVAL,
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthReviewWriteScope,
  AuthRelayWriteScope,
  AuthTerminalOperateScope,
  AuthAccessReadScope,
  AuthAccessStreamError,
  type AuthAccessStreamEvent,
  type AuthEnvironmentScope,
  AuthSessionId,
  CommandId,
  type DiscoveredLocalServerList,
  EventId,
  type OrchestrationCommand,
  type GitActionProgressEvent,
  type GitManagerServiceError,
  OrchestrationDispatchCommandError,
  type OrchestrationEvent,
  type OrchestrationShellStreamEvent,
  type OrchestrationShellStreamItem,
  type OrchestrationThreadStreamItem,
  OrchestrationGetFullThreadDiffError,
  OrchestrationGetSnapshotError,
  OrchestrationGetTurnDiffError,
  ORCHESTRATION_WS_METHODS,
  type ProjectId,
  type ProjectEntriesFailure,
  type ProjectFileFailure,
  type ProjectFileOperation,
  ProjectListEntriesError,
  ProjectReadFileError,
  ProjectSearchEntriesError,
  ProjectWriteFileError,
  RelayClientInstallFailedError,
  type RelayClientInstallProgressEvent,
  OrchestrationReplayEventsError,
  type FilesystemBrowseFailure,
  FilesystemBrowseError,
  AssetWorkspaceContextNotFoundError,
  AssetWorkspaceContextResolutionError,
  EnvironmentAuthorizationError,
  ThreadHeartbeatError,
  ThreadId,
  type TerminalAttachStreamEvent,
  type TerminalError,
  type TerminalEvent,
  type CommanderGroupEvent,
  type CommanderRecommandEvent,
  type TerminalMetadataStreamEvent,
  THREAD_MESSAGE_SEARCH_DEFAULT_LIMIT,
  ThreadSearchMessagesError,
  WS_METHODS,
  WsRpcGroup,
} from "@sparky/contracts";
import { clamp } from "effect/Number";
import {
  HttpClient,
  HttpRouter,
  HttpServerRequest,
  HttpServerRespondable,
} from "effect/unstable/http";
import { RpcSerialization, RpcServer } from "effect/unstable/rpc";

import * as CheckpointDiffQuery from "./checkpointing/CheckpointDiffQuery.ts";
import * as ServerConfig from "./config.ts";
import * as Keybindings from "./keybindings.ts";
import * as ExternalLauncher from "./process/externalLauncher.ts";
import { enqueueAgentInboxMessage } from "./persistence/AgentInbox.ts";
import { normalizeDispatchCommand } from "./orchestration/Normalizer.ts";
import { abandonQueuedCheckpointRevert } from "./orchestration/checkpointRevertLedger.ts";
import { threadDetailReplayLimit } from "./orchestration/threadResumeStrategy.ts";
import * as OrchestrationEngine from "./orchestration/Services/OrchestrationEngine.ts";
import * as ProjectionSnapshotQuery from "./orchestration/Services/ProjectionSnapshotQuery.ts";
import { heartbeatNowIso } from "./heartbeat/threadHeartbeatSchedule.ts";
import { clearThreadHeartbeat, getThreadHeartbeat } from "./heartbeat/threadHeartbeatStore.ts";
import * as ProjectionThreadMessages from "./persistence/Services/ProjectionThreadMessages.ts";
import {
  observeRpcEffect as instrumentRpcEffect,
  observeRpcStream as instrumentRpcStream,
  observeRpcStreamEffect as instrumentRpcStreamEffect,
} from "./observability/RpcInstrumentation.ts";
import * as ProviderRegistry from "./provider/Services/ProviderRegistry.ts";
import * as ProviderMaintenanceRunner from "./provider/providerMaintenanceRunner.ts";
import * as MemoryStore from "./memoryStore.ts";
import * as WhiteboardStore from "./whiteboardStore.ts";
import * as DocsStore from "./docsStore.ts";
import * as SpreadsheetStore from "./spreadsheet/spreadsheetStore.ts";
import { toSpreadsheetSnapshot } from "./spreadsheet/formula.ts";
import * as CommanderService from "./commander/commanderService.ts";
import * as CommanderRecommand from "./commander/commanderRecommand.ts";
import { publishCommanderGroupEvent, subscribeCommanderGroupEvents } from "./commander/commanderGroupEventStream.ts";
import { reactToCommanderGroupMessage } from "./commander/commanderGroupReactions.ts";
import { sendCommanderGroupMessage } from "./commander/commanderGroupRouter.ts";
import { pageCommanderGroupEvents } from "./commander/commanderGroupTranscript.ts";
import * as ServerLifecycleEvents from "./serverLifecycleEvents.ts";
import * as ServerRuntimeStartup from "./serverRuntimeStartup.ts";
import * as ServerSettings from "./serverSettings.ts";
import * as TerminalManager from "./terminal/Manager.ts";
import * as PreviewAutomationBroker from "./mcp/PreviewAutomationBroker.ts";
import { listExternalMcpTools } from "./mcp/ExternalMcp.ts";

class McpServerUnavailableError extends Data.TaggedError("McpServerUnavailableError")<{
  readonly message: string;
}> {}
import * as PreviewManager from "./preview/Manager.ts";
import { issueAssetUrl } from "./assets/AssetAccess.ts";
import * as PortScanner from "./preview/PortScanner.ts";
import * as WorkspaceEntries from "./workspace/WorkspaceEntries.ts";
import { listWorkspaceClaudeSkills } from "./workspace/ClaudeSkills.ts";
import * as WorkspaceFileSystem from "./workspace/WorkspaceFileSystem.ts";
import * as WorkspacePaths from "./workspace/WorkspacePaths.ts";
import * as VcsStatusBroadcaster from "./vcs/VcsStatusBroadcaster.ts";
import * as VcsProvisioningService from "./vcs/VcsProvisioningService.ts";
import * as GitWorkflowService from "./git/GitWorkflowService.ts";
import * as ReviewService from "./review/ReviewService.ts";
import * as ProjectSetupScriptRunner from "./project/ProjectSetupScriptRunner.ts";
import * as RepositoryIdentityResolver from "./project/RepositoryIdentityResolver.ts";
import * as ServerEnvironment from "./environment/ServerEnvironment.ts";
import * as EnvironmentAuth from "./auth/EnvironmentAuth.ts";
import * as ProcessDiagnostics from "./diagnostics/ProcessDiagnostics.ts";
import * as ProcessResourceMonitor from "./diagnostics/ProcessResourceMonitor.ts";
import * as TraceDiagnostics from "./diagnostics/TraceDiagnostics.ts";
import * as SourceControlDiscovery from "./sourceControl/SourceControlDiscovery.ts";
import * as SourceControlRepositoryService from "./sourceControl/SourceControlRepositoryService.ts";
import * as AzureDevOpsCli from "./sourceControl/AzureDevOpsCli.ts";
import * as BitbucketApi from "./sourceControl/BitbucketApi.ts";
import * as GitHubCli from "./sourceControl/GitHubCli.ts";
import * as GitLabCli from "./sourceControl/GitLabCli.ts";
import * as SourceControlProviderRegistry from "./sourceControl/SourceControlProviderRegistry.ts";
import * as GitVcsDriver from "./vcs/GitVcsDriver.ts";
import * as VcsDriverRegistry from "./vcs/VcsDriverRegistry.ts";
import * as VcsProjectConfig from "./vcs/VcsProjectConfig.ts";
import * as VcsProcess from "./vcs/VcsProcess.ts";
import * as PairingGrantStore from "./auth/PairingGrantStore.ts";
import * as SessionStore from "./auth/SessionStore.ts";
import { failEnvironmentAuthInvalid, failEnvironmentInternal } from "./auth/http.ts";
import * as RelayClient from "@sparky/shared/relayClient";

const isOrchestrationDispatchCommandError = Schema.is(OrchestrationDispatchCommandError);

const nowIso = Effect.map(DateTime.now, DateTime.formatIso);

function unexpectedCompatibilityError(error: never): never {
  throw new Error(`Unhandled compatibility error: ${String(error)}`);
}

/** Preserve the setup runner's broader pre-refactor message normalization. */
function legacySetupFailureDescription(cause: unknown): string {
  if (
    typeof cause === "object" &&
    cause !== null &&
    "message" in cause &&
    typeof cause.message === "string"
  ) {
    return cause.message;
  }
  return String(cause);
}

function projectEntriesFailureContext(error: WorkspaceEntries.WorkspaceEntriesError): {
  readonly failure: ProjectEntriesFailure;
  readonly normalizedCwd?: string;
  readonly timeout?: string;
  readonly detail?: string;
} {
  switch (error._tag) {
    case "WorkspaceRootNotExistsError":
      return {
        failure: "workspace_root_not_found",
        normalizedCwd: error.normalizedWorkspaceRoot,
      };
    case "WorkspaceRootCreateFailedError":
      return {
        failure: "workspace_root_create_failed",
        normalizedCwd: error.normalizedWorkspaceRoot,
      };
    case "WorkspaceRootStatFailedError":
      return {
        failure: "workspace_root_stat_failed",
        normalizedCwd: error.normalizedWorkspaceRoot,
        detail: error.phase,
      };
    case "WorkspaceRootNotDirectoryError":
      return {
        failure: "workspace_root_not_directory",
        normalizedCwd: error.normalizedWorkspaceRoot,
      };
    case "WorkspaceSearchIndexCreateFailed":
      return {
        failure: "search_index_create_failed",
        normalizedCwd: error.cwd,
        detail: error.reason,
      };
    case "WorkspaceSearchIndexScanTimedOut":
      return {
        failure: "search_index_scan_timed_out",
        normalizedCwd: error.cwd,
        timeout: error.timeout,
      };
    case "WorkspaceSearchIndexSearchFailed":
      return {
        failure: "search_index_search_failed",
        normalizedCwd: error.cwd,
        detail: error.reason,
      };
    default:
      return unexpectedCompatibilityError(error);
  }
}

function filesystemBrowseFailureContext(error: WorkspaceEntries.WorkspaceEntriesBrowseError): {
  readonly failure: FilesystemBrowseFailure;
  readonly parentPath?: string;
  readonly platform?: string;
} {
  switch (error._tag) {
    case "WorkspaceEntriesWindowsPathUnsupportedError":
      return { failure: "windows_path_unsupported", platform: error.platform };
    case "WorkspaceEntriesCurrentProjectRequiredError":
      return { failure: "current_project_required" };
    case "WorkspaceEntriesReadDirectoryError":
      return { failure: "read_directory_failed", parentPath: error.parentPath };
    default:
      return unexpectedCompatibilityError(error);
  }
}

function projectFileFailureContext(
  error:
    | WorkspaceFileSystem.WorkspaceFileSystemError
    | WorkspacePaths.WorkspacePathOutsideRootError,
): {
  readonly failure: ProjectFileFailure;
  readonly resolvedPath?: string;
  readonly resolvedWorkspaceRoot?: string;
  readonly operation?: ProjectFileOperation;
  readonly operationPath?: string;
} {
  switch (error._tag) {
    case "WorkspacePathOutsideRootError":
      return { failure: "workspace_path_outside_root" };
    case "WorkspaceFileSystemOperationError":
      return {
        failure: "operation_failed",
        resolvedPath: error.resolvedPath,
        operation: error.operation,
        operationPath: error.operationPath,
      };
    case "WorkspaceFilePathEscapeError":
      return {
        failure: "resolved_path_outside_root",
        resolvedPath: error.resolvedPath,
        resolvedWorkspaceRoot: error.resolvedWorkspaceRoot,
      };
    case "WorkspacePathNotFileError":
      return { failure: "path_not_file", resolvedPath: error.resolvedPath };
    case "WorkspaceBinaryFileError":
      return { failure: "binary_file", resolvedPath: error.resolvedPath };
    default:
      return unexpectedCompatibilityError(error);
  }
}

function projectSetupScriptCompatibilityDetail(
  error: ProjectSetupScriptRunner.ProjectSetupScriptRunnerError,
): string {
  switch (error._tag) {
    case "ProjectSetupScriptOperationError":
      return legacySetupFailureDescription(error.cause);
    case "ProjectSetupScriptProjectNotFoundError":
      return "Project was not found for setup script execution.";
    default:
      return unexpectedCompatibilityError(error);
  }
}

function isThreadDetailEvent(event: OrchestrationEvent): event is Extract<
  OrchestrationEvent,
  {
    type:
      | "thread.message-sent"
      | "thread.proposed-plan-upserted"
      | "thread.activity-appended"
      | "thread.turn-diff-completed"
      | "thread.reverted"
      | "thread.session-set";
  }
> {
  return (
    event.type === "thread.message-sent" ||
    event.type === "thread.proposed-plan-upserted" ||
    event.type === "thread.activity-appended" ||
    event.type === "thread.turn-diff-completed" ||
    event.type === "thread.reverted" ||
    event.type === "thread.session-set"
  );
}

type ThreadMessageSentEvent = Extract<OrchestrationEvent, { type: "thread.message-sent" }>;
type StreamingAssistantMessageEvent = ThreadMessageSentEvent & {
  readonly payload: ThreadMessageSentEvent["payload"] & {
    readonly role: "assistant";
    readonly streaming: true;
  };
};

function isStreamingAssistantMessageEvent(
  event: OrchestrationEvent | undefined,
): event is StreamingAssistantMessageEvent {
  return (
    event?.type === "thread.message-sent" &&
    event.payload.role === "assistant" &&
    event.payload.streaming === true
  );
}

/**
 * Collapse only adjacent assistant text deltas for the same projected
 * message. Lifecycle/tool events remain boundaries, and the latest sequence
 * is retained so the client's cursor still advances over every persisted
 * event represented by the merged item.
 */
export function coalesceThreadDetailEvents(
  events: ReadonlyArray<OrchestrationEvent>,
): ReadonlyArray<OrchestrationEvent> {
  const output: OrchestrationEvent[] = [];
  for (const event of events) {
    const previous = output.at(-1);
    if (
      isStreamingAssistantMessageEvent(previous) &&
      isStreamingAssistantMessageEvent(event) &&
      previous.payload.messageId === event.payload.messageId &&
      previous.payload.turnId === event.payload.turnId
    ) {
      output[output.length - 1] = {
        ...event,
        payload: {
          ...event.payload,
          text: previous.payload.text + event.payload.text,
          ...(event.payload.attachments === undefined && previous.payload.attachments !== undefined
            ? { attachments: previous.payload.attachments }
            : {}),
        },
      };
      continue;
    }
    output.push(event);
  }
  return output;
}

const THREAD_MESSAGE_COALESCE_WINDOW = Duration.millis(16);
const THREAD_MESSAGE_COALESCE_MAX_CHUNK = 128;
const coalesceThreadDetailStream = <E, R>(
  stream: Stream.Stream<OrchestrationEvent, E, R>,
): Stream.Stream<OrchestrationEvent, E, R> =>
  stream.pipe(
    Stream.groupedWithin(THREAD_MESSAGE_COALESCE_MAX_CHUNK, THREAD_MESSAGE_COALESCE_WINDOW),
    Stream.map(coalesceThreadDetailEvents),
    Stream.flatMap((events) => Stream.fromIterable(events)),
  );

const PROVIDER_STATUS_DEBOUNCE_MS = 200;

// When a resuming client's cursor is more than this many events behind the
// current head, skip the per-event catch-up replay and send a fresh shell
// snapshot instead. Replaying each intervening event costs a shell refetch;
// past this gap a single O(active-threads) snapshot is cheaper and bounded.
// Matches the event store's default page size (DEFAULT_READ_FROM_SEQUENCE_LIMIT).
const SHELL_RESUME_MAX_GAP = 1_000;

// How long a checkpoint revert request waits for the checkpoint reactor to
// report that the filesystem and conversation were actually rolled back.
const CHECKPOINT_REVERT_OUTCOME_TIMEOUT = Duration.seconds(60);

type CheckpointRevertOutcome =
  | { readonly _tag: "reverted" }
  | { readonly _tag: "failed"; readonly detail: string };

/**
 * Maps a domain event onto the outcome of a checkpoint revert for one thread
 * and turn. The reactor reports success with `thread.reverted` and failure
 * with a `checkpoint.revert.failed` activity.
 */
function matchCheckpointRevertOutcome(
  event: OrchestrationEvent,
  input: { readonly threadId: string; readonly turnCount: number },
): CheckpointRevertOutcome | undefined {
  if (event.type === "thread.reverted") {
    return event.payload.threadId === input.threadId && event.payload.turnCount === input.turnCount
      ? { _tag: "reverted" }
      : undefined;
  }
  if (
    event.type === "thread.activity-appended" &&
    event.payload.threadId === input.threadId &&
    event.payload.activity.kind === "checkpoint.revert.failed"
  ) {
    const payload = event.payload.activity.payload;
    if (
      typeof payload === "object" &&
      payload !== null &&
      "turnCount" in payload &&
      payload.turnCount === input.turnCount
    ) {
      const detail = "detail" in payload && typeof payload.detail === "string" ? payload.detail : "";
      return { _tag: "failed", detail };
    }
  }
  return undefined;
}

const RPC_REQUIRED_SCOPE = new Map<string, AuthEnvironmentScope>([
  [ORCHESTRATION_WS_METHODS.dispatchCommand, AuthOrchestrationOperateScope],
  [ORCHESTRATION_WS_METHODS.enqueueAgentMessage, AuthOrchestrationOperateScope],
  [ORCHESTRATION_WS_METHODS.getTurnDiff, AuthOrchestrationReadScope],
  [ORCHESTRATION_WS_METHODS.getFullThreadDiff, AuthOrchestrationReadScope],
  [ORCHESTRATION_WS_METHODS.replayEvents, AuthOrchestrationReadScope],
  [ORCHESTRATION_WS_METHODS.subscribeShell, AuthOrchestrationReadScope],
  [ORCHESTRATION_WS_METHODS.getArchivedShellSnapshot, AuthOrchestrationReadScope],
  [ORCHESTRATION_WS_METHODS.subscribeThread, AuthOrchestrationReadScope],
  [WS_METHODS.serverProbe, AuthOrchestrationReadScope],
  [WS_METHODS.serverGetConfig, AuthOrchestrationReadScope],
  [WS_METHODS.serverRefreshProviders, AuthOrchestrationOperateScope],
  [WS_METHODS.serverUpdateProvider, AuthOrchestrationOperateScope],
  [WS_METHODS.serverUpsertKeybinding, AuthOrchestrationOperateScope],
  [WS_METHODS.serverRemoveKeybinding, AuthOrchestrationOperateScope],
  [WS_METHODS.serverGetSettings, AuthOrchestrationReadScope],
  [WS_METHODS.serverUpdateSettings, AuthOrchestrationOperateScope],
  [WS_METHODS.serverDiscoverSourceControl, AuthOrchestrationReadScope],
  [WS_METHODS.serverGetTraceDiagnostics, AuthOrchestrationReadScope],
  [WS_METHODS.serverGetProcessDiagnostics, AuthOrchestrationReadScope],
  [WS_METHODS.serverGetProcessResourceHistory, AuthOrchestrationReadScope],
  [WS_METHODS.serverSignalProcess, AuthOrchestrationOperateScope],
  [WS_METHODS.threadsSearchMessages, AuthOrchestrationReadScope],
  [WS_METHODS.memoryList, AuthOrchestrationReadScope],
  [WS_METHODS.memoryAdd, AuthOrchestrationOperateScope],
  [WS_METHODS.memoryUpdate, AuthOrchestrationOperateScope],
  [WS_METHODS.memoryDelete, AuthOrchestrationOperateScope],
  [WS_METHODS.spreadsheetList, AuthOrchestrationReadScope],
  [WS_METHODS.spreadsheetCreate, AuthOrchestrationOperateScope],
  [WS_METHODS.spreadsheetRead, AuthOrchestrationReadScope],
  [WS_METHODS.spreadsheetUpdate, AuthOrchestrationOperateScope],
  [WS_METHODS.whiteboardList, AuthOrchestrationReadScope],
  [WS_METHODS.whiteboardCreate, AuthOrchestrationOperateScope],
  [WS_METHODS.whiteboardRead, AuthOrchestrationReadScope],
  [WS_METHODS.whiteboardUpdate, AuthOrchestrationOperateScope],
  [WS_METHODS.whiteboardDelete, AuthOrchestrationOperateScope],
  [WS_METHODS.docsList, AuthOrchestrationReadScope],
  [WS_METHODS.docsCreate, AuthOrchestrationOperateScope],
  [WS_METHODS.docsRead, AuthOrchestrationReadScope],
  [WS_METHODS.docsUpdate, AuthOrchestrationOperateScope],
  [WS_METHODS.commanderList, AuthOrchestrationReadScope],
  [WS_METHODS.commanderPromote, AuthOrchestrationOperateScope],
  [WS_METHODS.commanderSetIcon, AuthOrchestrationOperateScope],
  [WS_METHODS.commanderUncommand, AuthOrchestrationOperateScope],
  [WS_METHODS.commanderDelete, AuthOrchestrationOperateScope],
  [WS_METHODS.commanderMemoryRead, AuthOrchestrationReadScope],
  [WS_METHODS.commanderMemoryWrite, AuthOrchestrationOperateScope],
  [WS_METHODS.commanderActivityList, AuthOrchestrationReadScope],
  [WS_METHODS.commanderRecommand, AuthOrchestrationOperateScope],
  [WS_METHODS.subscribeCommanderRecommand, AuthOrchestrationReadScope],
  [WS_METHODS.threadHeartbeatList, AuthOrchestrationReadScope],
  [WS_METHODS.threadHeartbeatClear, AuthOrchestrationOperateScope],
  [WS_METHODS.commanderGroupList, AuthOrchestrationReadScope],
  [WS_METHODS.commanderGroupCreate, AuthOrchestrationOperateScope],
  [WS_METHODS.commanderGroupRename, AuthOrchestrationOperateScope],
  [WS_METHODS.commanderGroupAddMembers, AuthOrchestrationOperateScope],
  [WS_METHODS.commanderGroupRemoveMembers, AuthOrchestrationOperateScope],
  [WS_METHODS.commanderGroupDelete, AuthOrchestrationOperateScope],
  [WS_METHODS.commanderGroupSendMessage, AuthOrchestrationOperateScope],
  [WS_METHODS.commanderGroupReact, AuthOrchestrationOperateScope],
  [WS_METHODS.commanderGroupListMessages, AuthOrchestrationReadScope],
  [WS_METHODS.subscribeCommanderGroupEvents, AuthOrchestrationReadScope],
  [WS_METHODS.cloudGetRelayClientStatus, AuthRelayWriteScope],
  [WS_METHODS.cloudInstallRelayClient, AuthRelayWriteScope],
  [WS_METHODS.sourceControlLookupRepository, AuthOrchestrationReadScope],
  [WS_METHODS.sourceControlCloneRepository, AuthOrchestrationOperateScope],
  [WS_METHODS.sourceControlPublishRepository, AuthOrchestrationOperateScope],
  [WS_METHODS.projectsListEntries, AuthOrchestrationReadScope],
  [WS_METHODS.projectsReadFile, AuthOrchestrationReadScope],
  [WS_METHODS.projectsSearchEntries, AuthOrchestrationReadScope],
  [WS_METHODS.projectsListSkills, AuthOrchestrationReadScope],
  [WS_METHODS.projectsWriteFile, AuthOrchestrationOperateScope],
  [WS_METHODS.shellOpenInEditor, AuthOrchestrationOperateScope],
  [WS_METHODS.filesystemBrowse, AuthOrchestrationReadScope],
  [WS_METHODS.assetsCreateUrl, AuthOrchestrationReadScope],
  [WS_METHODS.subscribeVcsStatus, AuthOrchestrationReadScope],
  [WS_METHODS.vcsRefreshStatus, AuthOrchestrationReadScope],
  [WS_METHODS.vcsPull, AuthOrchestrationOperateScope],
  [WS_METHODS.gitRunStackedAction, AuthOrchestrationOperateScope],
  [WS_METHODS.gitResolvePullRequest, AuthOrchestrationOperateScope],
  [WS_METHODS.gitReviewPullRequest, AuthOrchestrationOperateScope],
  [WS_METHODS.gitPreparePullRequestThread, AuthOrchestrationOperateScope],
  [WS_METHODS.vcsListRefs, AuthOrchestrationReadScope],
  [WS_METHODS.vcsCreateWorktree, AuthOrchestrationOperateScope],
  [WS_METHODS.vcsRemoveWorktree, AuthOrchestrationOperateScope],
  [WS_METHODS.vcsCreateRef, AuthOrchestrationOperateScope],
  [WS_METHODS.vcsSwitchRef, AuthOrchestrationOperateScope],
  [WS_METHODS.vcsInit, AuthOrchestrationOperateScope],
  [WS_METHODS.reviewGetDiffPreview, AuthReviewWriteScope],
  [WS_METHODS.terminalOpen, AuthTerminalOperateScope],
  [WS_METHODS.terminalAttach, AuthTerminalOperateScope],
  [WS_METHODS.terminalWrite, AuthTerminalOperateScope],
  [WS_METHODS.terminalResize, AuthTerminalOperateScope],
  [WS_METHODS.terminalClear, AuthTerminalOperateScope],
  [WS_METHODS.terminalRestart, AuthTerminalOperateScope],
  [WS_METHODS.terminalClose, AuthTerminalOperateScope],
  [WS_METHODS.subscribeTerminalEvents, AuthTerminalOperateScope],
  [WS_METHODS.subscribeTerminalMetadata, AuthTerminalOperateScope],
  [WS_METHODS.previewOpen, AuthOrchestrationOperateScope],
  [WS_METHODS.previewNavigate, AuthOrchestrationOperateScope],
  [WS_METHODS.previewResize, AuthOrchestrationOperateScope],
  [WS_METHODS.previewRefresh, AuthOrchestrationOperateScope],
  [WS_METHODS.previewClose, AuthOrchestrationOperateScope],
  [WS_METHODS.previewList, AuthOrchestrationReadScope],
  [WS_METHODS.previewReportStatus, AuthOrchestrationOperateScope],
  [WS_METHODS.previewAutomationConnect, AuthOrchestrationOperateScope],
  [WS_METHODS.previewAutomationRespond, AuthOrchestrationOperateScope],
  [WS_METHODS.previewAutomationFocusHost, AuthOrchestrationOperateScope],
  [WS_METHODS.subscribePreviewEvents, AuthOrchestrationReadScope],
  [WS_METHODS.subscribeDiscoveredLocalServers, AuthOrchestrationReadScope],
  [WS_METHODS.subscribeServerConfig, AuthOrchestrationReadScope],
  [WS_METHODS.subscribeServerLifecycle, AuthOrchestrationReadScope],
  [WS_METHODS.subscribeAuthAccess, AuthAccessReadScope],
]);

/**
 * RPCs that Sparky Flash does not serve. In Flash they fail fast with an
 * authorization error instead of reaching the services behind them.
 */
export const FLASH_DROPPED_WS_METHODS: ReadonlySet<string> = new Set<string>([
  // MCP server checks
  WS_METHODS.serverCheckMcpServers,
  // Process and trace diagnostics
  WS_METHODS.serverGetTraceDiagnostics,
  WS_METHODS.serverGetProcessDiagnostics,
  WS_METHODS.serverGetProcessResourceHistory,
  WS_METHODS.serverSignalProcess,
  // Cloud relay
  WS_METHODS.cloudGetRelayClientStatus,
  WS_METHODS.cloudInstallRelayClient,
  // Source-control clone and publish
  WS_METHODS.sourceControlCloneRepository,
  WS_METHODS.sourceControlPublishRepository,
  // Pull-request review and stacked git actions
  WS_METHODS.gitRunStackedAction,
  WS_METHODS.gitResolvePullRequest,
  WS_METHODS.gitReviewPullRequest,
  WS_METHODS.gitPreparePullRequestThread,
  WS_METHODS.reviewGetDiffPreview,
  // Preview automation (the side-panel preview itself stays)
  WS_METHODS.previewAutomationConnect,
  WS_METHODS.previewAutomationRespond,
  WS_METHODS.previewAutomationFocusHost,
]);

function toAuthAccessStreamEvent(
  change: PairingGrantStore.BootstrapCredentialChange | SessionStore.SessionCredentialChange,
  revision: number,
  currentSessionId: AuthSessionId,
): AuthAccessStreamEvent {
  switch (change.type) {
    case "pairingLinkUpserted":
      return {
        version: 1,
        revision,
        type: "pairingLinkUpserted",
        payload: change.pairingLink,
      };
    case "pairingLinkRemoved":
      return {
        version: 1,
        revision,
        type: "pairingLinkRemoved",
        payload: { id: change.id },
      };
    case "clientUpserted":
      return {
        version: 1,
        revision,
        type: "clientUpserted",
        payload: {
          ...change.clientSession,
          current: change.clientSession.sessionId === currentSessionId,
        },
      };
    case "clientRemoved":
      return {
        version: 1,
        revision,
        type: "clientRemoved",
        payload: { sessionId: change.sessionId },
      };
  }
}

const makeWsRpcLayer = (
  currentSession: EnvironmentAuth.AuthenticatedSession,
  previewAutomationBroker: PreviewAutomationBroker.PreviewAutomationBroker["Service"],
) =>
  WsRpcGroup.toLayer(
    Effect.gen(function* () {
      const currentSessionId = currentSession.sessionId;
      const crypto = yield* Crypto.Crypto;
      const projectionSnapshotQuery = yield* ProjectionSnapshotQuery.ProjectionSnapshotQuery;
      const heartbeatSql = yield* SqlClient.SqlClient;
      const orchestrationEngine = yield* OrchestrationEngine.OrchestrationEngineService;
      const checkpointDiffQuery = yield* CheckpointDiffQuery.CheckpointDiffQuery;
      const keybindings = yield* Keybindings.Keybindings;
      const externalLauncher = yield* ExternalLauncher.ExternalLauncher;
      const gitWorkflow = yield* GitWorkflowService.GitWorkflowService;
      const review = yield* ReviewService.ReviewService;
      const vcsProvisioning = yield* VcsProvisioningService.VcsProvisioningService;
      const vcsStatusBroadcaster = yield* VcsStatusBroadcaster.VcsStatusBroadcaster;
      const terminalManager = yield* TerminalManager.TerminalManager;
      const previewManager = yield* PreviewManager.PreviewManager;
      const portDiscovery = yield* PortScanner.PortDiscovery;
      const providerRegistry = yield* ProviderRegistry.ProviderRegistry;
      const providerMaintenanceRunner = yield* ProviderMaintenanceRunner.ProviderMaintenanceRunner;
      const config = yield* ServerConfig.ServerConfig;
      const lifecycleEvents = yield* ServerLifecycleEvents.ServerLifecycleEvents;
      const serverSettings = yield* ServerSettings.ServerSettingsService;
      const httpClient = yield* HttpClient.HttpClient;
      const startup = yield* ServerRuntimeStartup.ServerRuntimeStartup;
      const workspaceEntries = yield* WorkspaceEntries.WorkspaceEntries;
      const workspacePaths = yield* WorkspacePaths.WorkspacePaths;
      const workspaceFileSystem = yield* WorkspaceFileSystem.WorkspaceFileSystem;
      const projectSetupScriptRunner = yield* ProjectSetupScriptRunner.ProjectSetupScriptRunner;
      const repositoryIdentityResolver =
        yield* RepositoryIdentityResolver.RepositoryIdentityResolver;
      const serverEnvironment = yield* ServerEnvironment.ServerEnvironment;
      const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
      const memoryStore = yield* MemoryStore.MemoryStoreService;
      const projectionThreadMessages =
        yield* ProjectionThreadMessages.ProjectionThreadMessageRepository;
      const whiteboardStore = yield* WhiteboardStore.WhiteboardStoreService;
      const docsStore = yield* DocsStore.DocsStoreService;
      const spreadsheetStore = yield* SpreadsheetStore.SpreadsheetStoreService;
      const commanders = yield* CommanderService.CommanderStoreService;
      const commanderGroups = yield* CommanderService.CommanderGroupStoreService;
      const commanderGroupTranscript = yield* CommanderService.CommanderGroupTranscriptService;
      const sourceControlDiscovery = yield* SourceControlDiscovery.SourceControlDiscovery;
      const automaticGitFetchInterval = serverSettings.getSettings.pipe(
        Effect.map((settings) => settings.automaticGitFetchInterval),
        Effect.catch((cause) =>
          Effect.logWarning("Failed to read automatic Git fetch interval setting", {
            detail: cause.message,
          }).pipe(Effect.as(DEFAULT_AUTOMATIC_GIT_FETCH_INTERVAL)),
        ),
      );
      const sourceControlRepositories =
        yield* SourceControlRepositoryService.SourceControlRepositoryService;
      const bootstrapCredentials = yield* PairingGrantStore.PairingGrantStore;
      const sessions = yield* SessionStore.SessionStore;
      const processDiagnostics = yield* ProcessDiagnostics.ProcessDiagnostics;
      const processResourceMonitor = yield* ProcessResourceMonitor.ProcessResourceMonitor;
      const relayClient = yield* RelayClient.RelayClient;
      const authorizationError = (requiredScope: AuthEnvironmentScope) =>
        new EnvironmentAuthorizationError({
          message: `The authenticated token is missing required scope: ${requiredScope}.`,
          requiredScope,
        });
      const authorizeEffect = <A, E, R>(
        requiredScope: AuthEnvironmentScope,
        effect: Effect.Effect<A, E, R>,
      ): Effect.Effect<A, E | EnvironmentAuthorizationError, R> =>
        currentSession.scopes.includes(requiredScope)
          ? effect
          : Effect.fail(authorizationError(requiredScope));
      const authorizeStream = <A, E, R>(
        requiredScope: AuthEnvironmentScope,
        stream: Stream.Stream<A, E, R>,
      ): Stream.Stream<A, E | EnvironmentAuthorizationError, R> =>
        currentSession.scopes.includes(requiredScope)
          ? stream
          : Stream.fail(authorizationError(requiredScope));
      const isFlashDroppedMethod = (method: string) =>
        config.flash && FLASH_DROPPED_WS_METHODS.has(method);
      const flashUnavailableError = (method: string) =>
        new EnvironmentAuthorizationError({
          message: `${method} is not available in Sparky Flash.`,
          requiredScope: requiredScopeForMethod(method),
        });
      const flashGateEffect = <A, E, R>(
        method: string,
        effect: Effect.Effect<A, E, R>,
      ): Effect.Effect<A, E | EnvironmentAuthorizationError, R> =>
        isFlashDroppedMethod(method) ? Effect.fail(flashUnavailableError(method)) : effect;
      const flashGateStream = <A, E, R>(
        method: string,
        stream: Stream.Stream<A, E, R>,
      ): Stream.Stream<A, E | EnvironmentAuthorizationError, R> =>
        isFlashDroppedMethod(method) ? Stream.fail(flashUnavailableError(method)) : stream;
      const requiredScopeForMethod = (method: string): AuthEnvironmentScope => {
        const requiredScope = RPC_REQUIRED_SCOPE.get(method);
        if (requiredScope === undefined) {
          throw new Error(`RPC method ${method} has no declared authorization scope.`);
        }
        return requiredScope;
      };
      const observeRpcEffect = <A, E, R>(
        method: string,
        effect: Effect.Effect<A, E, R>,
        traceAttributes?: Readonly<Record<string, unknown>>,
      ) =>
        instrumentRpcEffect(
          method,
          authorizeEffect(requiredScopeForMethod(method), flashGateEffect(method, effect)),
          traceAttributes,
        );
      const observeRpcStream = <A, E, R>(
        method: string,
        stream: Stream.Stream<A, E, R>,
        traceAttributes?: Readonly<Record<string, unknown>>,
      ) =>
        instrumentRpcStream(
          method,
          authorizeStream(requiredScopeForMethod(method), flashGateStream(method, stream)),
          traceAttributes,
        );
      const observeRpcStreamEffect = <A, StreamError, StreamContext, EffectError, EffectContext>(
        method: string,
        effect: Effect.Effect<
          Stream.Stream<A, StreamError, StreamContext>,
          EffectError,
          EffectContext
        >,
        traceAttributes?: Readonly<Record<string, unknown>>,
      ) =>
        instrumentRpcStreamEffect(
          method,
          authorizeEffect(requiredScopeForMethod(method), flashGateEffect(method, effect)),
          traceAttributes,
        );
      const toDispatchCommandError = (cause: unknown, fallbackMessage: string) =>
        isOrchestrationDispatchCommandError(cause)
          ? cause
          : new OrchestrationDispatchCommandError({
              message: cause instanceof Error ? cause.message : fallbackMessage,
              cause,
            });
      const randomUUID = crypto.randomUUIDv4.pipe(
        Effect.mapError((cause) =>
          toDispatchCommandError(cause, "Failed to generate orchestration command identifier."),
        ),
      );
      const serverEventId = randomUUID.pipe(Effect.map(EventId.make));
      const serverCommandId = (tag: string) =>
        randomUUID.pipe(Effect.map((uuid) => CommandId.make(`server:${tag}:${uuid}`)));
      const dispatchAsCurrentSession = (command: OrchestrationCommand) =>
        orchestrationEngine.dispatch(command, { authSessionId: currentSessionId });

      const loadAuthAccessSnapshot = () =>
        Effect.all({
          pairingLinks: serverAuth.listPairingLinks(),
          clientSessions: serverAuth.listClientSessions(currentSessionId),
        }).pipe(
          Effect.mapError(
            (error) =>
              new AuthAccessStreamError({
                message: error.message,
              }),
          ),
        );

      const appendThreadActivity = (input: {
        readonly threadId: ThreadId;
        readonly kind:
          | "setup-script.requested"
          | "setup-script.started"
          | "setup-script.failed"
          | "tool.started"
          | "tool.updated"
          | "tool.completed"
          | "worktree.preparing"
          | "worktree.ready";
        readonly summary: string;
        readonly createdAt: string;
        readonly payload: Record<string, unknown>;
        readonly tone: "info" | "tool" | "error";
      }) =>
        Effect.all({
          commandId: serverCommandId("setup-script-activity"),
          activityId: serverEventId,
        }).pipe(
          Effect.flatMap(({ commandId, activityId }) =>
            dispatchAsCurrentSession({
              type: "thread.activity.append",
              commandId,
              threadId: input.threadId,
              activity: {
                id: activityId,
                tone: input.tone,
                kind: input.kind,
                summary: input.summary,
                payload: input.payload,
                turnId: null,
                createdAt: input.createdAt,
              },
              createdAt: input.createdAt,
            }),
          ),
        );

      const toBootstrapDispatchCommandCauseError = (cause: Cause.Cause<unknown>) => {
        const error = Cause.squash(cause);
        return isOrchestrationDispatchCommandError(error)
          ? error
          : new OrchestrationDispatchCommandError({
              message:
                error instanceof Error ? error.message : "Failed to bootstrap thread turn start.",
              cause,
            });
      };

      const enrichProjectEvent = (
        event: OrchestrationEvent,
      ): Effect.Effect<OrchestrationEvent, never, never> => {
        switch (event.type) {
          case "project.created":
            return repositoryIdentityResolver.resolve(event.payload.workspaceRoot).pipe(
              Effect.map((repositoryIdentity) => ({
                ...event,
                payload: {
                  ...event.payload,
                  repositoryIdentity,
                },
              })),
            );
          case "project.meta-updated":
            return Effect.gen(function* () {
              const workspaceRoot =
                event.payload.workspaceRoot ??
                Option.match(
                  yield* projectionSnapshotQuery.getProjectShellById(event.payload.projectId),
                  {
                    onNone: () => null,
                    onSome: (project) => project.workspaceRoot,
                  },
                ) ??
                null;
              if (workspaceRoot === null) {
                return event;
              }

              const repositoryIdentity = yield* repositoryIdentityResolver.resolve(workspaceRoot);
              return {
                ...event,
                payload: {
                  ...event.payload,
                  repositoryIdentity,
                },
              } satisfies OrchestrationEvent;
            }).pipe(Effect.orElseSucceed(() => event));
          default:
            return Effect.succeed(event);
        }
      };

      const enrichOrchestrationEvents = (events: ReadonlyArray<OrchestrationEvent>) =>
        Effect.forEach(events, enrichProjectEvent, { concurrency: 4 });

      const toShellStreamEvent = (
        event: OrchestrationEvent,
      ): Effect.Effect<Option.Option<OrchestrationShellStreamEvent>, never, never> => {
        switch (event.type) {
          case "project.created":
          case "project.meta-updated":
            return projectUpsertOrRemove(event.payload.projectId, event.sequence);
          case "project.deleted":
            return Effect.succeed(
              Option.some({
                kind: "project-removed" as const,
                sequence: event.sequence,
                projectId: event.payload.projectId,
              }),
            );
          case "thread.deleted":
          case "thread.archived":
            return Effect.succeed(
              Option.some({
                kind: "thread-removed" as const,
                sequence: event.sequence,
                threadId: event.payload.threadId,
              }),
            );
          case "thread.unarchived":
            return threadUpsertOrRemove(event.payload.threadId, event.sequence);
          default:
            if (event.aggregateKind !== "thread") {
              return Effect.succeed(Option.none());
            }
            return threadUpsertOrRemove(ThreadId.make(event.aggregateId), event.sequence);
        }
      };

      // Coalescing makes each projection read represent every event for that
      // aggregate in the current window. Retry a typed persistence failure once
      // so a brief read failure cannot strand the shell at its previous state.
      // If both attempts fail, log and drop the stream item; treating an error as
      // a missing row would incorrectly remove a still-active aggregate.
      const retryShellProjectionRead = <A, E>(
        aggregateKind: "project" | "thread",
        aggregateId: string,
        read: Effect.Effect<A, E>,
      ): Effect.Effect<Option.Option<A>, never, never> =>
        read.pipe(
          Effect.retry({ times: 1 }),
          Effect.map(Option.some),
          Effect.tapError((error) =>
            Effect.logWarning("orchestration shell projection refetch failed", {
              aggregateKind,
              aggregateId,
              error,
            }),
          ),
          Effect.orElseSucceed(() => Option.none()),
        );

      const projectUpsertOrRemove = (
        projectId: ProjectId,
        sequence: number,
      ): Effect.Effect<Option.Option<OrchestrationShellStreamEvent>, never, never> =>
        retryShellProjectionRead(
          "project",
          projectId,
          projectionSnapshotQuery.getProjectShellById(projectId),
        ).pipe(
          Effect.map(
            Option.flatMap((project) =>
              Option.match(project, {
                onNone: () =>
                  Option.some<OrchestrationShellStreamEvent>({
                    kind: "project-removed" as const,
                    sequence,
                    projectId,
                  }),
                onSome: (nextProject) =>
                  Option.some<OrchestrationShellStreamEvent>({
                    kind: "project-upserted" as const,
                    sequence,
                    project: nextProject,
                  }),
              }),
            ),
          ),
        );

      // Refetch a thread's shell and emit an upsert if it is still active, or a
      // `thread-removed` if the projection has no active row for it. Emitting a
      // removal on a `none` (rather than dropping the event) is what keeps
      // coalescing correct: when a burst collapses a `thread.deleted`/`archived`
      // into a later refetchable event for the same thread, the refetch returns
      // `none` for the now-inactive row and this still tells the sidebar to drop
      // it. A `thread-removed` the client does not have is a harmless no-op. The
      // projection commits in the same transaction before the event publishes,
      // so a `none` reliably means the thread is deleted or archived, not
      // not-yet-persisted.
      const threadUpsertOrRemove = (
        threadId: ThreadId,
        sequence: number,
      ): Effect.Effect<Option.Option<OrchestrationShellStreamEvent>, never, never> =>
        retryShellProjectionRead(
          "thread",
          threadId,
          projectionSnapshotQuery.getThreadShellById(threadId),
        ).pipe(
          Effect.map(
            Option.flatMap((thread) =>
              Option.match(thread, {
                onNone: () =>
                  Option.some<OrchestrationShellStreamEvent>({
                    kind: "thread-removed" as const,
                    sequence,
                    threadId,
                  }),
                // Hidden (Commander background) threads never appear in the shell
                // list, so every later update for them is a removal, not an upsert.
                onSome: (nextThread) =>
                  nextThread.hidden === true
                    ? Option.some<OrchestrationShellStreamEvent>({
                        kind: "thread-removed" as const,
                        sequence,
                        threadId,
                      })
                    : Option.some<OrchestrationShellStreamEvent>({
                        kind: "thread-upserted" as const,
                        sequence,
                        thread: nextThread,
                      }),
              }),
            ),
          ),
        );

      // Turn a batch of domain events into shell stream items, coalescing by
      // aggregate first. `toShellStreamEvent` re-reads the *current* projected
      // shell for an aggregate, so within a batch only the latest event per
      // aggregate matters: a burst of streaming `thread.message-sent` deltas for
      // one thread collapses into a single shell refetch, and an unrelated
      // `thread.created` in the same batch is never stuck behind those DB reads.
      //
      // Input events arrive in ascending sequence; we keep the last (highest
      // sequence) event per aggregate, then re-sort ascending before emitting so
      // the client — which applies shell items strictly by increasing sequence
      // and drops any `sequence <= snapshotSequence` — never skips a coalesced
      // item. The refetch runs with bounded concurrency (order-preserving).
      const SHELL_REFETCH_CONCURRENCY = 8;
      const coalesceShellEvents = (
        events: ReadonlyArray<OrchestrationEvent>,
      ): Effect.Effect<ReadonlyArray<OrchestrationShellStreamEvent>, never, never> =>
        Effect.gen(function* () {
          if (events.length === 0) {
            return [];
          }
          const latestByAggregate = new Map<string, OrchestrationEvent>();
          for (const event of events) {
            latestByAggregate.set(`${event.aggregateKind}:${event.aggregateId}`, event);
          }
          const survivors = Array.from(latestByAggregate.values()).sort(
            (left, right) => left.sequence - right.sequence,
          );
          const shellEvents = yield* Effect.forEach(survivors, toShellStreamEvent, {
            concurrency: SHELL_REFETCH_CONCURRENCY,
          });
          return shellEvents.flatMap((option) => (Option.isSome(option) ? [option.value] : []));
        });

      // Small time/size window over which to coalesce shell events. The window
      // bounds the worst-case added latency for a brand-new thread to appear in
      // the sidebar (imperceptible), while collapsing high-frequency streaming
      // traffic so it can't serialize the shell stream behind per-event DB reads.
      const SHELL_COALESCE_WINDOW = Duration.millis(50);
      const SHELL_COALESCE_MAX_CHUNK = 512;
      const coalesceShellStream = <E, R>(
        stream: Stream.Stream<OrchestrationEvent, E, R>,
      ): Stream.Stream<OrchestrationShellStreamEvent, E, R> =>
        stream.pipe(
          Stream.groupedWithin(SHELL_COALESCE_MAX_CHUNK, SHELL_COALESCE_WINDOW),
          Stream.mapEffect(coalesceShellEvents),
          Stream.flatMap((items) => Stream.fromIterable(items)),
        );

      type ShellLiveInput =
        | { readonly kind: "event"; readonly event: OrchestrationEvent }
        | { readonly kind: "synchronized" };

      // A completion marker is queued alongside raw live events so it cannot
      // overtake an event still waiting in the coalescing window. Split each
      // batch at markers and coalesce only the event segments on either side.
      const coalesceShellLiveInputs = (
        inputs: ReadonlyArray<ShellLiveInput>,
      ): Effect.Effect<ReadonlyArray<OrchestrationShellStreamItem>, never, never> =>
        Effect.gen(function* () {
          const output: Array<OrchestrationShellStreamItem> = [];
          let pendingEvents: Array<OrchestrationEvent> = [];

          for (const input of inputs) {
            if (input.kind === "event") {
              pendingEvents.push(input.event);
              continue;
            }

            output.push(...(yield* coalesceShellEvents(pendingEvents)));
            pendingEvents = [];
            output.push({ kind: "synchronized" });
          }

          output.push(...(yield* coalesceShellEvents(pendingEvents)));
          return output;
        });

      // Live shell input is drained with Queue.takeAll: it blocks only until one
      // input is queued, then takes everything already queued. There is no timer,
      // so a turn-completion event is never held back waiting for a coalescing
      // window to fill. Bursts still collapse when they pile up faster than they
      // are processed.
      const coalesceShellLiveQueue = (
        queue: Queue.Dequeue<ShellLiveInput>,
      ): Stream.Stream<OrchestrationShellStreamItem> =>
        Stream.fromEffectRepeat(Queue.takeAll(queue)).pipe(
          Stream.mapEffect(coalesceShellLiveInputs),
          Stream.flatMap((items) => Stream.fromIterable(items)),
        );

      const dispatchBootstrapTurnStart = (
        command: Extract<OrchestrationCommand, { type: "thread.turn.start" }>,
      ): Effect.Effect<{ readonly sequence: number }, OrchestrationDispatchCommandError> =>
        Effect.gen(function* () {
          const bootstrap = command.bootstrap;
          const { bootstrap: _bootstrap, ...finalTurnStartCommand } = command;
          let createdThread = false;
          let recordedUserMessage = false;
          let targetProjectId = bootstrap?.createThread?.projectId;
          let targetProjectCwd = bootstrap?.prepareWorktree?.projectCwd;
          let targetWorktreePath = bootstrap?.createThread?.worktreePath ?? null;

          const cleanupCreatedThread = () =>
            createdThread && !recordedUserMessage
              ? serverCommandId("bootstrap-thread-delete").pipe(
                  Effect.flatMap((commandId) =>
                    dispatchAsCurrentSession({
                      type: "thread.delete",
                      commandId,
                      threadId: command.threadId,
                    }),
                  ),
                  Effect.ignoreCause({ log: true }),
                )
              : Effect.void;

          const recordSetupScriptLaunchFailure = (input: {
            readonly error: ProjectSetupScriptRunner.ProjectSetupScriptRunnerError;
            readonly requestedAt: string;
            readonly worktreePath: string;
          }) => {
            const detail = projectSetupScriptCompatibilityDetail(input.error);
            return appendThreadActivity({
              threadId: command.threadId,
              kind: "setup-script.failed",
              summary: "Setup script failed to start",
              createdAt: input.requestedAt,
              payload: {
                detail,
                worktreePath: input.worktreePath,
              },
              tone: "error",
            }).pipe(
              Effect.ignoreCause({ log: false }),
              Effect.flatMap(() =>
                Effect.logWarning("bootstrap turn start failed to launch setup script", {
                  threadId: command.threadId,
                  worktreePath: input.worktreePath,
                  detail,
                }),
              ),
            );
          };

          const recordSetupScriptStarted = (input: {
            readonly requestedAt: string;
            readonly worktreePath: string;
            readonly scriptId: string;
            readonly scriptName: string;
            readonly terminalId: string;
          }) =>
            Effect.gen(function* () {
              const startedAt = yield* nowIso;
              const payload = {
                scriptId: input.scriptId,
                scriptName: input.scriptName,
                terminalId: input.terminalId,
                worktreePath: input.worktreePath,
              };
              yield* Effect.all([
                appendThreadActivity({
                  threadId: command.threadId,
                  kind: "setup-script.requested",
                  summary: "Starting setup script",
                  createdAt: input.requestedAt,
                  payload,
                  tone: "info",
                }),
                appendThreadActivity({
                  threadId: command.threadId,
                  kind: "setup-script.started",
                  summary: "Setup script started",
                  createdAt: startedAt,
                  payload,
                  tone: "info",
                }),
              ]).pipe(
                Effect.asVoid,
                Effect.catch((error) =>
                  Effect.logWarning(
                    "bootstrap turn start launched setup script but failed to record setup activity",
                    {
                      threadId: command.threadId,
                      worktreePath: input.worktreePath,
                      scriptId: input.scriptId,
                      terminalId: input.terminalId,
                      detail: error.message,
                    },
                  ),
                ),
              );
            });

          const runSetupProgram = () =>
            Effect.gen(function* () {
              if (!bootstrap?.runSetupScript || !targetWorktreePath) {
                return;
              }
              const worktreePath = targetWorktreePath;
              const requestedAt = yield* nowIso;
              yield* projectSetupScriptRunner
                .runForThread({
                  threadId: command.threadId,
                  ...(targetProjectId ? { projectId: targetProjectId } : {}),
                  ...(targetProjectCwd ? { projectCwd: targetProjectCwd } : {}),
                  worktreePath,
                })
                .pipe(
                  Effect.matchEffect({
                    onFailure: (error) =>
                      recordSetupScriptLaunchFailure({
                        error,
                        requestedAt,
                        worktreePath,
                      }),
                    onSuccess: (setupResult) => {
                      if (setupResult.status !== "started") {
                        return Effect.void;
                      }
                      return recordSetupScriptStarted({
                        requestedAt,
                        worktreePath,
                        scriptId: setupResult.scriptId,
                        scriptName: setupResult.scriptName,
                        terminalId: setupResult.terminalId,
                      });
                    },
                  }),
                );
            });

          const bootstrapProgram = Effect.gen(function* () {
            if (bootstrap?.createThread) {
              yield* dispatchAsCurrentSession({
                type: "thread.create",
                commandId: yield* serverCommandId("bootstrap-thread-create"),
                threadId: command.threadId,
                projectId: bootstrap.createThread.projectId,
                title: bootstrap.createThread.title,
                modelSelection: bootstrap.createThread.modelSelection,
                runtimeMode: bootstrap.createThread.runtimeMode,
                interactionMode: bootstrap.createThread.interactionMode,
                branch: bootstrap.createThread.branch,
                worktreePath: bootstrap.createThread.worktreePath,
                createdAt: bootstrap.createThread.createdAt,
              });
              createdThread = true;
            }

            if (bootstrap?.prepareWorktree) {
              yield* dispatchAsCurrentSession({
                type: "thread.message.record",
                commandId: yield* serverCommandId("bootstrap-thread-message"),
                threadId: command.threadId,
                message: command.message,
                createdAt: command.createdAt,
              });
              recordedUserMessage = true;
              const worktreeToolCallId = yield* serverEventId;
              const preparingAt = yield* nowIso;
              yield* appendThreadActivity({
                threadId: command.threadId,
                kind: "tool.started",
                summary: "Creating worktree",
                createdAt: preparingAt,
                payload: {
                  toolName: "create_worktree",
                  toolCallId: worktreeToolCallId,
                  title: "Creating worktree",
                  status: "inProgress",
                  data: {
                    baseBranch: bootstrap.prepareWorktree.baseBranch,
                    branch: bootstrap.prepareWorktree.branch ?? null,
                  },
                },
                tone: "tool",
              });
              let worktreeBaseRef = bootstrap.prepareWorktree.baseBranch;
              if (bootstrap.prepareWorktree.startFromOrigin) {
                yield* gitWorkflow.fetchRemote({
                  cwd: bootstrap.prepareWorktree.projectCwd,
                  remoteName: "origin",
                });
                const resolvedRemoteBase = yield* gitWorkflow.resolveRemoteTrackingCommit({
                  cwd: bootstrap.prepareWorktree.projectCwd,
                  refName: bootstrap.prepareWorktree.baseBranch,
                  fallbackRemoteName: "origin",
                });
                worktreeBaseRef = resolvedRemoteBase.commitSha;
              }
              const worktree = yield* gitWorkflow.createWorktree({
                cwd: bootstrap.prepareWorktree.projectCwd,
                refName: worktreeBaseRef,
                newRefName: bootstrap.prepareWorktree.branch,
                baseRefName: bootstrap.prepareWorktree.baseBranch,
                path: null,
              });
              targetWorktreePath = worktree.worktree.path;
              yield* dispatchAsCurrentSession({
                type: "thread.meta.update",
                commandId: yield* serverCommandId("bootstrap-thread-meta-update"),
                threadId: command.threadId,
                branch: worktree.worktree.refName,
                worktreePath: targetWorktreePath,
              });
              yield* refreshGitStatus(targetWorktreePath);
              yield* appendThreadActivity({
                threadId: command.threadId,
                kind: "tool.completed",
                summary: "Worktree ready",
                createdAt: yield* nowIso,
                payload: {
                  toolName: "create_worktree",
                  toolCallId: worktreeToolCallId,
                  title: "Creating worktree",
                  status: "completed",
                  data: {
                    branch: worktree.worktree.refName,
                    worktreePath: targetWorktreePath,
                  },
                },
                tone: "tool",
              });
            }

            yield* runSetupProgram();

            return yield* dispatchAsCurrentSession(finalTurnStartCommand);
          });

          return yield* bootstrapProgram.pipe(
            Effect.catchCause((cause) => {
              const dispatchError = toBootstrapDispatchCommandCauseError(cause);
              if (Cause.hasInterruptsOnly(cause)) {
                return Effect.fail(dispatchError);
              }
              return cleanupCreatedThread().pipe(Effect.flatMap(() => Effect.fail(dispatchError)));
            }),
          );
        });

      // Starts listening for the reactor's outcome of a checkpoint revert. Call
      // this before dispatching the command. `wait` resolves once the revert is
      // reported as completed, fails if it is reported as failed, and fails on
      // timeout. `cancel` stops listening when the command is not waited on.
      //
      // A timed-out revert is refused only if the reactor has not started it;
      // the refusal abandons it so it can never run afterwards. A revert the
      // reactor already started cannot be stopped, so `wait` keeps waiting for
      // its outcome instead of reporting a refusal that would still rewind the
      // thread and remove the message.
      const watchCheckpointRevertOutcome = Effect.fn("watchCheckpointRevertOutcome")(
        function* (input: {
          readonly threadId: string;
          readonly turnCount: number;
          readonly commandId: string;
        }) {
          const outcome = yield* Deferred.make<CheckpointRevertOutcome>();
          const listener = yield* orchestrationEngine.streamDomainEvents.pipe(
            Stream.map((event) => matchCheckpointRevertOutcome(event, input)),
            Stream.filter((match): match is CheckpointRevertOutcome => match !== undefined),
            Stream.take(1),
            Stream.runForEach((match) => Deferred.succeed(outcome, match)),
            Effect.forkDetach({ startImmediately: true }),
          );
          let outcomeKnown = false;
          const wait = Effect.gen(function* () {
            const first = yield* Deferred.await(outcome).pipe(
              Effect.timeoutOption(CHECKPOINT_REVERT_OUTCOME_TIMEOUT),
            );
            const match =
              Option.isSome(first) || !abandonQueuedCheckpointRevert(input.commandId)
                ? first
                : Option.some(yield* Deferred.await(outcome));
            outcomeKnown = true;
            if (Option.isNone(match)) {
              return yield* Effect.fail(
                new OrchestrationDispatchCommandError({
                  message: "Timed out waiting for the checkpoint revert to finish.",
                }),
              );
            }
            if (match.value._tag === "failed") {
              return yield* Effect.fail(
                new OrchestrationDispatchCommandError({
                  message: match.value.detail.trim() || "Checkpoint revert failed.",
                }),
              );
            }
          }).pipe(
            // Interrupted before an outcome (for example, the client went away):
            // keep the queued revert from running, since the caller will not restore the edit.
            Effect.ensuring(
              Effect.sync(() => {
                if (!outcomeKnown) {
                  abandonQueuedCheckpointRevert(input.commandId);
                }
              }),
            ),
            Effect.ensuring(Fiber.interrupt(listener)),
          );
          return { wait, cancel: Fiber.interrupt(listener) };
        },
      );

      const dispatchNormalizedCommand = (
        normalizedCommand: OrchestrationCommand,
      ): Effect.Effect<{ readonly sequence: number }, OrchestrationDispatchCommandError> => {
        const dispatchEffect =
          normalizedCommand.type === "thread.turn.start" && normalizedCommand.bootstrap
            ? dispatchBootstrapTurnStart(normalizedCommand)
            : dispatchAsCurrentSession(normalizedCommand).pipe(
                Effect.mapError((cause) =>
                  toDispatchCommandError(cause, "Failed to dispatch orchestration command"),
                ),
              );

        return startup
          .enqueueCommand(dispatchEffect)
          .pipe(
            Effect.mapError((cause) =>
              toDispatchCommandError(cause, "Failed to dispatch orchestration command"),
            ),
          );
      };

      const loadServerConfig = Effect.gen(function* () {
        const keybindingsConfig = yield* keybindings.loadConfigState;
        const providers = yield* providerRegistry.getProviders;
        const settings = ServerSettings.redactServerSettingsForClient(
          yield* serverSettings.getSettings,
        );
        const environment = yield* serverEnvironment.getDescriptor;
        const auth = yield* serverAuth.getDescriptor();

        return {
          environment,
          auth,
          cwd: config.cwd,
          keybindingsConfigPath: config.keybindingsConfigPath,
          keybindings: keybindingsConfig.keybindings,
          issues: keybindingsConfig.issues,
          providers,
          availableEditors: yield* externalLauncher.resolveAvailableEditors(),
          observability: {
            logsDirectoryPath: config.logsDir,
            localTracingEnabled: true,
            ...(config.otlpTracesUrl !== undefined ? { otlpTracesUrl: config.otlpTracesUrl } : {}),
            otlpTracesEnabled: config.otlpTracesUrl !== undefined,
            ...(config.otlpMetricsUrl !== undefined
              ? { otlpMetricsUrl: config.otlpMetricsUrl }
              : {}),
            otlpMetricsEnabled: config.otlpMetricsUrl !== undefined,
          },
          settings,
          shellResumeCompletionMarker: true,
          threadResumeCompletionMarker: true,
        };
      });

      const refreshGitStatus = (cwd: string) =>
        vcsStatusBroadcaster
          .refreshStatus(cwd)
          .pipe(Effect.ignoreCause({ log: true }), Effect.forkDetach, Effect.asVoid);

      return WsRpcGroup.of({
        [ORCHESTRATION_WS_METHODS.dispatchCommand]: (command) =>
          observeRpcEffect(
            ORCHESTRATION_WS_METHODS.dispatchCommand,
            Effect.gen(function* () {
              const normalizedCommand = yield* normalizeDispatchCommand(command);
              // Attach the revert watcher before dispatching so the reactor's
              // outcome event cannot be published ahead of the subscription.
              const checkpointRevertWatch =
                normalizedCommand.type === "thread.checkpoint.revert"
                  ? yield* watchCheckpointRevertOutcome({
                      threadId: normalizedCommand.threadId,
                      turnCount: normalizedCommand.turnCount,
                      commandId: String(normalizedCommand.commandId),
                    })
                  : null;
              // A fresh command is sequenced after the current head; a replay of an
              // accepted command returns its stored sequence, at or below the head.
              const revertStartSequence =
                normalizedCommand.type === "thread.checkpoint.revert"
                  ? yield* orchestrationEngine.latestSequence
                  : null;
              const shouldStopSessionAfterArchive =
                normalizedCommand.type === "thread.archive"
                  ? yield* projectionSnapshotQuery
                      .getThreadShellById(normalizedCommand.threadId)
                      .pipe(
                        Effect.map(
                          Option.match({
                            onNone: () => false,
                            onSome: (thread) =>
                              thread.session !== null && thread.session.status !== "stopped",
                          }),
                        ),
                        Effect.orElseSucceed(() => false),
                      )
                  : false;
              const result = yield* dispatchNormalizedCommand(normalizedCommand).pipe(
                Effect.onError(() =>
                  checkpointRevertWatch !== null ? checkpointRevertWatch.cancel : Effect.void,
                ),
              );
              // A replayed revert has no new outcome event to wait for, and its
              // rollback already happened, so only fresh reverts wait on the reactor.
              const isReplayedRevert =
                revertStartSequence !== null && result.sequence <= revertStartSequence;
              if (checkpointRevertWatch !== null) {
                if (isReplayedRevert) {
                  yield* checkpointRevertWatch.cancel;
                } else {
                  // Succeeds only once the reactor reports the revert completed.
                  yield* checkpointRevertWatch.wait;
                }
              }
              if (normalizedCommand.type === "thread.archive") {
                if (shouldStopSessionAfterArchive) {
                  yield* Effect.gen(function* () {
                    const stopCommand = yield* normalizeDispatchCommand({
                      type: "thread.session.stop",
                      commandId: CommandId.make(
                        `session-stop-for-archive:${normalizedCommand.commandId}`,
                      ),
                      threadId: normalizedCommand.threadId,
                      createdAt: yield* nowIso,
                    });

                    yield* dispatchNormalizedCommand(stopCommand);
                  }).pipe(
                    Effect.catchCause((cause) =>
                      Effect.logWarning("failed to stop provider session during archive", {
                        threadId: normalizedCommand.threadId,
                        cause,
                      }),
                    ),
                  );
                }

                yield* terminalManager.close({ threadId: normalizedCommand.threadId }).pipe(
                  Effect.catch((error) =>
                    Effect.logWarning("failed to close thread terminals after archive", {
                      threadId: normalizedCommand.threadId,
                      error: error.message,
                    }),
                  ),
                );
              }
              return result;
            }).pipe(
              Effect.mapError((cause) =>
                isOrchestrationDispatchCommandError(cause)
                  ? cause
                  : new OrchestrationDispatchCommandError({
                      message: "Failed to dispatch orchestration command",
                      cause,
                    }),
              ),
            ),
            { "rpc.aggregate": "orchestration" },
          ),
        [ORCHESTRATION_WS_METHODS.enqueueAgentMessage]: (input) =>
          observeRpcEffect(
            ORCHESTRATION_WS_METHODS.enqueueAgentMessage,
            Effect.gen(function* () {
              // Cross-environment agent messages land in the recipient's hidden
              // inbox, never in its chat as a user turn.
              const thread = yield* projectionSnapshotQuery
                .getThreadShellById(input.threadId)
                .pipe(
                  Effect.mapError((cause) =>
                    toDispatchCommandError(cause, "Could not read the target thread."),
                  ),
                );
              if (Option.isNone(thread) || thread.value.archivedAt !== null) {
                return yield* Effect.fail(
                  new OrchestrationDispatchCommandError({
                    message: "The target thread was not found or is archived.",
                  }),
                );
              }
              yield* enqueueAgentInboxMessage({
                recipientThreadId: input.threadId,
                inboxId: input.inboxId,
                sourceThreadId: input.sourceThreadId,
                sourceEnvironmentId: input.sourceEnvironmentId,
                message: input.message,
                createdAt: input.createdAt,
              });
              return { inboxId: input.inboxId, status: "queued" as const };
            }),
            { "rpc.aggregate": "orchestration" },
          ),
        [ORCHESTRATION_WS_METHODS.getTurnDiff]: (input) =>
          observeRpcEffect(
            ORCHESTRATION_WS_METHODS.getTurnDiff,
            checkpointDiffQuery.getTurnDiff(input).pipe(
              Effect.mapError(
                (cause) =>
                  new OrchestrationGetTurnDiffError({
                    message: "Failed to load turn diff",
                    cause,
                  }),
              ),
            ),
            { "rpc.aggregate": "orchestration" },
          ),
        [ORCHESTRATION_WS_METHODS.getFullThreadDiff]: (input) =>
          observeRpcEffect(
            ORCHESTRATION_WS_METHODS.getFullThreadDiff,
            checkpointDiffQuery.getFullThreadDiff(input).pipe(
              Effect.mapError(
                (cause) =>
                  new OrchestrationGetFullThreadDiffError({
                    message: "Failed to load full thread diff",
                    cause,
                  }),
              ),
            ),
            { "rpc.aggregate": "orchestration" },
          ),
        [ORCHESTRATION_WS_METHODS.replayEvents]: (input) =>
          observeRpcEffect(
            ORCHESTRATION_WS_METHODS.replayEvents,
            Stream.runCollect(
              orchestrationEngine.readEvents(
                clamp(input.fromSequenceExclusive, {
                  maximum: Number.MAX_SAFE_INTEGER,
                  minimum: 0,
                }),
              ),
            ).pipe(
              Effect.map((events) => Array.from(events)),
              Effect.flatMap(enrichOrchestrationEvents),
              Effect.mapError(
                (cause) =>
                  new OrchestrationReplayEventsError({
                    message: "Failed to replay orchestration events",
                    cause,
                  }),
              ),
            ),
            { "rpc.aggregate": "orchestration" },
          ),
        [ORCHESTRATION_WS_METHODS.subscribeShell]: (input) =>
          observeRpcStreamEffect(
            ORCHESTRATION_WS_METHODS.subscribeShell,
            Effect.gen(function* () {
              // Coalesce the live shell stream per aggregate over a small window
              // so bursts of high-frequency events (streaming message deltas,
              // activity appends) collapse into a single shell refetch and never
              // serialize a brand-new thread's `thread.created` behind hundreds
              // of per-event DB reads. See coalesceShellStream.
              // Attach live delivery into a scope-bound buffer BEFORE loading any
              // snapshot or draining catch-up, otherwise an event published while
              // the snapshot query is in flight is lost (it is past the snapshot's
              // sequence but the live subscription is not attached yet). Every
              // path below emits from this same buffered live tail. Overlapping
              // events are deduped by sequence on the client.
              const liveBuffer = yield* Queue.unbounded<ShellLiveInput>();
              yield* Effect.forkScoped(
                orchestrationEngine.streamDomainEvents.pipe(
                  Stream.runForEach((event) =>
                    Queue.offer(liveBuffer, { kind: "event" as const, event }),
                  ),
                ),
                { startImmediately: true },
              );
              const bufferedLiveStream = coalesceShellLiveQueue(liveBuffer);

              const loadSnapshot = projectionSnapshotQuery.getShellSnapshot().pipe(
                Effect.tapError((cause) =>
                  Effect.logError("orchestration shell snapshot load failed", { cause }),
                ),
                Effect.mapError(
                  (cause) =>
                    new OrchestrationGetSnapshotError({
                      message: "Failed to load orchestration shell snapshot",
                      cause,
                    }),
                ),
              );

              // Offer the completion marker into the same queue as live events.
              // Anything buffered while snapshot/replay work was in flight is
              // therefore delivered before the client is told it is synchronized.
              const synchronizedThenLive =
                input.requestCompletionMarker === true
                  ? Stream.concat(
                      Stream.fromEffect(
                        Queue.offer(liveBuffer, { kind: "synchronized" as const }).pipe(
                          Effect.andThen(Queue.takeAll(liveBuffer)),
                          Effect.flatMap(coalesceShellLiveInputs),
                        ),
                      ).pipe(Stream.flatMap((items) => Stream.fromIterable(items))),
                      bufferedLiveStream,
                    )
                  : bufferedLiveStream;

              // When the client already holds a shell snapshot (cached, or loaded
              // over HTTP) it passes that snapshot's sequence, and we resume by
              // replaying shell events after it instead of re-sending the whole
              // projects/threads list over the socket. If the client is too far
              // behind, we fall back to a fresh snapshot instead of an unbounded
              // replay (see below).
              if (input.afterSequence !== undefined) {
                const afterSequence = input.afterSequence;
                const headSequence = yield* orchestrationEngine.latestSequence;
                const replayGap = headSequence - afterSequence;
                // Gap too large: replaying every intervening event (each a shell
                // refetch) is far more expensive than a single O(active-threads)
                // snapshot. A cursor ahead of this engine's authoritative state
                // is also invalid, so reset it with a snapshot. Send the snapshot
                // followed by the buffered live tail, exactly as the
                // no-afterSequence path does.
                if (replayGap < 0 || replayGap > SHELL_RESUME_MAX_GAP) {
                  const snapshot = yield* loadSnapshot;
                  return Stream.concat(
                    Stream.make({ kind: "snapshot" as const, snapshot }),
                    synchronizedThenLive,
                  );
                }
                const catchUpStream = coalesceShellStream(
                  // Replay only through the head captured above. Newer events
                  // are already covered by the live subscription, so this bound
                  // cannot chase a moving event-store head or grow the live
                  // buffer indefinitely while waiting for an empty page.
                  orchestrationEngine.readEvents(afterSequence, replayGap),
                ).pipe(
                  Stream.mapError(
                    (cause) =>
                      new OrchestrationGetSnapshotError({
                        message: "Failed to replay orchestration shell events",
                        cause,
                      }),
                  ),
                );
                return Stream.concat(catchUpStream, synchronizedThenLive);
              }

              const snapshot = yield* loadSnapshot;
              return Stream.concat(
                Stream.make({
                  kind: "snapshot" as const,
                  snapshot,
                }),
                synchronizedThenLive,
              );
            }),
            { "rpc.aggregate": "orchestration" },
          ),
        [ORCHESTRATION_WS_METHODS.getArchivedShellSnapshot]: (_input) =>
          observeRpcEffect(
            ORCHESTRATION_WS_METHODS.getArchivedShellSnapshot,
            projectionSnapshotQuery.getArchivedShellSnapshot().pipe(
              Effect.tapError((cause) =>
                Effect.logError("orchestration archived shell snapshot load failed", { cause }),
              ),
              Effect.mapError(
                (cause) =>
                  new OrchestrationGetSnapshotError({
                    message: "Failed to load archived orchestration shell snapshot",
                    cause,
                  }),
              ),
            ),
            { "rpc.aggregate": "orchestration" },
          ),
        [ORCHESTRATION_WS_METHODS.subscribeThread]: (input) =>
          observeRpcStreamEffect(
            ORCHESTRATION_WS_METHODS.subscribeThread,
            Effect.gen(function* () {
              const isThisThreadDetailEvent = (event: OrchestrationEvent) =>
                event.aggregateKind === "thread" &&
                event.aggregateId === input.threadId &&
                isThreadDetailEvent(event);

              // Attach live delivery before reading either replay or snapshot state.
              // Otherwise an event published while the snapshot is loading is lost.
              // Live events are drained with Queue.takeAll (no timer), so a
              // turn-completion event is never held back by a coalescing window.
              // Adjacent assistant deltas that are already queued still merge.
              const liveBuffer = yield* Queue.unbounded<OrchestrationThreadStreamItem>();
              const rawLiveEvents = yield* Queue.unbounded<OrchestrationEvent>();
              yield* Effect.forkScoped(
                orchestrationEngine.streamDomainEvents.pipe(
                  Stream.filter(isThisThreadDetailEvent),
                  Stream.runForEach((event) => Queue.offer(rawLiveEvents, event)),
                ),
              );
              yield* Effect.forkScoped(
                Stream.fromEffectRepeat(Queue.takeAll(rawLiveEvents)).pipe(
                  Stream.map(coalesceThreadDetailEvents),
                  Stream.runForEach((events) =>
                    Queue.offerAll(
                      liveBuffer,
                      events.map((event) => ({ kind: "event" as const, event })),
                    ),
                  ),
                ),
              );
              const bufferedLiveStream = Stream.fromQueue(liveBuffer);

              // Attach the live listener before either replay or snapshot loading.
              // Small gaps are read through the indexed per-thread stream, not
              // through a global event scan. A large global backlog (or invalid
              // cursor) instead receives a full projected snapshot. Neither path
              // drops events published during catch-up: the live tail is buffered.
              if (input.afterSequence !== undefined) {
                const afterSequence = input.afterSequence;
                const headSequence = yield* orchestrationEngine.latestSequence;
                const replayLimit = threadDetailReplayLimit(afterSequence, headSequence);
                if (replayLimit !== null) {
                  const catchUpStream = orchestrationEngine
                    .readThreadEvents(input.threadId, afterSequence, headSequence)
                    .pipe(
                      Stream.filter(isThreadDetailEvent),
                      coalesceThreadDetailStream,
                      Stream.map((event) => ({ kind: "event" as const, event })),
                      Stream.mapError(
                        (cause) =>
                          new OrchestrationGetSnapshotError({
                            message: `Failed to replay thread ${input.threadId} events`,
                            cause,
                          }),
                      ),
                    );
                  const afterCatchUp =
                    input.requestCompletionMarker === true
                      ? Stream.concat(
                          Stream.fromEffect(
                            Queue.offer(liveBuffer, { kind: "synchronized" as const }),
                          ).pipe(Stream.drain),
                          bufferedLiveStream,
                        )
                      : bufferedLiveStream;
                  return Stream.concat(catchUpStream, afterCatchUp);
                }
              }

              const snapshot = yield* projectionSnapshotQuery
                .getThreadDetailSnapshot(input.threadId, { messageLimit: input.messageLimit })
                .pipe(
                  Effect.mapError(
                    (cause) =>
                      new OrchestrationGetSnapshotError({
                        message: `Failed to load thread ${input.threadId}`,
                        cause,
                      }),
                  ),
                );

              if (Option.isNone(snapshot)) {
                return yield* new OrchestrationGetSnapshotError({
                  message: `Thread ${input.threadId} was not found`,
                  cause: input.threadId,
                });
              }

              const afterSnapshot =
                input.requestCompletionMarker === true
                  ? Stream.concat(
                      Stream.fromEffect(
                        Queue.offer(liveBuffer, { kind: "synchronized" as const }),
                      ).pipe(Stream.drain),
                      bufferedLiveStream,
                    )
                  : bufferedLiveStream;
              return Stream.concat(
                Stream.make({
                  kind: "snapshot" as const,
                  snapshot: snapshot.value,
                }),
                afterSnapshot,
              );
            }),
            { "rpc.aggregate": "orchestration" },
          ),
        [WS_METHODS.serverProbe]: (_input) =>
          observeRpcEffect(WS_METHODS.serverProbe, Effect.succeed({}), {
            "rpc.aggregate": "server",
          }),
        [WS_METHODS.serverGetConfig]: (_input) =>
          observeRpcEffect(WS_METHODS.serverGetConfig, loadServerConfig, {
            "rpc.aggregate": "server",
          }),
        [WS_METHODS.serverRefreshProviders]: (input) =>
          observeRpcEffect(
            WS_METHODS.serverRefreshProviders,
            (input.instanceId !== undefined
              ? providerRegistry.refreshInstance(input.instanceId)
              : providerRegistry.refresh()
            ).pipe(Effect.map((providers) => ({ providers }))),
            { "rpc.aggregate": "server" },
          ),
        [WS_METHODS.serverUpdateProvider]: (input) =>
          observeRpcEffect(
            WS_METHODS.serverUpdateProvider,
            providerMaintenanceRunner.updateProvider(input),
            {
              "rpc.aggregate": "server",
            },
          ),
        [WS_METHODS.serverUpsertKeybinding]: (rule) =>
          observeRpcEffect(
            WS_METHODS.serverUpsertKeybinding,
            Effect.gen(function* () {
              const keybindingsConfig = yield* keybindings.upsertKeybindingRule(rule);
              return { keybindings: keybindingsConfig, issues: [] };
            }),
            { "rpc.aggregate": "server" },
          ),
        [WS_METHODS.serverRemoveKeybinding]: (rule) =>
          observeRpcEffect(
            WS_METHODS.serverRemoveKeybinding,
            Effect.gen(function* () {
              const keybindingsConfig = yield* keybindings.removeKeybindingRule(rule);
              return { keybindings: keybindingsConfig, issues: [] };
            }),
            { "rpc.aggregate": "server" },
          ),
        [WS_METHODS.serverGetSettings]: (_input) =>
          observeRpcEffect(
            WS_METHODS.serverGetSettings,
            serverSettings.getSettings.pipe(
              Effect.map(ServerSettings.redactServerSettingsForClient),
            ),
            {
              "rpc.aggregate": "server",
            },
          ),
        [WS_METHODS.serverUpdateSettings]: ({ patch }) =>
          observeRpcEffect(
            WS_METHODS.serverUpdateSettings,
            serverSettings
              .updateSettings(patch)
              .pipe(Effect.map(ServerSettings.redactServerSettingsForClient)),
            {
              "rpc.aggregate": "server",
            },
          ),
        [WS_METHODS.serverCheckMcpServers]: (_input) =>
          observeRpcEffect(
            WS_METHODS.serverCheckMcpServers,
            Effect.gen(function* () {
              const configs = yield* serverSettings.getSettings.pipe(
                Effect.map((settings) => settings.mcpServers.filter((server) => server.enabled)),
              );
              return yield* Effect.forEach(
                configs,
                (config) =>
                  Effect.tryPromise({
                    try: () => listExternalMcpTools(config),
                    catch: () =>
                      new McpServerUnavailableError({ message: "MCP server is unavailable." }),
                  }).pipe(
                    Effect.flatMap((tools) =>
                      Clock.currentTimeMillis.pipe(
                        Effect.map((checkedAt) => ({
                          id: config.id,
                          status: "online" as const,
                          checkedAt,
                          toolCount: Array.isArray(tools) ? tools.length : 0,
                        })),
                      ),
                    ),
                    Effect.catch(() =>
                      Clock.currentTimeMillis.pipe(
                        Effect.map((checkedAt) => ({
                          id: config.id,
                          status: "offline" as const,
                          checkedAt,
                          toolCount: 0,
                        })),
                      ),
                    ),
                  ),
                { concurrency: 4 },
              ).pipe(Effect.provideService(HttpClient.HttpClient, httpClient));
            }),
            { "rpc.aggregate": "server" },
          ),
        [WS_METHODS.threadsSearchMessages]: (input) =>
          observeRpcEffect(
            WS_METHODS.threadsSearchMessages,
            projectionThreadMessages
              .searchByText({
                query: input.query.trim(),
                limit: input.limit ?? THREAD_MESSAGE_SEARCH_DEFAULT_LIMIT,
              })
              .pipe(
                Effect.map((hits) => ({ hits })),
                Effect.tapError((cause) =>
                  Effect.logError("thread message search failed", { cause }),
                ),
                Effect.mapError(
                  (cause) =>
                    new ThreadSearchMessagesError({
                      message: "Failed to search thread messages",
                      cause,
                    }),
                ),
              ),
            { "rpc.aggregate": "threads" },
          ),
        [WS_METHODS.memoryList]: (input) =>
          observeRpcEffect(WS_METHODS.memoryList, memoryStore.list(input), {
            "rpc.aggregate": "memory",
          }),
        [WS_METHODS.memoryAdd]: (input) =>
          observeRpcEffect(WS_METHODS.memoryAdd, memoryStore.add(input), {
            "rpc.aggregate": "memory",
          }),
        [WS_METHODS.memoryUpdate]: (input) =>
          observeRpcEffect(WS_METHODS.memoryUpdate, memoryStore.update(input), {
            "rpc.aggregate": "memory",
          }),
        [WS_METHODS.memoryDelete]: (input) =>
          observeRpcEffect(WS_METHODS.memoryDelete, memoryStore.remove(input), {
            "rpc.aggregate": "memory",
          }),
        [WS_METHODS.spreadsheetList]: (_input) =>
          observeRpcEffect(WS_METHODS.spreadsheetList, spreadsheetStore.list(), {
            "rpc.aggregate": "spreadsheet",
          }),
        [WS_METHODS.spreadsheetCreate]: (input) =>
          observeRpcEffect(
            WS_METHODS.spreadsheetCreate,
            spreadsheetStore.create(input).pipe(Effect.map(toSpreadsheetSnapshot)),
            { "rpc.aggregate": "spreadsheet" },
          ),
        [WS_METHODS.spreadsheetRead]: (input) =>
          observeRpcEffect(
            WS_METHODS.spreadsheetRead,
            spreadsheetStore.read(input).pipe(Effect.map(toSpreadsheetSnapshot)),
            { "rpc.aggregate": "spreadsheet" },
          ),
        [WS_METHODS.spreadsheetUpdate]: (input) =>
          observeRpcEffect(
            WS_METHODS.spreadsheetUpdate,
            spreadsheetStore.update(input).pipe(Effect.map(toSpreadsheetSnapshot)),
            { "rpc.aggregate": "spreadsheet" },
          ),
        [WS_METHODS.whiteboardList]: (_input) =>
          observeRpcEffect(WS_METHODS.whiteboardList, whiteboardStore.list(), {
            "rpc.aggregate": "whiteboard",
          }),
        [WS_METHODS.whiteboardCreate]: (input) =>
          observeRpcEffect(WS_METHODS.whiteboardCreate, whiteboardStore.create(input), {
            "rpc.aggregate": "whiteboard",
          }),
        [WS_METHODS.whiteboardRead]: (input) =>
          observeRpcEffect(WS_METHODS.whiteboardRead, whiteboardStore.read(input), {
            "rpc.aggregate": "whiteboard",
          }),
        [WS_METHODS.whiteboardUpdate]: (input) =>
          observeRpcEffect(WS_METHODS.whiteboardUpdate, whiteboardStore.update(input), {
            "rpc.aggregate": "whiteboard",
          }),
        [WS_METHODS.whiteboardDelete]: (input) =>
          observeRpcEffect(WS_METHODS.whiteboardDelete, whiteboardStore.remove(input), {
            "rpc.aggregate": "whiteboard",
          }),
        [WS_METHODS.docsList]: (_input) =>
          observeRpcEffect(WS_METHODS.docsList, docsStore.list(), {
            "rpc.aggregate": "docs",
          }),
        [WS_METHODS.docsCreate]: (input) =>
          observeRpcEffect(WS_METHODS.docsCreate, docsStore.create(input), {
            "rpc.aggregate": "docs",
          }),
        [WS_METHODS.docsRead]: (input) =>
          observeRpcEffect(WS_METHODS.docsRead, docsStore.read(input), {
            "rpc.aggregate": "docs",
          }),
        [WS_METHODS.docsUpdate]: (input) =>
          observeRpcEffect(WS_METHODS.docsUpdate, docsStore.update(input), {
            "rpc.aggregate": "docs",
          }),
        [WS_METHODS.commanderList]: () =>
          observeRpcEffect(
            WS_METHODS.commanderList,
            CommanderService.commanderCall("list", () =>
              commanders.list().then((commanderList) => ({ commanders: commanderList })),
            ),
            { "rpc.aggregate": "commander" },
          ),
        [WS_METHODS.commanderPromote]: (input) =>
          observeRpcEffect(
            WS_METHODS.commanderPromote,
            CommanderService.commanderCall("promote", () => commanders.promote(input)),
            { "rpc.aggregate": "commander" },
          ),
        [WS_METHODS.commanderSetIcon]: (input) =>
          observeRpcEffect(
            WS_METHODS.commanderSetIcon,
            CommanderService.commanderCall("setIcon", () =>
              commanders.setIcon(input.threadId, input.icon),
            ),
            { "rpc.aggregate": "commander" },
          ),
        [WS_METHODS.commanderUncommand]: (input) =>
          observeRpcEffect(
            WS_METHODS.commanderUncommand,
            CommanderService.commanderCall("uncommand", () => commanders.uncommand(input.threadId)),
            { "rpc.aggregate": "commander" },
          ),
        [WS_METHODS.commanderRecommand]: (input) =>
          observeRpcEffect(
            WS_METHODS.commanderRecommand,
            CommanderService.commanderCall("recommand", () =>
              CommanderRecommand.commanderRecommand(input.threadId),
            ),
            { "rpc.aggregate": "commander" },
          ),
        [WS_METHODS.commanderDelete]: (input) =>
          observeRpcEffect(
            WS_METHODS.commanderDelete,
            CommanderService.commanderCall("delete", () => commanders.remove(input)),
            { "rpc.aggregate": "commander" },
          ),
        [WS_METHODS.commanderMemoryRead]: (input) =>
          observeRpcEffect(
            WS_METHODS.commanderMemoryRead,
            CommanderService.commanderCall("memory.read", () =>
              commanders.readMemory(input.threadId),
            ),
            { "rpc.aggregate": "commander" },
          ),
        [WS_METHODS.commanderMemoryWrite]: (input) =>
          observeRpcEffect(
            WS_METHODS.commanderMemoryWrite,
            CommanderService.commanderCall("memory.write", () =>
              commanders.writeMemory(input.threadId, input.content),
            ),
            { "rpc.aggregate": "commander" },
          ),
        [WS_METHODS.commanderActivityList]: (input) =>
          observeRpcEffect(
            WS_METHODS.commanderActivityList,
            CommanderService.commanderCall("activity.list", () =>
              commanders.listActivity(input.threadId, input.limit).then((entries) => ({ entries })),
            ),
            { "rpc.aggregate": "commander" },
          ),
        [WS_METHODS.threadHeartbeatList]: (input) =>
          observeRpcEffect(
            WS_METHODS.threadHeartbeatList,
            getThreadHeartbeat(input.threadId).pipe(
              Effect.mapError(threadHeartbeatStorageError("list")),
              Effect.map((heartbeat) => ({ heartbeat })),
              Effect.provideService(SqlClient.SqlClient, heartbeatSql),
            ),
            { "rpc.aggregate": "thread-heartbeat" },
          ),
        [WS_METHODS.threadHeartbeatClear]: (input) =>
          observeRpcEffect(
            WS_METHODS.threadHeartbeatClear,
            clearThreadHeartbeat(input.threadId, heartbeatNowIso()).pipe(
              Effect.mapError(threadHeartbeatStorageError("clear")),
              Effect.map((cleared) => ({ cleared })),
              Effect.provideService(SqlClient.SqlClient, heartbeatSql),
            ),
            { "rpc.aggregate": "thread-heartbeat" },
          ),
        [WS_METHODS.commanderGroupList]: () =>
          observeRpcEffect(
            WS_METHODS.commanderGroupList,
            CommanderService.commanderCall("group.list", () =>
              commanderGroups.list().then((groups) => ({ groups })),
            ),
            { "rpc.aggregate": "commander" },
          ),
        [WS_METHODS.commanderGroupCreate]: (input) =>
          observeRpcEffect(
            WS_METHODS.commanderGroupCreate,
            CommanderService.commanderCall("group.create", () => commanderGroups.create(input)),
            { "rpc.aggregate": "commander" },
          ),
        [WS_METHODS.commanderGroupRename]: (input) =>
          observeRpcEffect(
            WS_METHODS.commanderGroupRename,
            CommanderService.commanderCall("group.rename", () =>
              commanderGroups.rename(input.groupId, input.name),
            ),
            { "rpc.aggregate": "commander" },
          ),
        [WS_METHODS.commanderGroupAddMembers]: (input) =>
          observeRpcEffect(
            WS_METHODS.commanderGroupAddMembers,
            CommanderService.commanderCall("group.addMembers", () =>
              commanderGroups.addMembers(input.groupId, input.commanderIds),
            ),
            { "rpc.aggregate": "commander" },
          ),
        [WS_METHODS.commanderGroupRemoveMembers]: (input) =>
          observeRpcEffect(
            WS_METHODS.commanderGroupRemoveMembers,
            CommanderService.commanderCall("group.removeMembers", () =>
              commanderGroups.removeMembers(input.groupId, input.commanderIds),
            ),
            { "rpc.aggregate": "commander" },
          ),
        [WS_METHODS.commanderGroupDelete]: (input) =>
          observeRpcEffect(
            WS_METHODS.commanderGroupDelete,
            CommanderService.commanderCall("group.delete", () =>
              commanderGroups.remove(input.groupId).then(async (deleted) => {
                // The transcript goes with the group, so a reused id never shows old messages.
                await commanderGroupTranscript.remove(input.groupId);
                return { deleted };
              }),
            ),
            { "rpc.aggregate": "commander" },
          ),
        [WS_METHODS.commanderGroupSendMessage]: (input) =>
          observeRpcEffect(
            WS_METHODS.commanderGroupSendMessage,
            CommanderService.commanderCall("group.sendMessage", () =>
              sendCommanderGroupMessage(input).then((sent) => sent.event),
            ),
            { "rpc.aggregate": "commander" },
          ),
        [WS_METHODS.commanderGroupReact]: (input) =>
          observeRpcEffect(
            WS_METHODS.commanderGroupReact,
            CommanderService.commanderCall("group.react", () =>
              reactToCommanderGroupMessage(
                {
                  groupExists: (groupId) =>
                    commanderGroups.list().then((groups) => groups.some((group) => group.id === groupId)),
                  listEvents: (groupId) => commanderGroupTranscript.list(groupId),
                  appendEvent: async (event) => {
                    await commanderGroupTranscript.append(event);
                    publishCommanderGroupEvent(event);
                  },
                  // @effect-diagnostics-next-line cryptoRandomUUID:off
                  newId: () => globalThis.crypto.randomUUID(),
                  // @effect-diagnostics-next-line globalDate:off
                  now: () => new Date().toISOString(),
                },
                input,
              ),
            ),
            { "rpc.aggregate": "commander" },
          ),
        [WS_METHODS.commanderGroupListMessages]: (input) =>
          observeRpcEffect(
            WS_METHODS.commanderGroupListMessages,
            CommanderService.commanderCall("group.listMessages", () =>
              commanderGroupTranscript
                .list(input.groupId)
                .then((all) => pageCommanderGroupEvents(all, input.cursor)),
            ),
            { "rpc.aggregate": "commander" },
          ),
        [WS_METHODS.subscribeCommanderGroupEvents]: (_input) =>
          observeRpcStream(
            WS_METHODS.subscribeCommanderGroupEvents,
            Stream.callback<CommanderGroupEvent>((queue) =>
              Effect.acquireRelease(
                Effect.sync(() =>
                  subscribeCommanderGroupEvents((event) => {
                    Effect.runFork(Queue.offer(queue, event));
                  }),
                ),
                (unsubscribe) => Effect.sync(unsubscribe),
              ),
            ),
            { "rpc.aggregate": "commander" },
          ),
        [WS_METHODS.serverDiscoverSourceControl]: (_input) =>
          observeRpcEffect(
            WS_METHODS.serverDiscoverSourceControl,
            sourceControlDiscovery.discover,
            {
              "rpc.aggregate": "server",
            },
          ),
        [WS_METHODS.serverGetTraceDiagnostics]: (_input) =>
          observeRpcEffect(
            WS_METHODS.serverGetTraceDiagnostics,
            TraceDiagnostics.readTraceDiagnostics({
              traceFilePath: config.serverTracePath,
              maxFiles: config.traceMaxFiles,
            }),
            {
              "rpc.aggregate": "server",
            },
          ),
        [WS_METHODS.serverGetProcessDiagnostics]: (_input) =>
          observeRpcEffect(WS_METHODS.serverGetProcessDiagnostics, processDiagnostics.read, {
            "rpc.aggregate": "server",
          }),
        [WS_METHODS.serverGetProcessResourceHistory]: (input) =>
          observeRpcEffect(
            WS_METHODS.serverGetProcessResourceHistory,
            processResourceMonitor.readHistory(input),
            {
              "rpc.aggregate": "server",
            },
          ),
        [WS_METHODS.serverSignalProcess]: (input) =>
          observeRpcEffect(WS_METHODS.serverSignalProcess, processDiagnostics.signal(input), {
            "rpc.aggregate": "server",
          }),
        [WS_METHODS.cloudGetRelayClientStatus]: (_input) =>
          observeRpcEffect(WS_METHODS.cloudGetRelayClientStatus, relayClient.resolve, {
            "rpc.aggregate": "cloud",
          }),
        [WS_METHODS.cloudInstallRelayClient]: (_input) =>
          observeRpcStream(
            WS_METHODS.cloudInstallRelayClient,
            Stream.callback<RelayClientInstallProgressEvent, RelayClientInstallFailedError>(
              (queue) =>
                relayClient
                  .installWithProgress((event) => Queue.offer(queue, event).pipe(Effect.asVoid))
                  .pipe(
                    Effect.flatMap((status) =>
                      Queue.offer(queue, {
                        type: "complete",
                        status,
                      }),
                    ),
                    Effect.catchTag("RelayClientInstallError", (error) =>
                      Queue.fail(
                        queue,
                        new RelayClientInstallFailedError({
                          reason: error.reason,
                          message: error.message,
                        }),
                      ),
                    ),
                    Effect.andThen(Queue.end(queue)),
                    Effect.forkScoped,
                  ),
            ),
            { "rpc.aggregate": "cloud" },
          ),
        [WS_METHODS.sourceControlLookupRepository]: (input) =>
          observeRpcEffect(
            WS_METHODS.sourceControlLookupRepository,
            sourceControlRepositories.lookupRepository(input),
            {
              "rpc.aggregate": "source-control",
            },
          ),
        [WS_METHODS.sourceControlCloneRepository]: (input) =>
          observeRpcEffect(
            WS_METHODS.sourceControlCloneRepository,
            sourceControlRepositories.cloneRepository(input),
            {
              "rpc.aggregate": "source-control",
            },
          ),
        [WS_METHODS.sourceControlPublishRepository]: (input) =>
          observeRpcEffect(
            WS_METHODS.sourceControlPublishRepository,
            sourceControlRepositories
              .publishRepository(input)
              .pipe(Effect.tap(() => refreshGitStatus(input.cwd))),
            {
              "rpc.aggregate": "source-control",
            },
          ),
        [WS_METHODS.projectsSearchEntries]: (input) =>
          observeRpcEffect(
            WS_METHODS.projectsSearchEntries,
            workspaceEntries.search(input).pipe(
              Effect.mapError(
                (cause) =>
                  new ProjectSearchEntriesError({
                    cwd: input.cwd,
                    queryLength: input.query.length,
                    limit: input.limit,
                    ...projectEntriesFailureContext(cause),
                    cause,
                  }),
              ),
            ),
            { "rpc.aggregate": "workspace" },
          ),
        [WS_METHODS.projectsListSkills]: (input) =>
          observeRpcEffect(
            WS_METHODS.projectsListSkills,
            listWorkspaceClaudeSkills(workspacePaths, input.cwd).pipe(
              Effect.map((skills) => ({ skills })),
            ),
            { "rpc.aggregate": "workspace" },
          ),
        [WS_METHODS.projectsListEntries]: (input) =>
          observeRpcEffect(
            WS_METHODS.projectsListEntries,
            workspaceEntries.list(input).pipe(
              Effect.mapError(
                (cause) =>
                  new ProjectListEntriesError({
                    ...input,
                    ...projectEntriesFailureContext(cause),
                    cause,
                  }),
              ),
            ),
            { "rpc.aggregate": "workspace" },
          ),
        [WS_METHODS.projectsReadFile]: (input) =>
          observeRpcEffect(
            WS_METHODS.projectsReadFile,
            workspaceFileSystem.readFile(input).pipe(
              Effect.mapError(
                (cause) =>
                  new ProjectReadFileError({
                    ...input,
                    ...projectFileFailureContext(cause),
                    cause,
                  }),
              ),
            ),
            { "rpc.aggregate": "workspace" },
          ),
        [WS_METHODS.projectsWriteFile]: (input) =>
          observeRpcEffect(
            WS_METHODS.projectsWriteFile,
            workspaceFileSystem.writeFile(input).pipe(
              Effect.mapError(
                (cause) =>
                  new ProjectWriteFileError({
                    cwd: input.cwd,
                    relativePath: input.relativePath,
                    ...projectFileFailureContext(cause),
                    cause,
                  }),
              ),
            ),
            { "rpc.aggregate": "workspace" },
          ),
        [WS_METHODS.shellOpenInEditor]: (input) =>
          observeRpcEffect(WS_METHODS.shellOpenInEditor, externalLauncher.launchEditor(input), {
            "rpc.aggregate": "workspace",
          }),
        [WS_METHODS.filesystemBrowse]: (input) =>
          observeRpcEffect(
            WS_METHODS.filesystemBrowse,
            workspaceEntries.browse(input).pipe(
              Effect.mapError(
                (cause) =>
                  new FilesystemBrowseError({
                    ...input,
                    ...filesystemBrowseFailureContext(cause),
                    cause,
                  }),
              ),
            ),
            { "rpc.aggregate": "workspace" },
          ),
        [WS_METHODS.assetsCreateUrl]: (input) =>
          observeRpcEffect(
            WS_METHODS.assetsCreateUrl,
            Effect.gen(function* () {
              if (input.resource._tag !== "workspace-file") {
                return yield* issueAssetUrl({ resource: input.resource });
              }
              const thread = yield* projectionSnapshotQuery
                .getThreadShellById(input.resource.threadId)
                .pipe(
                  Effect.mapError(
                    (cause) =>
                      new AssetWorkspaceContextResolutionError({
                        resource: input.resource,
                        cause,
                      }),
                  ),
                );
              if (Option.isNone(thread)) {
                return yield* new AssetWorkspaceContextNotFoundError({
                  resource: input.resource,
                });
              }
              const project = yield* projectionSnapshotQuery
                .getProjectShellById(thread.value.projectId)
                .pipe(
                  Effect.mapError(
                    (cause) =>
                      new AssetWorkspaceContextResolutionError({
                        resource: input.resource,
                        cause,
                      }),
                  ),
                );
              if (Option.isNone(project)) {
                return yield* new AssetWorkspaceContextNotFoundError({
                  resource: input.resource,
                });
              }
              return yield* issueAssetUrl({
                resource: input.resource,
                workspaceRoot: thread.value.worktreePath ?? project.value.workspaceRoot,
              });
            }),
            { "rpc.aggregate": "workspace" },
          ),
        [WS_METHODS.subscribeVcsStatus]: (input) =>
          observeRpcStream(
            WS_METHODS.subscribeVcsStatus,
            vcsStatusBroadcaster.streamStatus(input, {
              automaticRemoteRefreshInterval: automaticGitFetchInterval,
            }),
            {
              "rpc.aggregate": "vcs",
            },
          ),
        [WS_METHODS.vcsRefreshStatus]: (input) =>
          observeRpcEffect(
            WS_METHODS.vcsRefreshStatus,
            vcsStatusBroadcaster.refreshStatus(input.cwd),
            {
              "rpc.aggregate": "vcs",
            },
          ),
        [WS_METHODS.vcsPull]: (input) =>
          observeRpcEffect(
            WS_METHODS.vcsPull,
            gitWorkflow.pullCurrentBranch(input.cwd).pipe(
              Effect.matchCauseEffect({
                onFailure: (cause) => Effect.failCause(cause),
                onSuccess: (result) =>
                  refreshGitStatus(input.cwd).pipe(Effect.ignore({ log: true }), Effect.as(result)),
              }),
            ),
            { "rpc.aggregate": "git" },
          ),
        [WS_METHODS.gitRunStackedAction]: (input) =>
          observeRpcStream(
            WS_METHODS.gitRunStackedAction,
            Stream.callback<GitActionProgressEvent, GitManagerServiceError>((queue) =>
              gitWorkflow
                .runStackedAction(input, {
                  actionId: input.actionId,
                  progressReporter: {
                    publish: (event) => Queue.offer(queue, event).pipe(Effect.asVoid),
                  },
                })
                .pipe(
                  Effect.matchCauseEffect({
                    onFailure: (cause) => Queue.failCause(queue, cause),
                    onSuccess: () =>
                      refreshGitStatus(input.cwd).pipe(
                        Effect.andThen(Queue.end(queue).pipe(Effect.asVoid)),
                      ),
                  }),
                ),
            ),
            { "rpc.aggregate": "vcs" },
          ),
        [WS_METHODS.gitResolvePullRequest]: (input) =>
          observeRpcEffect(
            WS_METHODS.gitResolvePullRequest,
            gitWorkflow.resolvePullRequest(input),
            {
              "rpc.aggregate": "git",
            },
          ),
        [WS_METHODS.gitReviewPullRequest]: (input) =>
          observeRpcEffect(WS_METHODS.gitReviewPullRequest, gitWorkflow.reviewPullRequest(input), {
            "rpc.aggregate": "git",
          }),
        [WS_METHODS.gitPreparePullRequestThread]: (input) =>
          observeRpcEffect(
            WS_METHODS.gitPreparePullRequestThread,
            gitWorkflow
              .preparePullRequestThread(input)
              .pipe(Effect.tap(() => refreshGitStatus(input.cwd))),
            { "rpc.aggregate": "git" },
          ),
        [WS_METHODS.vcsListRefs]: (input) =>
          observeRpcEffect(WS_METHODS.vcsListRefs, gitWorkflow.listRefs(input), {
            "rpc.aggregate": "vcs",
          }),
        [WS_METHODS.vcsCreateWorktree]: (input) =>
          observeRpcEffect(
            WS_METHODS.vcsCreateWorktree,
            gitWorkflow.createWorktree(input).pipe(Effect.tap(() => refreshGitStatus(input.cwd))),
            { "rpc.aggregate": "vcs" },
          ),
        [WS_METHODS.vcsRemoveWorktree]: (input) =>
          observeRpcEffect(
            WS_METHODS.vcsRemoveWorktree,
            gitWorkflow.removeWorktree(input).pipe(Effect.tap(() => refreshGitStatus(input.cwd))),
            { "rpc.aggregate": "vcs" },
          ),
        [WS_METHODS.vcsCreateRef]: (input) =>
          observeRpcEffect(
            WS_METHODS.vcsCreateRef,
            gitWorkflow.createRef(input).pipe(Effect.tap(() => refreshGitStatus(input.cwd))),
            { "rpc.aggregate": "vcs" },
          ),
        [WS_METHODS.vcsSwitchRef]: (input) =>
          observeRpcEffect(
            WS_METHODS.vcsSwitchRef,
            gitWorkflow.switchRef(input).pipe(Effect.tap(() => refreshGitStatus(input.cwd))),
            { "rpc.aggregate": "vcs" },
          ),
        [WS_METHODS.vcsInit]: (input) =>
          observeRpcEffect(
            WS_METHODS.vcsInit,
            vcsProvisioning
              .initRepository(input)
              .pipe(Effect.tap(() => refreshGitStatus(input.cwd))),
            { "rpc.aggregate": "vcs" },
          ),
        [WS_METHODS.reviewGetDiffPreview]: (input) =>
          observeRpcEffect(WS_METHODS.reviewGetDiffPreview, review.getDiffPreview(input), {
            "rpc.aggregate": "review",
          }),
        [WS_METHODS.terminalOpen]: (input) =>
          observeRpcEffect(WS_METHODS.terminalOpen, terminalManager.open(input), {
            "rpc.aggregate": "terminal",
          }),
        [WS_METHODS.terminalAttach]: (input) =>
          observeRpcStream(
            WS_METHODS.terminalAttach,
            Stream.callback<TerminalAttachStreamEvent, TerminalError>((queue) =>
              Effect.acquireRelease(
                terminalManager.attachStream(input, (event) => Queue.offer(queue, event)),
                (unsubscribe) => Effect.sync(unsubscribe),
              ),
            ),
            { "rpc.aggregate": "terminal" },
          ),
        [WS_METHODS.terminalWrite]: (input) =>
          observeRpcEffect(WS_METHODS.terminalWrite, terminalManager.write(input), {
            "rpc.aggregate": "terminal",
          }),
        [WS_METHODS.terminalResize]: (input) =>
          observeRpcEffect(WS_METHODS.terminalResize, terminalManager.resize(input), {
            "rpc.aggregate": "terminal",
          }),
        [WS_METHODS.terminalClear]: (input) =>
          observeRpcEffect(WS_METHODS.terminalClear, terminalManager.clear(input), {
            "rpc.aggregate": "terminal",
          }),
        [WS_METHODS.terminalRestart]: (input) =>
          observeRpcEffect(WS_METHODS.terminalRestart, terminalManager.restart(input), {
            "rpc.aggregate": "terminal",
          }),
        [WS_METHODS.terminalClose]: (input) =>
          observeRpcEffect(WS_METHODS.terminalClose, terminalManager.close(input), {
            "rpc.aggregate": "terminal",
          }),
        [WS_METHODS.subscribeTerminalEvents]: (_input) =>
          observeRpcStream(
            WS_METHODS.subscribeTerminalEvents,
            Stream.callback<TerminalEvent>((queue) =>
              Effect.acquireRelease(
                terminalManager.subscribe((event) => Queue.offer(queue, event)),
                (unsubscribe) => Effect.sync(unsubscribe),
              ),
            ),
            { "rpc.aggregate": "terminal" },
          ),
        [WS_METHODS.subscribeCommanderRecommand]: (_input) =>
          observeRpcStream(
            WS_METHODS.subscribeCommanderRecommand,
            Stream.callback<CommanderRecommandEvent>((queue) =>
              Effect.acquireRelease(
                Effect.sync(() =>
                  CommanderRecommand.subscribeCommanderRecommand((event) => {
                    Effect.runFork(Queue.offer(queue, event));
                  }),
                ),
                (unsubscribe) => Effect.sync(unsubscribe),
              ),
            ),
            { "rpc.aggregate": "commander" },
          ),
        [WS_METHODS.subscribeTerminalMetadata]: (_input) =>
          observeRpcStream(
            WS_METHODS.subscribeTerminalMetadata,
            Stream.callback<TerminalMetadataStreamEvent>((queue) =>
              Effect.acquireRelease(
                terminalManager.subscribeMetadata((event) => Queue.offer(queue, event)),
                (unsubscribe) => Effect.sync(unsubscribe),
              ),
            ),
            { "rpc.aggregate": "terminal" },
          ),
        [WS_METHODS.previewOpen]: (input) =>
          observeRpcEffect(WS_METHODS.previewOpen, previewManager.open(input), {
            "rpc.aggregate": "preview",
          }),
        [WS_METHODS.previewNavigate]: (input) =>
          observeRpcEffect(WS_METHODS.previewNavigate, previewManager.navigate(input), {
            "rpc.aggregate": "preview",
          }),
        [WS_METHODS.previewResize]: (input) =>
          observeRpcEffect(WS_METHODS.previewResize, previewManager.resize(input), {
            "rpc.aggregate": "preview",
          }),
        [WS_METHODS.previewRefresh]: (input) =>
          observeRpcEffect(WS_METHODS.previewRefresh, previewManager.refresh(input), {
            "rpc.aggregate": "preview",
          }),
        [WS_METHODS.previewClose]: (input) =>
          observeRpcEffect(WS_METHODS.previewClose, previewManager.close(input), {
            "rpc.aggregate": "preview",
          }),
        [WS_METHODS.previewList]: (input) =>
          observeRpcEffect(WS_METHODS.previewList, previewManager.list(input), {
            "rpc.aggregate": "preview",
          }),
        [WS_METHODS.previewReportStatus]: (input) =>
          observeRpcEffect(WS_METHODS.previewReportStatus, previewManager.reportStatus(input), {
            "rpc.aggregate": "preview",
          }),
        [WS_METHODS.previewAutomationConnect]: (input) =>
          observeRpcStreamEffect(
            WS_METHODS.previewAutomationConnect,
            previewAutomationBroker.connect(input),
            { "rpc.aggregate": "preview-automation" },
          ),
        [WS_METHODS.previewAutomationRespond]: (input) =>
          observeRpcEffect(
            WS_METHODS.previewAutomationRespond,
            previewAutomationBroker.respond(input),
            { "rpc.aggregate": "preview-automation" },
          ),
        [WS_METHODS.previewAutomationFocusHost]: (input) =>
          observeRpcEffect(
            WS_METHODS.previewAutomationFocusHost,
            previewAutomationBroker.focusHost(input),
            { "rpc.aggregate": "preview-automation" },
          ),
        [WS_METHODS.subscribePreviewEvents]: (_input) =>
          observeRpcStream(WS_METHODS.subscribePreviewEvents, previewManager.events, {
            "rpc.aggregate": "preview",
          }),
        [WS_METHODS.subscribeDiscoveredLocalServers]: (_input) =>
          observeRpcStream(
            WS_METHODS.subscribeDiscoveredLocalServers,
            Stream.callback<DiscoveredLocalServerList>((queue) =>
              Effect.gen(function* () {
                yield* portDiscovery.retain;
                const initial = yield* portDiscovery.scan();
                const initialScannedAt = DateTime.formatIso(yield* DateTime.now);
                yield* Queue.offer(queue, {
                  servers: initial,
                  scannedAt: initialScannedAt,
                });
                yield* portDiscovery.subscribe((servers) =>
                  Effect.gen(function* () {
                    const scannedAt = DateTime.formatIso(yield* DateTime.now);
                    yield* Queue.offer(queue, { servers, scannedAt });
                  }),
                );
              }),
            ),
            { "rpc.aggregate": "preview" },
          ),
        [WS_METHODS.subscribeServerConfig]: (_input) =>
          observeRpcStreamEffect(
            WS_METHODS.subscribeServerConfig,
            Effect.gen(function* () {
              const keybindingsUpdates = keybindings.streamChanges.pipe(
                Stream.map((event) => ({
                  version: 1 as const,
                  type: "keybindingsUpdated" as const,
                  payload: {
                    keybindings: event.keybindings,
                    issues: event.issues,
                  },
                })),
              );
              const providerStatuses = providerRegistry.streamChanges.pipe(
                Stream.map((providers) => ({
                  version: 1 as const,
                  type: "providerStatuses" as const,
                  payload: { providers },
                })),
                Stream.debounce(Duration.millis(PROVIDER_STATUS_DEBOUNCE_MS)),
              );
              const settingsUpdates = serverSettings.streamChanges.pipe(
                Stream.map((settings) => ServerSettings.redactServerSettingsForClient(settings)),
                Stream.map((settings) => ({
                  version: 1 as const,
                  type: "settingsUpdated" as const,
                  payload: { settings },
                })),
              );

              yield* providerRegistry
                .refresh()
                .pipe(Effect.ignoreCause({ log: true }), Effect.forkScoped);

              const liveUpdates = Stream.merge(
                keybindingsUpdates,
                Stream.merge(providerStatuses, settingsUpdates),
              );

              return Stream.concat(
                Stream.make({
                  version: 1 as const,
                  type: "snapshot" as const,
                  config: yield* loadServerConfig,
                }),
                liveUpdates,
              );
            }),
            { "rpc.aggregate": "server" },
          ),
        [WS_METHODS.subscribeServerLifecycle]: (_input) =>
          observeRpcStreamEffect(
            WS_METHODS.subscribeServerLifecycle,
            Effect.gen(function* () {
              const snapshot = yield* lifecycleEvents.snapshot;
              const snapshotEvents = Array.from(snapshot.events).toSorted(
                (left, right) => left.sequence - right.sequence,
              );
              const liveEvents = lifecycleEvents.stream.pipe(
                Stream.filter((event) => event.sequence > snapshot.sequence),
              );
              return Stream.concat(Stream.fromIterable(snapshotEvents), liveEvents);
            }),
            { "rpc.aggregate": "server" },
          ),
        [WS_METHODS.subscribeAuthAccess]: (_input) =>
          observeRpcStreamEffect(
            WS_METHODS.subscribeAuthAccess,
            Effect.gen(function* () {
              const initialSnapshot = yield* loadAuthAccessSnapshot();
              const revisionRef = yield* Ref.make(1);
              const accessChanges: Stream.Stream<
                PairingGrantStore.BootstrapCredentialChange | SessionStore.SessionCredentialChange
              > = Stream.merge(bootstrapCredentials.streamChanges, sessions.streamChanges);

              const liveEvents: Stream.Stream<AuthAccessStreamEvent> = accessChanges.pipe(
                Stream.mapEffect((change) =>
                  Ref.updateAndGet(revisionRef, (revision) => revision + 1).pipe(
                    Effect.map((revision) =>
                      toAuthAccessStreamEvent(change, revision, currentSessionId),
                    ),
                  ),
                ),
              );

              return Stream.concat(
                Stream.make({
                  version: 1 as const,
                  revision: 1,
                  type: "snapshot" as const,
                  payload: initialSnapshot,
                }),
                liveEvents,
              );
            }),
            { "rpc.aggregate": "auth" },
          ),
      });
    }),
  );

const threadHeartbeatStorageError = (operation: string) => (cause: unknown) =>
  new ThreadHeartbeatError({
    operation,
    reason: "storage",
    message: cause instanceof Error ? cause.message : String(cause),
  });

export const websocketRpcRouteLayer = Layer.unwrap(
  Effect.gen(function* () {
    const previewAutomationBroker = yield* PreviewAutomationBroker.PreviewAutomationBroker;
    return HttpRouter.add(
      "GET",
      "/ws",
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
        const sessions = yield* SessionStore.SessionStore;
        const config = yield* ServerConfig.ServerConfig;
        const session = yield* serverAuth.authenticateWebSocketUpgrade(request).pipe(
          Effect.catchIf(EnvironmentAuth.isServerAuthCredentialError, (error) =>
            failEnvironmentAuthInvalid(EnvironmentAuth.serverAuthCredentialReason(error)),
          ),
          Effect.catchIf(EnvironmentAuth.isServerAuthInternalError, (error) =>
            failEnvironmentInternal("internal_error", error),
          ),
        );
        const rpcWebSocketHttpEffect = yield* RpcServer.toHttpEffectWebsocket(WsRpcGroup, {
          disableTracing: true,
        }).pipe(
          Effect.provide(
            makeWsRpcLayer(session, previewAutomationBroker).pipe(
              Layer.provideMerge(RpcSerialization.layerJson),
              Layer.provide(ProviderMaintenanceRunner.layer),
              Layer.provideMerge(ServerConfig.layer(config)),
              Layer.provideMerge(MemoryStore.layer),
              Layer.provideMerge(WhiteboardStore.layer),
              Layer.provideMerge(DocsStore.layer),
              Layer.provideMerge(SpreadsheetStore.layer),
              Layer.provideMerge(CommanderService.layer),
              Layer.provideMerge(CommanderService.groupLayer),
              Layer.provide(
                SourceControlDiscovery.layer.pipe(
                  Layer.provide(
                    SourceControlProviderRegistry.layer.pipe(
                      Layer.provide(
                        Layer.mergeAll(
                          AzureDevOpsCli.layer,
                          BitbucketApi.layer,
                          GitHubCli.layer,
                          GitLabCli.layer,
                        ),
                      ),
                      Layer.provideMerge(GitVcsDriver.layer),
                      Layer.provide(
                        VcsDriverRegistry.layer.pipe(Layer.provide(VcsProjectConfig.layer)),
                      ),
                    ),
                  ),
                  Layer.provide(VcsProcess.layer),
                ),
              ),
            ),
          ),
        );
        return yield* Effect.acquireUseRelease(
          sessions.markConnected(session.sessionId),
          () => rpcWebSocketHttpEffect,
          () => sessions.markDisconnected(session.sessionId),
        );
      }).pipe(
        Effect.catchTags({
          EnvironmentAuthInvalidError: HttpServerRespondable.toResponse,
          EnvironmentInternalError: HttpServerRespondable.toResponse,
        }),
      ),
    );
  }),
);
