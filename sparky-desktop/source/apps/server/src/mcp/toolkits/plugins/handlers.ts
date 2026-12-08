import * as Effect from "effect/Effect";

import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as PreviewAutomationBroker from "../../PreviewAutomationBroker.ts";
import { callPluginWorkerTool } from "../../../plugins/workerSession.ts";
import { PluginToolkit } from "./tools.ts";

const currentInvocation = McpInvocationContext.McpInvocationContext as unknown as Effect.Effect<
  McpInvocationContext.McpInvocationScope,
  never,
  never
>;

/**
 * The preview broker is captured once when the toolkit layer is built, so the
 * handler effects have no requirements.
 */
export const PluginToolkitHandlersLive = PluginToolkit.toLayer(
  Effect.gen(function* () {
    const broker = yield* PreviewAutomationBroker.PreviewAutomationBroker;

    return {
      sparky_request_plugin_authorization: (input) =>
        Effect.gen(function* () {
          const invocation = yield* currentInvocation;
          return yield* callPluginWorkerTool(
            "sparky_request_plugin_authorization",
            input,
            invocation.pluginSessionToken,
          );
        }).pipe(
          Effect.catch((error) => Effect.succeed({ status: "unavailable", message: error.detail })),
        ),
      getPullRequestComments: (input) =>
        Effect.gen(function* () {
          const invocation = yield* currentInvocation;
          const result = yield* broker.invoke<{
            comments: unknown[];
            error: string | null;
          }>({
            scope: invocation,
            operation: "githubPullRequestComments",
            input,
            timeoutMs: 30_000,
          });
          return result.error ? { comments: [], error: result.error } : result;
        }).pipe(Effect.catch((error) => Effect.succeed({ comments: [], error: error.message }))),
      sparky_plugin_call: (input) =>
        Effect.gen(function* () {
          const invocation = yield* currentInvocation;
          return yield* callPluginWorkerTool(
            "sparky_plugin_call",
            input,
            invocation.pluginSessionToken,
          );
        }).pipe(
          Effect.catch((error) =>
            Effect.succeed({ error: error.detail, pluginId: input.pluginId, action: input.action }),
          ),
        ),
    };
  }),
);
