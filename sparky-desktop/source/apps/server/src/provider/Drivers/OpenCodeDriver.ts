// @effect-diagnostics nodeBuiltinImport:off globalTimers:off globalDateInEffect:off
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import {
  OpenCodeSettings,
  ProviderInstanceId,
  TextGenerationError,
  type ProviderOptionDescriptor,
  type ServerProvider,
  type ServerProviderSlashCommand,
} from "@sparky/contracts";
import { createModelCapabilities } from "@sparky/shared/model";
import { compareSemverVersions } from "@sparky/shared/semver";
import { resolveSpawnCommand } from "@sparky/shared/shell";
import * as Effect from "effect/Effect";
import * as PubSub from "effect/PubSub";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import packageJson from "../../../package.json" with { type: "json" };
import { ServerConfig } from "../../config.ts";
import type { TextGeneration } from "../../textGeneration/TextGeneration.ts";
import { sanitizeThreadTitle } from "../../textGeneration/TextGenerationUtils.ts";
import { ProviderDriverError } from "../Errors.ts";
import { mergeProviderInstanceEnvironment } from "../ProviderInstanceEnvironment.ts";
import { makeProviderMaintenanceCapabilities } from "../providerMaintenance.ts";
import { defaultProviderContinuationIdentity, type ProviderDriver } from "../ProviderDriver.ts";
import {
  acpAdvertisedCommands,
  acpModelOption,
  acpOptionDescriptors,
  makeOpenCodeAdapter,
  OPENCODE_DRIVER,
  type AcpAdvertisedCommand,
  type AcpSessionSetup,
  type AcpSetConfigResult,
} from "../Layers/OpenCodeAdapter.ts";
import {
  ACP_CLIENT_CAPABILITIES,
  ACP_PROTOCOL_VERSION,
  acpTextOf,
  startAcpProcess,
  type AcpProcess,
} from "../Layers/openCodeAcp.ts";
import { SPARKY_CLAUDE_SKILL } from "./sparkyClaudeSkill.ts";

/**
 * Lowest OpenCode version Sparky has been tested against. Older installs still
 * run, with a warning. Keep this equal to the version named in the design doc.
 */
export const MIN_OPENCODE_VERSION = "1.0.0";
export const OPENCODE_NPM_PACKAGE = "opencode-ai";
const OPENCODE_INSTANCE_ID = ProviderInstanceId.make("opencode");
const DETECT_TIMEOUT_MS = 4_000;
const PROBE_TIMEOUT_MS = 20_000;
/** Budget for selecting each model in turn to read its options. */
const MODEL_OPTIONS_PROBE_TIMEOUT_MS = 60_000;

const configSchema = Schema.Struct({
  binaryPath: OpenCodeSettings.fields.binaryPath,
  customModels: OpenCodeSettings.fields.customModels,
});

/** `~/.config/opencode` (`%USERPROFILE%\.config\opencode` on Windows). */
export function openCodeConfigRoot(home: string = homedir()): string {
  return join(home, ".config", "opencode");
}

/**
 * Writes the Sparky skill to `<configRoot>/skills/Sparky/SKILL.md`. The file
 * carries a `sparky-version` stamp and is rewritten when the stamp differs
 * from the app version. Returns false if it could not be written.
 */
export function installOpenCodeSkill(configRoot: string, appVersion: string): boolean {
  try {
    const dir = join(configRoot, "skills", "Sparky");
    const file = join(dir, "SKILL.md");
    const content = SPARKY_CLAUDE_SKILL.replace("\n---\n", `\nsparky-version: ${appVersion}\n---\n`);
    if (existsSync(file) && readFileSync(file, "utf8") === content) return true;
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, content, "utf8");
    return true;
  } catch {
    return false;
  }
}

/** Permission settings for a Commander agent. Default: reads and `sparky_*` allowed; bash and external paths ask. */
export function openCodeCommanderAgentFile(input: {
  readonly slug: string;
  readonly fullAccess: boolean;
}): { readonly fileName: string; readonly content: string } {
  const allow = (value: string) => (input.fullAccess ? "allow" : value);
  const permissions = [
    `  read: allow`,
    `  "sparky_*": allow`,
    `  edit: ${allow("ask")}`,
    `  bash: ${allow("ask")}`,
    `  webfetch: ${allow("ask")}`,
    `  external_directory: ${allow("ask")}`,
  ].join("\n");
  return {
    fileName: `sparky-${input.slug}.md`,
    content: [
      "---",
      `description: Sparky Commander ${input.slug}`,
      "permission:",
      permissions,
      "---",
      "",
      "Load the Sparky skill before you start work, and follow it.",
      "",
    ].join("\n"),
  };
}

/** Writes a Commander agent file under `<configRoot>/agents`. */
export function writeOpenCodeCommanderAgent(input: {
  readonly configRoot: string;
  readonly slug: string;
  readonly fullAccess: boolean;
}): boolean {
  try {
    const dir = join(input.configRoot, "agents");
    const { fileName, content } = openCodeCommanderAgentFile(input);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, fileName), content, "utf8");
    return true;
  } catch {
    return false;
  }
}

function pathSetting(value: string): string {
  return /^~[/\\]/u.test(value) ? resolve(homedir(), value.slice(2)) : value;
}

/** Runs `<binary> --version`. Returns the version string, or null if the command fails. */
function probeOpenCodeVersion(binaryPath: string, environment: NodeJS.ProcessEnv): Promise<string | null> {
  return new Promise((resolveVersion) => {
    const spawn = Effect.runSync(resolveSpawnCommand(binaryPath, ["--version"]));
    execFile(
      spawn.command,
      [...spawn.args],
      { env: environment, timeout: DETECT_TIMEOUT_MS, windowsHide: true, shell: spawn.shell },
      (error, stdout) => {
        if (error) return resolveVersion(null);
        const match = /\d+\.\d+\.\d+/u.exec(stdout);
        resolveVersion(match ? match[0] : stdout.trim() || null);
      },
    );
  });
}

interface SessionUpdateParams {
  readonly update?: { readonly sessionUpdate?: unknown; readonly availableCommands?: unknown };
}

type OpenCodeProbe =
  | {
      readonly ok: true;
      readonly models: ReadonlyArray<{ readonly value: string; readonly name: string }>;
      readonly commands: ReadonlyArray<ServerProviderSlashCommand>;
      /** Option descriptors per model slug. A model that could not be selected maps to none. */
      readonly optionsByModel: ReadonlyMap<string, ReadonlyArray<ProviderOptionDescriptor>>;
    }
  | { readonly ok: false; readonly detail: string };

/**
 * Reads each model's own option descriptors. OpenCode reports a model's thinking
 * level and context window only once that model is selected, and the
 * `session/set_config_option` reply carries the options for the selection. A model
 * that fails to select gets no options rather than inheriting another model's.
 */
async function probeModelOptionDescriptors(
  proc: AcpProcess,
  sessionId: string,
  modelConfigId: string,
  slugs: ReadonlyArray<string>,
): Promise<ReadonlyMap<string, ReadonlyArray<ProviderOptionDescriptor>>> {
  const byModel = new Map<string, ReadonlyArray<ProviderOptionDescriptor>>();
  for (const slug of slugs) {
    try {
      const selected = await proc.request<AcpSetConfigResult | null>("session/set_config_option", {
        sessionId,
        configId: modelConfigId,
        value: slug,
      });
      byModel.set(slug, acpOptionDescriptors(selected?.configOptions));
    } catch {
      byModel.set(slug, []);
    }
  }
  return byModel;
}

/**
 * Opens one short-lived ACP session to read the models and slash commands
 * OpenCode reports for the signed-in account, and each model's option
 * descriptors. A failure is returned with its reason, so the caller can tell
 * "no models" apart from "could not ask".
 */
async function probeOpenCodeModels(
  binaryPath: string,
  environment: NodeJS.ProcessEnv,
  cwd: string,
  extraSlugs: ReadonlyArray<string>,
): Promise<OpenCodeProbe> {
  let commands: ServerProviderSlashCommand[] = [];
  const proc = startAcpProcess({
    binaryPath,
    cwd,
    environment,
    onNotification: (method, params) => {
      const update = (params as SessionUpdateParams | undefined)?.update;
      if (method === "session/update" && update?.sessionUpdate === "available_commands_update") {
        commands = acpAdvertisedCommands(update.availableCommands).map(toSlashCommand);
      }
    },
    onRequest: async () => ({ outcome: { outcome: "cancelled" } }),
    onExit: () => undefined,
  });
  let timer = setTimeout(() => proc.kill(), PROBE_TIMEOUT_MS);
  try {
    await proc.request("initialize", {
      protocolVersion: ACP_PROTOCOL_VERSION,
      clientCapabilities: ACP_CLIENT_CAPABILITIES,
    });
    const setup = await proc.request<AcpSessionSetup>("session/new", { cwd, mcpServers: [] });
    const option = acpModelOption(setup.configOptions);
    if (!option) {
      return { ok: false, detail: "OpenCode did not report a model list." };
    }
    // Selecting every model takes longer than the list read, so it gets its own budget.
    clearTimeout(timer);
    timer = setTimeout(() => proc.kill(), MODEL_OPTIONS_PROBE_TIMEOUT_MS);
    const slugs = [...new Set([...option.models.map((model) => model.value), ...extraSlugs])];
    const optionsByModel = await probeModelOptionDescriptors(
      proc,
      setup.sessionId,
      option.configId,
      slugs,
    );
    return { ok: true, models: option.models, commands, optionsByModel };
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) };
  } finally {
    clearTimeout(timer);
    proc.kill();
  }
}

function toSlashCommand(command: AcpAdvertisedCommand): ServerProviderSlashCommand {
  return {
    name: command.name,
    ...(command.description ? { description: command.description } : {}),
    ...(command.input ? { input: { hint: command.input.hint } } : {}),
  };
}

/**
 * Runs one prompt in a throwaway OpenCode session and returns the text the
 * agent streamed back. Used by commit, PR, branch and title generation.
 */
async function runOneShotPrompt(
  binaryPath: string,
  environment: NodeJS.ProcessEnv,
  cwd: string,
  model: string | undefined,
  prompt: string,
): Promise<string> {
  let text = "";
  const proc = startAcpProcess({
    binaryPath,
    cwd,
    environment,
    onNotification: (method, params) => {
      const update = (params as { update?: { sessionUpdate?: unknown; content?: unknown } } | undefined)?.update;
      if (method === "session/update" && update?.sessionUpdate === "agent_message_chunk") {
        text += acpTextOf(update.content) ?? "";
      }
    },
    // Text generation runs with no tools, so any permission request is declined.
    onRequest: async () => ({ outcome: { outcome: "cancelled" } }),
    onExit: () => undefined,
  });
  try {
    await proc.request("initialize", {
      protocolVersion: ACP_PROTOCOL_VERSION,
      clientCapabilities: ACP_CLIENT_CAPABILITIES,
    });
    const setup = await proc.request<AcpSessionSetup>("session/new", { cwd, mcpServers: [] });
    const option = acpModelOption(setup.configOptions);
    if (model && option) {
      await proc.request("session/set_config_option", {
        sessionId: setup.sessionId,
        configId: option.configId,
        value: model,
      });
    }
    await proc.request("session/prompt", { sessionId: setup.sessionId, prompt: [{ type: "text", text: prompt }] }, 0);
    return text.trim();
  } finally {
    proc.kill();
  }
}

function parseObject(text: string): Record<string, unknown> {
  const body = text.match(/```(?:json)?\s*([\s\S]*?)```/iu)?.[1] ?? text;
  try {
    const parsed: unknown = JSON.parse(body);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function makeTextGeneration(
  binaryPath: string,
  environment: NodeJS.ProcessEnv,
  cwd: string,
): TextGeneration["Service"] {
  const generate = <A>(
    operation: string,
    options: { modelSelection: { model: string } },
    prompt: string,
    decode: (text: string) => A,
  ) =>
    Effect.tryPromise({
      try: async () => {
        const text = await runOneShotPrompt(binaryPath, environment, cwd, options.modelSelection.model, prompt);
        if (!text) throw new Error("OpenCode returned no text.");
        return decode(text);
      },
      catch: (cause) => new TextGenerationError({ operation, detail: String(cause), cause }),
    });
  return {
    generateCommitMessage: (request) =>
      generate(
        "generateCommitMessage",
        request,
        `Return JSON only with subject, body${request.includeBranch ? ", and branch" : ""}.\nBranch: ${request.branch ?? "none"}\nSummary:\n${request.stagedSummary}\nPatch:\n${request.stagedPatch}`,
        (text) => {
          const result = parseObject(text);
          return {
            subject: typeof result.subject === "string" ? result.subject : text,
            body: typeof result.body === "string" ? result.body : "",
            ...(typeof result.branch === "string" ? { branch: result.branch } : {}),
          };
        },
      ),
    generatePrContent: (request) =>
      generate(
        "generatePrContent",
        request,
        `Return JSON only with title and body for this pull request.\nBase: ${request.baseBranch}\nHead: ${request.headBranch}\nCommits: ${request.commitSummary}\nDiff:\n${request.diffSummary}\n${request.diffPatch}`,
        (text) => {
          const result = parseObject(text);
          return {
            title: typeof result.title === "string" ? result.title : "Sparky changes",
            body: typeof result.body === "string" ? result.body : text,
          };
        },
      ),
    generatePullRequestReview: (request) =>
      generate("generatePullRequestReview", request, `${request.systemPrompt ?? ""}\n\n${request.prompt}`, (response) => ({
        response,
      })),
    generateBranchName: (request) =>
      generate(
        "generateBranchName",
        request,
        `Return only a short kebab-case git branch name for the following task:\n${request.message}`,
        (text) => ({ branch: text }),
      ),
    generateThreadTitle: (request) =>
      generate(
        "generateThreadTitle",
        request,
        `Write only a concise title (at most four words) for the following first message. Do not answer the message.\n${request.message}`,
        (text) => ({ title: sanitizeThreadTitle(text) }),
      ),
  };
}

export const OpenCodeDriver: ProviderDriver<typeof configSchema.Type, ServerConfig> = {
  driverKind: OPENCODE_DRIVER,
  metadata: { displayName: "OpenCode", supportsMultipleInstances: false },
  configSchema,
  defaultConfig: () => ({ binaryPath: "opencode", customModels: [] }),
  create: (input) =>
    Effect.gen(function* () {
      if (input.instanceId !== OPENCODE_INSTANCE_ID) {
        return yield* new ProviderDriverError({
          driver: OPENCODE_DRIVER,
          instanceId: input.instanceId,
          detail: "Configure the built-in OpenCode instance in Models settings.",
        });
      }
      const server = yield* ServerConfig;
      const environment = { ...mergeProviderInstanceEnvironment(input.environment) };
      const binaryPath = pathSetting(input.config.binaryPath.trim() || "opencode");
      if (input.enabled) {
        yield* Effect.sync(() => installOpenCodeSkill(openCodeConfigRoot(), packageJson.version)).pipe(
          Effect.tap((installed) =>
            installed ? Effect.void : Effect.logWarning("Could not install the Sparky skill for OpenCode."),
          ),
        );
      }
      const continuationIdentity = defaultProviderContinuationIdentity({
        driverKind: OPENCODE_DRIVER,
        instanceId: input.instanceId,
      });
      const maintenance = makeProviderMaintenanceCapabilities({
        provider: OPENCODE_DRIVER,
        packageName: OPENCODE_NPM_PACKAGE,
        updateExecutable: "npm",
        updateArgs: ["install", "-g", `${OPENCODE_NPM_PACKAGE}@latest`],
        updateLockKey: "opencode",
      });
      const customModels = input.config.customModels.flatMap((model) => {
        const slug = model.trim();
        return slug ? [{ slug, name: slug, isCustom: true }] : [];
      });

      const buildSnapshot = (fallbackCommands: ReadonlyArray<ServerProviderSlashCommand>) =>
        Effect.promise(async (): Promise<ServerProvider> => {
          const version = input.enabled ? await probeOpenCodeVersion(binaryPath, environment) : null;
          const installed = version !== null;
          const outdated = installed && compareSemverVersions(version, MIN_OPENCODE_VERSION) < 0;
          const probe =
            installed && input.enabled
              ? await probeOpenCodeModels(
                  binaryPath,
                  environment,
                  server.cwd,
                  customModels.map((model) => model.slug),
                )
              : undefined;
          const discovered = probe?.ok ? probe.models : [];
          const probeFailed = probe !== undefined && !probe.ok;
          const noModels = probe?.ok === true && discovered.length === 0;
          const slashCommands =
            probe?.ok && probe.commands.length > 0 ? probe.commands : fallbackCommands;
          // Each model carries only the options OpenCode reported for it.
          const optionsFor = (slug: string) =>
            probe?.ok ? (probe.optionsByModel.get(slug) ?? []) : [];
          const models = [
            ...discovered.map((model) => ({
              slug: model.value,
              name: model.name,
              isCustom: false,
              subProvider: "OpenCode",
              capabilities: createModelCapabilities({ optionDescriptors: optionsFor(model.value) }),
            })),
            ...customModels.map((model) => ({
              ...model,
              capabilities: createModelCapabilities({ optionDescriptors: optionsFor(model.slug) }),
              subProvider: "OpenCode",
            })),
          ];
          const message = !input.enabled
            ? undefined
            : !installed
              ? `OpenCode was not found at "${binaryPath}". Install it on this environment, or set its executable path.`
              : outdated
                ? `OpenCode ${version} is older than the tested minimum ${MIN_OPENCODE_VERSION}. Update it.`
                : probe && !probe.ok
                  ? `OpenCode is installed but did not answer over ACP: ${probe.detail}`
                  : noModels
                    ? "OpenCode lists no models. Run `opencode auth login` on this environment, then refresh."
                    : undefined;
          return {
            instanceId: input.instanceId,
            driver: OPENCODE_DRIVER,
            displayName: input.displayName ?? "OpenCode",
            ...(input.accentColor ? { accentColor: input.accentColor } : {}),
            continuation: { groupKey: continuationIdentity.continuationKey },
            showInteractionModeToggle: true,
            enabled: input.enabled,
            installed,
            version,
            status: !input.enabled
              ? "disabled"
              : !installed || probeFailed
                ? "error"
                : outdated || noModels
                  ? "warning"
                  : "ready",
            auth: { status: "unknown" },
            checkedAt: new Date().toISOString(),
            executablePath: installed ? binaryPath : undefined,
            availability: "available",
            ...(message ? { message } : {}),
            models: installed ? models : [],
            slashCommands: [...slashCommands],
            skills: [],
          };
        });

      const snapshotRef = yield* Ref.make(yield* buildSnapshot([]));
      const changes = yield* PubSub.unbounded<ServerProvider>();
      const publishSnapshot = (next: ServerProvider) =>
        Ref.set(snapshotRef, next).pipe(Effect.andThen(PubSub.publish(changes, next)));
      const loadSnapshot = Effect.gen(function* () {
        const current = yield* Ref.get(snapshotRef);
        return yield* buildSnapshot(current.slashCommands);
      });
      const refresh = loadSnapshot.pipe(Effect.tap(publishSnapshot));

      const adapter = yield* makeOpenCodeAdapter({
        binaryPath,
        environment,
        instanceId: input.instanceId,
        privateWorkspaceDir: resolve(server.stateDir, "opencode-chats"),
        onSlashCommands: (commands) => {
          // Runs when OpenCode advertises its commands for a session.
          const slashCommands = commands.map(toSlashCommand);
          Effect.runSync(
            Ref.get(snapshotRef).pipe(
              Effect.flatMap((current) => publishSnapshot({ ...current, slashCommands })),
            ),
          );
        },
      });

      return {
        instanceId: input.instanceId,
        driverKind: OPENCODE_DRIVER,
        displayName: input.displayName,
        ...(input.accentColor ? { accentColor: input.accentColor } : {}),
        continuationIdentity,
        enabled: input.enabled,
        adapter,
        textGeneration: makeTextGeneration(binaryPath, environment, server.stateDir),
        snapshot: {
          getSnapshot: Ref.get(snapshotRef),
          refresh,
          streamChanges: Stream.fromPubSub(changes),
          subscribeChanges: PubSub.subscribe(changes),
          maintenanceCapabilities: maintenance,
        },
      };
    }),
};
