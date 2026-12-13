import * as Schema from "effect/Schema";
import * as Rpc from "effect/unstable/rpc/Rpc";
import * as RpcGroup from "effect/unstable/rpc/RpcGroup";

import { ExternalLauncherError, LaunchEditorInput } from "./editor.ts";
import {
  ThreadHeartbeatClearInput,
  ThreadHeartbeatClearResult,
  ThreadHeartbeatError,
  ThreadHeartbeatListInput,
  ThreadHeartbeatListResult,
} from "./threadHeartbeat.ts";
import {
  AuthAccessStreamError,
  AuthAccessStreamEvent,
  EnvironmentAuthorizationError,
} from "./auth.ts";
import {
  FilesystemBrowseInput,
  FilesystemBrowseResult,
  FilesystemBrowseError,
} from "./filesystem.ts";
import { AssetAccessError, AssetCreateUrlInput, AssetCreateUrlResult } from "./assets.ts";
import {
  GitActionProgressEvent,
  VcsSwitchRefInput,
  VcsSwitchRefResult,
  GitCommandError,
  VcsCreateRefInput,
  VcsCreateRefResult,
  VcsCreateWorktreeInput,
  VcsCreateWorktreeResult,
  VcsInitInput,
  VcsListRefsInput,
  VcsListRefsResult,
  GitManagerServiceError,
  GitPreparePullRequestThreadInput,
  GitPreparePullRequestThreadResult,
  GitPullRequestReviewInput,
  GitPullRequestReviewResult,
  VcsPullInput,
  GitPullRequestRefInput,
  VcsPullResult,
  VcsRemoveWorktreeInput,
  GitResolvePullRequestResult,
  GitRunStackedActionInput,
  VcsStatusInput,
  VcsStatusResult,
  VcsStatusStreamEvent,
} from "./git.ts";
import {
  ReviewDiffPreviewError,
  ReviewDiffPreviewInput,
  ReviewDiffPreviewResult,
} from "./review.ts";
import {
  ThreadSearchMessagesError,
  ThreadSearchMessagesInput,
  ThreadSearchMessagesResult,
} from "./threadSearch.ts";
import { KeybindingsConfigError } from "./keybindings.ts";
import {
  ClientOrchestrationCommand,
  ORCHESTRATION_WS_METHODS,
  OrchestrationDispatchCommandError,
  OrchestrationEnqueueAgentMessageInput,
  OrchestrationEnqueueAgentMessageResult,
  OrchestrationGetFullThreadDiffError,
  OrchestrationGetFullThreadDiffInput,
  OrchestrationGetSnapshotError,
  OrchestrationGetTurnDiffError,
  OrchestrationGetTurnDiffInput,
  OrchestrationReplayEventsError,
  OrchestrationReplayEventsInput,
  OrchestrationRpcSchemas,
} from "./orchestration.ts";
import { ProviderInstanceId } from "./providerInstance.ts";
import {
  RelayClientInstallFailedError,
  RelayClientInstallProgressEventSchema,
  RelayClientStatusSchema,
} from "./relayClient.ts";
import {
  ProjectListEntriesError,
  ProjectListEntriesInput,
  ProjectListEntriesResult,
  ProjectListSkillsInput,
  ProjectListSkillsResult,
  ProjectReadFileError,
  ProjectReadFileInput,
  ProjectReadFileResult,
  ProjectSearchEntriesError,
  ProjectSearchEntriesInput,
  ProjectSearchEntriesResult,
  ProjectWriteFileError,
  ProjectWriteFileInput,
  ProjectWriteFileResult,
} from "./project.ts";
import {
  TerminalAttachInput,
  TerminalAttachStreamEvent,
  TerminalClearInput,
  TerminalCloseInput,
  TerminalError,
  TerminalEvent,
  TerminalMetadataStreamEvent,
  TerminalOpenInput,
  TerminalResizeInput,
  TerminalRestartInput,
  TerminalSessionSnapshot,
  TerminalWriteInput,
} from "./terminal.ts";
import {
  DiscoveredLocalServerList,
  PreviewCloseInput,
  PreviewError,
  PreviewEvent,
  PreviewListInput,
  PreviewListResult,
  PreviewNavigateInput,
  PreviewOpenInput,
  PreviewRefreshInput,
  PreviewReportStatusInput,
  PreviewResizeInput,
  PreviewSessionSnapshot,
} from "./preview.ts";
import {
  PreviewAutomationError,
  PreviewAutomationHost,
  PreviewAutomationHostFocus,
  PreviewAutomationResponse,
  PreviewAutomationStreamEvent,
} from "./previewAutomation.ts";
import {
  ServerConfigStreamEvent,
  ServerConfig,
  ServerProviderUpdateError,
  ServerProviderUpdateInput,
  ServerLifecycleStreamEvent,
  ServerRemoveKeybindingInput,
  ServerRemoveKeybindingResult,
  ServerProviderUpdatedPayload,
  ServerTraceDiagnosticsResult,
  ServerProcessDiagnosticsResult,
  ServerProcessResourceHistoryInput,
  ServerProcessResourceHistoryResult,
  ServerSignalProcessInput,
  ServerSignalProcessResult,
  ServerUpsertKeybindingInput,
  ServerUpsertKeybindingResult,
} from "./server.ts";
import {
  CommanderActivityListInput,
  CommanderActivityListResult,
  CommanderDeleteInput,
  CommanderDeleteResult,
  CommanderError,
  CommanderListResult,
  CommanderMemoryReadResult,
  CommanderMemoryWriteInput,
  CommanderPromoteInput,
  CommanderRecord,
  CommanderRecommandEvent,
  CommanderRecommandResult,
  CommanderSetIconInput,
  CommanderThreadInput,
} from "./commander.ts";
import {
  CommanderGroupCreateInput,
  CommanderGroupDeleteInput,
  CommanderGroupListResult,
  CommanderGroupMembersInput,
  CommanderGroupReactInput,
  CommanderGroupReactResult,
  CommanderGroupRecord,
  CommanderGroupListMessagesInput,
  CommanderGroupListMessagesResult,
  CommanderGroupRenameInput,
  CommanderGroupSendMessageInput,
  CommanderGroupSendMessageResult,
} from "./commanderGroup.ts";
import { CommanderGroupEvent } from "./commanderGroupEvents.ts";
import {
  Memory,
  MemoryAddInput,
  MemoryDeleteInput,
  MemoryError,
  MemoryListInput,
  MemoryListResult,
  MemoryUpdateInput,
} from "./memory.ts";
import {
  SpreadsheetCreateInput,
  SpreadsheetError,
  SpreadsheetListResult,
  SpreadsheetReadInput,
  SpreadsheetSnapshot,
  SpreadsheetUpdateInput,
} from "./spreadsheet.ts";
import {
  Whiteboard,
  WhiteboardCreateInput,
  WhiteboardDeleteInput,
  WhiteboardDeleteResult,
  WhiteboardError,
  WhiteboardListResult,
  WhiteboardReadInput,
  WhiteboardUpdateInput,
} from "./whiteboard.ts";
import {
  Doc,
  DocsCreateInput,
  DocsError,
  DocsListResult,
  DocsReadInput,
  DocsUpdateInput,
} from "./docs.ts";
import {
  McpServerConnectionStatus,
  ServerSettings,
  ServerSettingsError,
  ServerSettingsPatch,
} from "./settings.ts";
import {
  SourceControlCloneRepositoryInput,
  SourceControlCloneRepositoryResult,
  SourceControlDiscoveryResult,
  SourceControlPublishRepositoryInput,
  SourceControlPublishRepositoryResult,
  SourceControlRepositoryError,
  SourceControlRepositoryInfo,
  SourceControlRepositoryLookupInput,
} from "./sourceControl.ts";
import { VcsError } from "./vcs.ts";

export const WS_METHODS = {
  // Project registry methods
  projectsList: "projects.list",
  projectsAdd: "projects.add",
  projectsRemove: "projects.remove",
  projectsListEntries: "projects.listEntries",
  projectsReadFile: "projects.readFile",
  projectsSearchEntries: "projects.searchEntries",
  projectsWriteFile: "projects.writeFile",
  projectsListSkills: "projects.listSkills",

  // Thread methods
  threadsSearchMessages: "threads.searchMessages",

  // Shell methods
  shellOpenInEditor: "shell.openInEditor",

  // Filesystem methods
  filesystemBrowse: "filesystem.browse",
  assetsCreateUrl: "assets.createUrl",

  // VCS methods
  vcsPull: "vcs.pull",
  vcsRefreshStatus: "vcs.refreshStatus",
  vcsListRefs: "vcs.listRefs",
  vcsCreateWorktree: "vcs.createWorktree",
  vcsRemoveWorktree: "vcs.removeWorktree",
  vcsCreateRef: "vcs.createRef",
  vcsSwitchRef: "vcs.switchRef",
  vcsInit: "vcs.init",

  // Git workflow methods
  gitRunStackedAction: "git.runStackedAction",
  gitResolvePullRequest: "git.resolvePullRequest",
  gitReviewPullRequest: "git.reviewPullRequest",
  gitPreparePullRequestThread: "git.preparePullRequestThread",

  // Review methods
  reviewGetDiffPreview: "review.getDiffPreview",

  // Terminal methods
  terminalOpen: "terminal.open",
  terminalAttach: "terminal.attach",
  terminalWrite: "terminal.write",
  terminalResize: "terminal.resize",
  terminalClear: "terminal.clear",
  terminalRestart: "terminal.restart",
  terminalClose: "terminal.close",

  // Preview methods
  previewOpen: "preview.open",
  previewNavigate: "preview.navigate",
  previewResize: "preview.resize",
  previewRefresh: "preview.refresh",
  previewClose: "preview.close",
  previewList: "preview.list",
  previewReportStatus: "preview.reportStatus",
  previewAutomationConnect: "previewAutomation.connect",
  previewAutomationRespond: "previewAutomation.respond",
  previewAutomationFocusHost: "previewAutomation.focusHost",

  // Server meta
  serverProbe: "server.probe",
  serverGetConfig: "server.getConfig",
  serverRefreshProviders: "server.refreshProviders",
  serverUpdateProvider: "server.updateProvider",
  serverUpsertKeybinding: "server.upsertKeybinding",
  serverRemoveKeybinding: "server.removeKeybinding",
  serverGetSettings: "server.getSettings",
  serverUpdateSettings: "server.updateSettings",
  serverCheckMcpServers: "server.checkMcpServers",
  serverDiscoverSourceControl: "server.discoverSourceControl",
  serverGetTraceDiagnostics: "server.getTraceDiagnostics",
  serverGetProcessDiagnostics: "server.getProcessDiagnostics",
  serverGetProcessResourceHistory: "server.getProcessResourceHistory",
  serverSignalProcess: "server.signalProcess",
  memoryList: "memory.list",
  memoryAdd: "memory.add",
  memoryUpdate: "memory.update",
  memoryDelete: "memory.delete",
  spreadsheetList: "spreadsheet.list",
  spreadsheetCreate: "spreadsheet.create",
  spreadsheetRead: "spreadsheet.read",
  spreadsheetUpdate: "spreadsheet.update",

  // Local whiteboard methods
  whiteboardList: "whiteboard.list",
  whiteboardCreate: "whiteboard.create",
  whiteboardRead: "whiteboard.read",
  whiteboardUpdate: "whiteboard.update",
  whiteboardDelete: "whiteboard.delete",
  // Local docs methods
  docsList: "docs.list",
  docsCreate: "docs.create",
  docsRead: "docs.read",
  docsUpdate: "docs.update",
  commanderList: "commander.list",
  commanderPromote: "commander.promote",
  commanderSetIcon: "commander.setIcon",
  commanderUncommand: "commander.uncommand",
  commanderRecommand: "commander.recommand",
  commanderDelete: "commander.delete",
  commanderMemoryRead: "commander.memory.read",
  commanderMemoryWrite: "commander.memory.write",
  commanderActivityList: "commander.activity.list",
  subscribeCommanderRecommand: "subscribeCommanderRecommand",
  threadHeartbeatList: "threadHeartbeats.list",
  threadHeartbeatClear: "threadHeartbeats.clear",

  // Cloud environment methods
  cloudGetRelayClientStatus: "cloud.getRelayClientStatus",
  cloudInstallRelayClient: "cloud.installRelayClient",

  // Source control methods
  sourceControlLookupRepository: "sourceControl.lookupRepository",
  sourceControlCloneRepository: "sourceControl.cloneRepository",
  sourceControlPublishRepository: "sourceControl.publishRepository",

  // Streaming subscriptions
  subscribeVcsStatus: "subscribeVcsStatus",
  subscribeTerminalEvents: "subscribeTerminalEvents",
  subscribeTerminalMetadata: "subscribeTerminalMetadata",
  subscribePreviewEvents: "subscribePreviewEvents",
  subscribeDiscoveredLocalServers: "subscribeDiscoveredLocalServers",
  subscribeServerConfig: "subscribeServerConfig",
  subscribeServerLifecycle: "subscribeServerLifecycle",
  subscribeAuthAccess: "subscribeAuthAccess",
  commanderGroupList: "commanderGroup.list",
  commanderGroupCreate: "commanderGroup.create",
  commanderGroupRename: "commanderGroup.rename",
  commanderGroupAddMembers: "commanderGroup.addMembers",
  commanderGroupRemoveMembers: "commanderGroup.removeMembers",
  commanderGroupDelete: "commanderGroup.delete",
  commanderGroupSendMessage: "commanderGroup.sendMessage",
  commanderGroupReact: "commanderGroup.react",
  commanderGroupListMessages: "commanderGroup.listMessages",
  subscribeCommanderGroupEvents: "subscribeCommanderGroupEvents",
} as const;

export const WsServerUpsertKeybindingRpc = Rpc.make(WS_METHODS.serverUpsertKeybinding, {
  payload: ServerUpsertKeybindingInput,
  success: ServerUpsertKeybindingResult,
  error: Schema.Union([KeybindingsConfigError, EnvironmentAuthorizationError]),
});

export const WsServerRemoveKeybindingRpc = Rpc.make(WS_METHODS.serverRemoveKeybinding, {
  payload: ServerRemoveKeybindingInput,
  success: ServerRemoveKeybindingResult,
  error: Schema.Union([KeybindingsConfigError, EnvironmentAuthorizationError]),
});

export const WsServerProbeRpc = Rpc.make(WS_METHODS.serverProbe, {
  payload: Schema.Struct({}),
  success: Schema.Struct({}),
  error: EnvironmentAuthorizationError,
});

export const WsServerGetConfigRpc = Rpc.make(WS_METHODS.serverGetConfig, {
  payload: Schema.Struct({}),
  success: ServerConfig,
  error: Schema.Union([KeybindingsConfigError, ServerSettingsError, EnvironmentAuthorizationError]),
});

export const WsServerRefreshProvidersRpc = Rpc.make(WS_METHODS.serverRefreshProviders, {
  payload: Schema.Struct({
    /**
     * When supplied, only refresh this specific provider instance. When
     * omitted, refresh all configured instances — the legacy `refresh()`
     * behaviour retained for transports that still dispatch untargeted
     * refreshes.
     */
    instanceId: Schema.optional(ProviderInstanceId),
  }),
  success: ServerProviderUpdatedPayload,
  error: EnvironmentAuthorizationError,
});

export const WsServerUpdateProviderRpc = Rpc.make(WS_METHODS.serverUpdateProvider, {
  payload: ServerProviderUpdateInput,
  success: ServerProviderUpdatedPayload,
  error: Schema.Union([ServerProviderUpdateError, EnvironmentAuthorizationError]),
});

export const WsServerGetSettingsRpc = Rpc.make(WS_METHODS.serverGetSettings, {
  payload: Schema.Struct({}),
  success: ServerSettings,
  error: Schema.Union([ServerSettingsError, EnvironmentAuthorizationError]),
});

export const WsServerUpdateSettingsRpc = Rpc.make(WS_METHODS.serverUpdateSettings, {
  payload: Schema.Struct({ patch: ServerSettingsPatch }),
  success: ServerSettings,
  error: Schema.Union([ServerSettingsError, EnvironmentAuthorizationError]),
});

export const WsServerCheckMcpServersRpc = Rpc.make(WS_METHODS.serverCheckMcpServers, {
  payload: Schema.Struct({}),
  success: Schema.Array(McpServerConnectionStatus),
  error: Schema.Union([ServerSettingsError, EnvironmentAuthorizationError]),
});

export const WsServerDiscoverSourceControlRpc = Rpc.make(WS_METHODS.serverDiscoverSourceControl, {
  payload: Schema.Struct({}),
  success: SourceControlDiscoveryResult,
  error: EnvironmentAuthorizationError,
});

export const WsServerGetTraceDiagnosticsRpc = Rpc.make(WS_METHODS.serverGetTraceDiagnostics, {
  payload: Schema.Struct({}),
  success: ServerTraceDiagnosticsResult,
  error: EnvironmentAuthorizationError,
});

export const WsServerGetProcessDiagnosticsRpc = Rpc.make(WS_METHODS.serverGetProcessDiagnostics, {
  payload: Schema.Struct({}),
  success: ServerProcessDiagnosticsResult,
  error: EnvironmentAuthorizationError,
});

export const WsServerGetProcessResourceHistoryRpc = Rpc.make(
  WS_METHODS.serverGetProcessResourceHistory,
  {
    payload: ServerProcessResourceHistoryInput,
    success: ServerProcessResourceHistoryResult,
    error: EnvironmentAuthorizationError,
  },
);

export const WsServerSignalProcessRpc = Rpc.make(WS_METHODS.serverSignalProcess, {
  payload: ServerSignalProcessInput,
  success: ServerSignalProcessResult,
  error: EnvironmentAuthorizationError,
});

export const WsSpreadsheetListRpc = Rpc.make(WS_METHODS.spreadsheetList, {
  payload: Schema.Struct({}),
  success: SpreadsheetListResult,
  error: Schema.Union([SpreadsheetError, EnvironmentAuthorizationError]),
});

export const WsSpreadsheetCreateRpc = Rpc.make(WS_METHODS.spreadsheetCreate, {
  payload: SpreadsheetCreateInput,
  success: SpreadsheetSnapshot,
  error: Schema.Union([SpreadsheetError, EnvironmentAuthorizationError]),
});

export const WsSpreadsheetReadRpc = Rpc.make(WS_METHODS.spreadsheetRead, {
  payload: SpreadsheetReadInput,
  success: SpreadsheetSnapshot,
  error: Schema.Union([SpreadsheetError, EnvironmentAuthorizationError]),
});

export const WsSpreadsheetUpdateRpc = Rpc.make(WS_METHODS.spreadsheetUpdate, {
  payload: SpreadsheetUpdateInput,
  success: SpreadsheetSnapshot,
  error: Schema.Union([SpreadsheetError, EnvironmentAuthorizationError]),
});

export const WsMemoryListRpc = Rpc.make(WS_METHODS.memoryList, {
  payload: MemoryListInput,
  success: MemoryListResult,
  error: Schema.Union([MemoryError, EnvironmentAuthorizationError]),
});

export const WsMemoryAddRpc = Rpc.make(WS_METHODS.memoryAdd, {
  payload: MemoryAddInput,
  success: Memory,
  error: Schema.Union([MemoryError, EnvironmentAuthorizationError]),
});

export const WsMemoryUpdateRpc = Rpc.make(WS_METHODS.memoryUpdate, {
  payload: MemoryUpdateInput,
  success: Memory,
  error: Schema.Union([MemoryError, EnvironmentAuthorizationError]),
});

export const WsMemoryDeleteRpc = Rpc.make(WS_METHODS.memoryDelete, {
  payload: MemoryDeleteInput,
  success: Schema.Struct({ deleted: Schema.Boolean }),
  error: Schema.Union([MemoryError, EnvironmentAuthorizationError]),
});

export const WsWhiteboardListRpc = Rpc.make(WS_METHODS.whiteboardList, {
  payload: Schema.Struct({}),
  success: WhiteboardListResult,
  error: Schema.Union([WhiteboardError, EnvironmentAuthorizationError]),
});

export const WsWhiteboardCreateRpc = Rpc.make(WS_METHODS.whiteboardCreate, {
  payload: WhiteboardCreateInput,
  success: Whiteboard,
  error: Schema.Union([WhiteboardError, EnvironmentAuthorizationError]),
});

export const WsWhiteboardReadRpc = Rpc.make(WS_METHODS.whiteboardRead, {
  payload: WhiteboardReadInput,
  success: Whiteboard,
  error: Schema.Union([WhiteboardError, EnvironmentAuthorizationError]),
});

export const WsWhiteboardUpdateRpc = Rpc.make(WS_METHODS.whiteboardUpdate, {
  payload: WhiteboardUpdateInput,
  success: Whiteboard,
  error: Schema.Union([WhiteboardError, EnvironmentAuthorizationError]),
});

export const WsWhiteboardDeleteRpc = Rpc.make(WS_METHODS.whiteboardDelete, {
  payload: WhiteboardDeleteInput,
  success: WhiteboardDeleteResult,
  error: Schema.Union([WhiteboardError, EnvironmentAuthorizationError]),
});

export const WsDocsListRpc = Rpc.make(WS_METHODS.docsList, {
  payload: Schema.Struct({}),
  success: DocsListResult,
  error: Schema.Union([DocsError, EnvironmentAuthorizationError]),
});

export const WsDocsCreateRpc = Rpc.make(WS_METHODS.docsCreate, {
  payload: DocsCreateInput,
  success: Doc,
  error: Schema.Union([DocsError, EnvironmentAuthorizationError]),
});

export const WsDocsReadRpc = Rpc.make(WS_METHODS.docsRead, {
  payload: DocsReadInput,
  success: Doc,
  error: Schema.Union([DocsError, EnvironmentAuthorizationError]),
});

export const WsDocsUpdateRpc = Rpc.make(WS_METHODS.docsUpdate, {
  payload: DocsUpdateInput,
  success: Doc,
  error: Schema.Union([DocsError, EnvironmentAuthorizationError]),
});

const CommanderRpcError = Schema.Union([CommanderError, EnvironmentAuthorizationError]);

export const WsCommanderListRpc = Rpc.make(WS_METHODS.commanderList, {
  payload: Schema.Struct({}),
  success: CommanderListResult,
  error: CommanderRpcError,
});

export const WsCommanderPromoteRpc = Rpc.make(WS_METHODS.commanderPromote, {
  payload: CommanderPromoteInput,
  success: CommanderRecord,
  error: CommanderRpcError,
});

export const WsCommanderSetIconRpc = Rpc.make(WS_METHODS.commanderSetIcon, {
  payload: CommanderSetIconInput,
  success: CommanderRecord,
  error: CommanderRpcError,
});

export const WsCommanderUncommandRpc = Rpc.make(WS_METHODS.commanderUncommand, {
  payload: CommanderThreadInput,
  success: CommanderRecord,
  error: CommanderRpcError,
});

export const WsCommanderDeleteRpc = Rpc.make(WS_METHODS.commanderDelete, {
  payload: CommanderDeleteInput,
  success: CommanderDeleteResult,
  error: CommanderRpcError,
});

export const WsCommanderMemoryReadRpc = Rpc.make(WS_METHODS.commanderMemoryRead, {
  payload: CommanderThreadInput,
  success: CommanderMemoryReadResult,
  error: CommanderRpcError,
});

export const WsCommanderMemoryWriteRpc = Rpc.make(WS_METHODS.commanderMemoryWrite, {
  payload: CommanderMemoryWriteInput,
  success: CommanderMemoryReadResult,
  error: CommanderRpcError,
});

export const WsCommanderActivityListRpc = Rpc.make(WS_METHODS.commanderActivityList, {
  payload: CommanderActivityListInput,
  success: CommanderActivityListResult,
  error: CommanderRpcError,
});

export const WsCommanderRecommandRpc = Rpc.make(WS_METHODS.commanderRecommand, {
  payload: CommanderThreadInput,
  success: CommanderRecommandResult,
  error: CommanderRpcError,
});

export const WsSubscribeCommanderRecommandRpc = Rpc.make(WS_METHODS.subscribeCommanderRecommand, {
  payload: Schema.Struct({}),
  success: CommanderRecommandEvent,
  error: CommanderRpcError,
  stream: true,
});

const ThreadHeartbeatRpcError = Schema.Union([ThreadHeartbeatError, EnvironmentAuthorizationError]);

export const WsThreadHeartbeatListRpc = Rpc.make(WS_METHODS.threadHeartbeatList, {
  payload: ThreadHeartbeatListInput,
  success: ThreadHeartbeatListResult,
  error: ThreadHeartbeatRpcError,
});

export const WsThreadHeartbeatClearRpc = Rpc.make(WS_METHODS.threadHeartbeatClear, {
  payload: ThreadHeartbeatClearInput,
  success: ThreadHeartbeatClearResult,
  error: ThreadHeartbeatRpcError,
});

export const WsCloudGetRelayClientStatusRpc = Rpc.make(WS_METHODS.cloudGetRelayClientStatus, {
  payload: Schema.Struct({}),
  success: RelayClientStatusSchema,
  error: EnvironmentAuthorizationError,
});

export const WsCloudInstallRelayClientRpc = Rpc.make(WS_METHODS.cloudInstallRelayClient, {
  payload: Schema.Struct({}),
  success: RelayClientInstallProgressEventSchema,
  error: Schema.Union([RelayClientInstallFailedError, EnvironmentAuthorizationError]),
  stream: true,
});

export const WsSourceControlLookupRepositoryRpc = Rpc.make(
  WS_METHODS.sourceControlLookupRepository,
  {
    payload: SourceControlRepositoryLookupInput,
    success: SourceControlRepositoryInfo,
    error: Schema.Union([SourceControlRepositoryError, EnvironmentAuthorizationError]),
  },
);

export const WsSourceControlCloneRepositoryRpc = Rpc.make(WS_METHODS.sourceControlCloneRepository, {
  payload: SourceControlCloneRepositoryInput,
  success: SourceControlCloneRepositoryResult,
  error: Schema.Union([SourceControlRepositoryError, EnvironmentAuthorizationError]),
});

export const WsSourceControlPublishRepositoryRpc = Rpc.make(
  WS_METHODS.sourceControlPublishRepository,
  {
    payload: SourceControlPublishRepositoryInput,
    success: SourceControlPublishRepositoryResult,
    error: Schema.Union([SourceControlRepositoryError, EnvironmentAuthorizationError]),
  },
);

// Commander groups. Errors reuse CommanderError (operation, reason, message).
const CommanderGroupRpcError = Schema.Union([CommanderError, EnvironmentAuthorizationError]);

export const WsCommanderGroupListRpc = Rpc.make(WS_METHODS.commanderGroupList, {
  payload: Schema.Struct({}),
  success: CommanderGroupListResult,
  error: CommanderGroupRpcError,
});

export const WsCommanderGroupCreateRpc = Rpc.make(WS_METHODS.commanderGroupCreate, {
  payload: CommanderGroupCreateInput,
  success: CommanderGroupRecord,
  error: CommanderGroupRpcError,
});

export const WsCommanderGroupRenameRpc = Rpc.make(WS_METHODS.commanderGroupRename, {
  payload: CommanderGroupRenameInput,
  success: CommanderGroupRecord,
  error: CommanderGroupRpcError,
});

export const WsCommanderGroupAddMembersRpc = Rpc.make(WS_METHODS.commanderGroupAddMembers, {
  payload: CommanderGroupMembersInput,
  success: CommanderGroupRecord,
  error: CommanderGroupRpcError,
});

export const WsCommanderGroupRemoveMembersRpc = Rpc.make(WS_METHODS.commanderGroupRemoveMembers, {
  payload: CommanderGroupMembersInput,
  success: CommanderGroupRecord,
  error: CommanderGroupRpcError,
});

export const WsCommanderGroupDeleteRpc = Rpc.make(WS_METHODS.commanderGroupDelete, {
  payload: CommanderGroupDeleteInput,
  success: Schema.Struct({ deleted: Schema.Boolean }),
  error: CommanderGroupRpcError,
});

export const WsCommanderGroupSendMessageRpc = Rpc.make(WS_METHODS.commanderGroupSendMessage, {
  payload: CommanderGroupSendMessageInput,
  success: CommanderGroupSendMessageResult,
  error: CommanderGroupRpcError,
});

export const WsCommanderGroupReactRpc = Rpc.make(WS_METHODS.commanderGroupReact, {
  payload: CommanderGroupReactInput,
  success: CommanderGroupReactResult,
  error: CommanderGroupRpcError,
});

export const WsCommanderGroupListMessagesRpc = Rpc.make(WS_METHODS.commanderGroupListMessages, {
  payload: CommanderGroupListMessagesInput,
  success: CommanderGroupListMessagesResult,
  error: CommanderGroupRpcError,
});

/** Push channel: every new group message and reaction, across all groups. Filter by `groupId`. */
export const WsSubscribeCommanderGroupEventsRpc = Rpc.make(
  WS_METHODS.subscribeCommanderGroupEvents,
  {
    payload: Schema.Struct({}),
    success: CommanderGroupEvent,
    error: CommanderGroupRpcError,
    stream: true,
  },
);

export const WsProjectsSearchEntriesRpc = Rpc.make(WS_METHODS.projectsSearchEntries, {
  payload: ProjectSearchEntriesInput,
  success: ProjectSearchEntriesResult,
  error: Schema.Union([ProjectSearchEntriesError, EnvironmentAuthorizationError]),
});

export const WsProjectsListEntriesRpc = Rpc.make(WS_METHODS.projectsListEntries, {
  payload: ProjectListEntriesInput,
  success: ProjectListEntriesResult,
  error: Schema.Union([ProjectListEntriesError, EnvironmentAuthorizationError]),
});

export const WsProjectsListSkillsRpc = Rpc.make(WS_METHODS.projectsListSkills, {
  payload: ProjectListSkillsInput,
  success: ProjectListSkillsResult,
  error: EnvironmentAuthorizationError,
});

export const WsProjectsReadFileRpc = Rpc.make(WS_METHODS.projectsReadFile, {
  payload: ProjectReadFileInput,
  success: ProjectReadFileResult,
  error: Schema.Union([ProjectReadFileError, EnvironmentAuthorizationError]),
});

export const WsProjectsWriteFileRpc = Rpc.make(WS_METHODS.projectsWriteFile, {
  payload: ProjectWriteFileInput,
  success: ProjectWriteFileResult,
  error: Schema.Union([ProjectWriteFileError, EnvironmentAuthorizationError]),
});

export const WsShellOpenInEditorRpc = Rpc.make(WS_METHODS.shellOpenInEditor, {
  payload: LaunchEditorInput,
  error: Schema.Union([ExternalLauncherError, EnvironmentAuthorizationError]),
});

export const WsFilesystemBrowseRpc = Rpc.make(WS_METHODS.filesystemBrowse, {
  payload: FilesystemBrowseInput,
  success: FilesystemBrowseResult,
  error: Schema.Union([FilesystemBrowseError, EnvironmentAuthorizationError]),
});

export const WsAssetsCreateUrlRpc = Rpc.make(WS_METHODS.assetsCreateUrl, {
  payload: AssetCreateUrlInput,
  success: AssetCreateUrlResult,
  error: Schema.Union([AssetAccessError, EnvironmentAuthorizationError]),
});

export const WsSubscribeVcsStatusRpc = Rpc.make(WS_METHODS.subscribeVcsStatus, {
  payload: VcsStatusInput,
  success: VcsStatusStreamEvent,
  error: Schema.Union([GitManagerServiceError, EnvironmentAuthorizationError]),
  stream: true,
});

export const WsVcsPullRpc = Rpc.make(WS_METHODS.vcsPull, {
  payload: VcsPullInput,
  success: VcsPullResult,
  error: Schema.Union([GitCommandError, EnvironmentAuthorizationError]),
});

export const WsVcsRefreshStatusRpc = Rpc.make(WS_METHODS.vcsRefreshStatus, {
  payload: VcsStatusInput,
  success: VcsStatusResult,
  error: Schema.Union([GitManagerServiceError, EnvironmentAuthorizationError]),
});

export const WsGitRunStackedActionRpc = Rpc.make(WS_METHODS.gitRunStackedAction, {
  payload: GitRunStackedActionInput,
  success: GitActionProgressEvent,
  error: Schema.Union([GitManagerServiceError, EnvironmentAuthorizationError]),
  stream: true,
});

export const WsGitResolvePullRequestRpc = Rpc.make(WS_METHODS.gitResolvePullRequest, {
  payload: GitPullRequestRefInput,
  success: GitResolvePullRequestResult,
  error: Schema.Union([GitManagerServiceError, EnvironmentAuthorizationError]),
});

export const WsGitReviewPullRequestRpc = Rpc.make(WS_METHODS.gitReviewPullRequest, {
  payload: GitPullRequestReviewInput,
  success: GitPullRequestReviewResult,
  error: Schema.Union([GitManagerServiceError, EnvironmentAuthorizationError]),
});

export const WsGitPreparePullRequestThreadRpc = Rpc.make(WS_METHODS.gitPreparePullRequestThread, {
  payload: GitPreparePullRequestThreadInput,
  success: GitPreparePullRequestThreadResult,
  error: Schema.Union([GitManagerServiceError, EnvironmentAuthorizationError]),
});

export const WsVcsListRefsRpc = Rpc.make(WS_METHODS.vcsListRefs, {
  payload: VcsListRefsInput,
  success: VcsListRefsResult,
  error: Schema.Union([GitCommandError, EnvironmentAuthorizationError]),
});

export const WsVcsCreateWorktreeRpc = Rpc.make(WS_METHODS.vcsCreateWorktree, {
  payload: VcsCreateWorktreeInput,
  success: VcsCreateWorktreeResult,
  error: Schema.Union([GitCommandError, EnvironmentAuthorizationError]),
});

export const WsVcsRemoveWorktreeRpc = Rpc.make(WS_METHODS.vcsRemoveWorktree, {
  payload: VcsRemoveWorktreeInput,
  error: Schema.Union([GitCommandError, EnvironmentAuthorizationError]),
});

export const WsVcsCreateRefRpc = Rpc.make(WS_METHODS.vcsCreateRef, {
  payload: VcsCreateRefInput,
  success: VcsCreateRefResult,
  error: Schema.Union([GitCommandError, EnvironmentAuthorizationError]),
});

export const WsVcsSwitchRefRpc = Rpc.make(WS_METHODS.vcsSwitchRef, {
  payload: VcsSwitchRefInput,
  success: VcsSwitchRefResult,
  error: Schema.Union([GitCommandError, EnvironmentAuthorizationError]),
});

export const WsVcsInitRpc = Rpc.make(WS_METHODS.vcsInit, {
  payload: VcsInitInput,
  error: Schema.Union([VcsError, EnvironmentAuthorizationError]),
});

/**
 * Ephemeral live diff preview for compact/mobile surfaces.
 * Not the persisted T3 Review model. Future review sessions should use
 * review.open* + review.getSnapshot.
 */
export const WsReviewGetDiffPreviewRpc = Rpc.make(WS_METHODS.reviewGetDiffPreview, {
  payload: ReviewDiffPreviewInput,
  success: ReviewDiffPreviewResult,
  error: Schema.Union([ReviewDiffPreviewError, EnvironmentAuthorizationError]),
});

export const WsTerminalOpenRpc = Rpc.make(WS_METHODS.terminalOpen, {
  payload: TerminalOpenInput,
  success: TerminalSessionSnapshot,
  error: Schema.Union([TerminalError, EnvironmentAuthorizationError]),
});

export const WsTerminalAttachRpc = Rpc.make(WS_METHODS.terminalAttach, {
  payload: TerminalAttachInput,
  success: TerminalAttachStreamEvent,
  error: Schema.Union([TerminalError, EnvironmentAuthorizationError]),
  stream: true,
});

export const WsTerminalWriteRpc = Rpc.make(WS_METHODS.terminalWrite, {
  payload: TerminalWriteInput,
  error: Schema.Union([TerminalError, EnvironmentAuthorizationError]),
});

export const WsTerminalResizeRpc = Rpc.make(WS_METHODS.terminalResize, {
  payload: TerminalResizeInput,
  error: Schema.Union([TerminalError, EnvironmentAuthorizationError]),
});

export const WsTerminalClearRpc = Rpc.make(WS_METHODS.terminalClear, {
  payload: TerminalClearInput,
  error: Schema.Union([TerminalError, EnvironmentAuthorizationError]),
});

export const WsTerminalRestartRpc = Rpc.make(WS_METHODS.terminalRestart, {
  payload: TerminalRestartInput,
  success: TerminalSessionSnapshot,
  error: Schema.Union([TerminalError, EnvironmentAuthorizationError]),
});

export const WsTerminalCloseRpc = Rpc.make(WS_METHODS.terminalClose, {
  payload: TerminalCloseInput,
  error: Schema.Union([TerminalError, EnvironmentAuthorizationError]),
});

export const WsPreviewOpenRpc = Rpc.make(WS_METHODS.previewOpen, {
  payload: PreviewOpenInput,
  success: PreviewSessionSnapshot,
  error: Schema.Union([PreviewError, EnvironmentAuthorizationError]),
});

export const WsPreviewNavigateRpc = Rpc.make(WS_METHODS.previewNavigate, {
  payload: PreviewNavigateInput,
  success: PreviewSessionSnapshot,
  error: Schema.Union([PreviewError, EnvironmentAuthorizationError]),
});

export const WsPreviewResizeRpc = Rpc.make(WS_METHODS.previewResize, {
  payload: PreviewResizeInput,
  success: PreviewSessionSnapshot,
  error: Schema.Union([PreviewError, EnvironmentAuthorizationError]),
});

export const WsPreviewRefreshRpc = Rpc.make(WS_METHODS.previewRefresh, {
  payload: PreviewRefreshInput,
  error: Schema.Union([PreviewError, EnvironmentAuthorizationError]),
});

export const WsPreviewCloseRpc = Rpc.make(WS_METHODS.previewClose, {
  payload: PreviewCloseInput,
  error: Schema.Union([PreviewError, EnvironmentAuthorizationError]),
});

export const WsPreviewListRpc = Rpc.make(WS_METHODS.previewList, {
  payload: PreviewListInput,
  success: PreviewListResult,
  error: EnvironmentAuthorizationError,
});

export const WsPreviewReportStatusRpc = Rpc.make(WS_METHODS.previewReportStatus, {
  payload: PreviewReportStatusInput,
  error: Schema.Union([PreviewError, EnvironmentAuthorizationError]),
});

export const WsPreviewAutomationConnectRpc = Rpc.make(WS_METHODS.previewAutomationConnect, {
  payload: PreviewAutomationHost,
  success: PreviewAutomationStreamEvent,
  error: Schema.Union([PreviewAutomationError, EnvironmentAuthorizationError]),
  stream: true,
});

export const WsPreviewAutomationRespondRpc = Rpc.make(WS_METHODS.previewAutomationRespond, {
  payload: PreviewAutomationResponse,
  error: Schema.Union([PreviewAutomationError, EnvironmentAuthorizationError]),
});

export const WsPreviewAutomationFocusHostRpc = Rpc.make(WS_METHODS.previewAutomationFocusHost, {
  payload: PreviewAutomationHostFocus,
  error: EnvironmentAuthorizationError,
});

export const WsSubscribePreviewEventsRpc = Rpc.make(WS_METHODS.subscribePreviewEvents, {
  payload: Schema.Struct({}),
  success: PreviewEvent,
  error: EnvironmentAuthorizationError,
  stream: true,
});

export const WsSubscribeDiscoveredLocalServersRpc = Rpc.make(
  WS_METHODS.subscribeDiscoveredLocalServers,
  {
    payload: Schema.Struct({}),
    success: DiscoveredLocalServerList,
    error: EnvironmentAuthorizationError,
    stream: true,
  },
);

export const WsOrchestrationDispatchCommandRpc = Rpc.make(
  ORCHESTRATION_WS_METHODS.dispatchCommand,
  {
    payload: ClientOrchestrationCommand,
    success: OrchestrationRpcSchemas.dispatchCommand.output,
    error: Schema.Union([OrchestrationDispatchCommandError, EnvironmentAuthorizationError]),
  },
);

export const WsOrchestrationEnqueueAgentMessageRpc = Rpc.make(
  ORCHESTRATION_WS_METHODS.enqueueAgentMessage,
  {
    payload: OrchestrationEnqueueAgentMessageInput,
    success: OrchestrationEnqueueAgentMessageResult,
    error: Schema.Union([OrchestrationDispatchCommandError, EnvironmentAuthorizationError]),
  },
);

export const WsOrchestrationGetTurnDiffRpc = Rpc.make(ORCHESTRATION_WS_METHODS.getTurnDiff, {
  payload: OrchestrationGetTurnDiffInput,
  success: OrchestrationRpcSchemas.getTurnDiff.output,
  error: Schema.Union([OrchestrationGetTurnDiffError, EnvironmentAuthorizationError]),
});

export const WsOrchestrationGetFullThreadDiffRpc = Rpc.make(
  ORCHESTRATION_WS_METHODS.getFullThreadDiff,
  {
    payload: OrchestrationGetFullThreadDiffInput,
    success: OrchestrationRpcSchemas.getFullThreadDiff.output,
    error: Schema.Union([OrchestrationGetFullThreadDiffError, EnvironmentAuthorizationError]),
  },
);

export const WsOrchestrationReplayEventsRpc = Rpc.make(ORCHESTRATION_WS_METHODS.replayEvents, {
  payload: OrchestrationReplayEventsInput,
  success: OrchestrationRpcSchemas.replayEvents.output,
  error: Schema.Union([OrchestrationReplayEventsError, EnvironmentAuthorizationError]),
});

export const WsThreadsSearchMessagesRpc = Rpc.make(WS_METHODS.threadsSearchMessages, {
  payload: ThreadSearchMessagesInput,
  success: ThreadSearchMessagesResult,
  error: Schema.Union([ThreadSearchMessagesError, EnvironmentAuthorizationError]),
});

export const WsOrchestrationGetArchivedShellSnapshotRpc = Rpc.make(
  ORCHESTRATION_WS_METHODS.getArchivedShellSnapshot,
  {
    payload: OrchestrationRpcSchemas.getArchivedShellSnapshot.input,
    success: OrchestrationRpcSchemas.getArchivedShellSnapshot.output,
    error: Schema.Union([OrchestrationGetSnapshotError, EnvironmentAuthorizationError]),
  },
);

export const WsOrchestrationSubscribeShellRpc = Rpc.make(ORCHESTRATION_WS_METHODS.subscribeShell, {
  payload: OrchestrationRpcSchemas.subscribeShell.input,
  success: OrchestrationRpcSchemas.subscribeShell.output,
  error: Schema.Union([OrchestrationGetSnapshotError, EnvironmentAuthorizationError]),
  stream: true,
});

export const WsOrchestrationSubscribeThreadRpc = Rpc.make(
  ORCHESTRATION_WS_METHODS.subscribeThread,
  {
    payload: OrchestrationRpcSchemas.subscribeThread.input,
    success: OrchestrationRpcSchemas.subscribeThread.output,
    error: Schema.Union([OrchestrationGetSnapshotError, EnvironmentAuthorizationError]),
    stream: true,
  },
);

export const WsSubscribeTerminalEventsRpc = Rpc.make(WS_METHODS.subscribeTerminalEvents, {
  payload: Schema.Struct({}),
  success: TerminalEvent,
  error: EnvironmentAuthorizationError,
  stream: true,
});

export const WsSubscribeTerminalMetadataRpc = Rpc.make(WS_METHODS.subscribeTerminalMetadata, {
  payload: Schema.Struct({}),
  success: TerminalMetadataStreamEvent,
  error: EnvironmentAuthorizationError,
  stream: true,
});

export const WsSubscribeServerConfigRpc = Rpc.make(WS_METHODS.subscribeServerConfig, {
  payload: Schema.Struct({}),
  success: ServerConfigStreamEvent,
  error: Schema.Union([KeybindingsConfigError, ServerSettingsError, EnvironmentAuthorizationError]),
  stream: true,
});

export const WsSubscribeServerLifecycleRpc = Rpc.make(WS_METHODS.subscribeServerLifecycle, {
  payload: Schema.Struct({}),
  success: ServerLifecycleStreamEvent,
  error: EnvironmentAuthorizationError,
  stream: true,
});

export const WsSubscribeAuthAccessRpc = Rpc.make(WS_METHODS.subscribeAuthAccess, {
  payload: Schema.Struct({}),
  success: AuthAccessStreamEvent,
  error: Schema.Union([AuthAccessStreamError, EnvironmentAuthorizationError]),
  stream: true,
});

export const WsRpcGroup = RpcGroup.make(
  WsServerProbeRpc,
  WsServerGetConfigRpc,
  WsServerRefreshProvidersRpc,
  WsServerUpdateProviderRpc,
  WsServerUpsertKeybindingRpc,
  WsServerRemoveKeybindingRpc,
  WsServerGetSettingsRpc,
  WsServerUpdateSettingsRpc,
  WsServerCheckMcpServersRpc,
  WsServerDiscoverSourceControlRpc,
  WsServerGetTraceDiagnosticsRpc,
  WsServerGetProcessDiagnosticsRpc,
  WsServerGetProcessResourceHistoryRpc,
  WsServerSignalProcessRpc,
  WsMemoryListRpc,
  WsMemoryAddRpc,
  WsMemoryUpdateRpc,
  WsMemoryDeleteRpc,
  WsSpreadsheetListRpc,
  WsSpreadsheetCreateRpc,
  WsSpreadsheetReadRpc,
  WsSpreadsheetUpdateRpc,
  WsWhiteboardListRpc,
  WsWhiteboardCreateRpc,
  WsWhiteboardReadRpc,
  WsWhiteboardUpdateRpc,
  WsWhiteboardDeleteRpc,
  WsDocsListRpc,
  WsDocsCreateRpc,
  WsDocsReadRpc,
  WsDocsUpdateRpc,
  WsCommanderListRpc,
  WsCommanderPromoteRpc,
  WsCommanderSetIconRpc,
  WsCommanderUncommandRpc,
  WsCommanderDeleteRpc,
  WsCommanderMemoryReadRpc,
  WsCommanderMemoryWriteRpc,
  WsCommanderActivityListRpc,
  WsCommanderRecommandRpc,
  WsSubscribeCommanderRecommandRpc,
  WsThreadHeartbeatListRpc,
  WsThreadHeartbeatClearRpc,
  WsCloudGetRelayClientStatusRpc,
  WsCloudInstallRelayClientRpc,
  WsSourceControlLookupRepositoryRpc,
  WsSourceControlCloneRepositoryRpc,
  WsSourceControlPublishRepositoryRpc,
  WsProjectsListEntriesRpc,
  WsProjectsReadFileRpc,
  WsProjectsSearchEntriesRpc,
  WsProjectsListSkillsRpc,
  WsProjectsWriteFileRpc,
  WsShellOpenInEditorRpc,
  WsFilesystemBrowseRpc,
  WsAssetsCreateUrlRpc,
  WsSubscribeVcsStatusRpc,
  WsVcsPullRpc,
  WsVcsRefreshStatusRpc,
  WsGitRunStackedActionRpc,
  WsGitResolvePullRequestRpc,
  WsGitReviewPullRequestRpc,
  WsGitPreparePullRequestThreadRpc,
  WsVcsListRefsRpc,
  WsVcsCreateWorktreeRpc,
  WsVcsRemoveWorktreeRpc,
  WsVcsCreateRefRpc,
  WsVcsSwitchRefRpc,
  WsVcsInitRpc,
  WsReviewGetDiffPreviewRpc,
  WsTerminalOpenRpc,
  WsTerminalAttachRpc,
  WsTerminalWriteRpc,
  WsTerminalResizeRpc,
  WsTerminalClearRpc,
  WsTerminalRestartRpc,
  WsTerminalCloseRpc,
  WsSubscribeTerminalEventsRpc,
  WsSubscribeTerminalMetadataRpc,
  WsPreviewOpenRpc,
  WsPreviewNavigateRpc,
  WsPreviewResizeRpc,
  WsPreviewRefreshRpc,
  WsPreviewCloseRpc,
  WsPreviewListRpc,
  WsPreviewReportStatusRpc,
  WsPreviewAutomationConnectRpc,
  WsPreviewAutomationRespondRpc,
  WsPreviewAutomationFocusHostRpc,
  WsSubscribePreviewEventsRpc,
  WsSubscribeDiscoveredLocalServersRpc,
  WsSubscribeServerConfigRpc,
  WsSubscribeServerLifecycleRpc,
  WsSubscribeAuthAccessRpc,
  WsCommanderGroupListRpc,
  WsCommanderGroupCreateRpc,
  WsCommanderGroupRenameRpc,
  WsCommanderGroupAddMembersRpc,
  WsCommanderGroupRemoveMembersRpc,
  WsCommanderGroupDeleteRpc,
  WsCommanderGroupSendMessageRpc,
  WsCommanderGroupReactRpc,
  WsCommanderGroupListMessagesRpc,
  WsSubscribeCommanderGroupEventsRpc,
  WsOrchestrationDispatchCommandRpc,
  WsOrchestrationEnqueueAgentMessageRpc,
  WsOrchestrationGetTurnDiffRpc,
  WsOrchestrationGetFullThreadDiffRpc,
  WsOrchestrationReplayEventsRpc,
  WsOrchestrationGetArchivedShellSnapshotRpc,
  WsThreadsSearchMessagesRpc,
  WsOrchestrationSubscribeShellRpc,
  WsOrchestrationSubscribeThreadRpc,
);
