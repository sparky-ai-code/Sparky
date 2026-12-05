import * as Effect from "effect/Effect";

import { runWindowsElevatedProgram } from "../../elevation/windowsElevation.ts";
import { runElevationWithApproval } from "../../elevation/elevationGate.ts";
import * as ElevationApprovalBroker from "../../elevation/ElevationApprovalBroker.ts";
import { ElevationToolkit } from "./elevationTools.ts";

const handlers = {
  sparky_request_elevation: (input) =>
    Effect.gen(function* () {
      const broker = yield* ElevationApprovalBroker.ElevationApprovalBroker;
      return yield* Effect.promise(() =>
        runElevationWithApproval(input, {
          platform: process.platform,
          requestApproval: (request) => Effect.runPromise(broker.requestApproval(request)),
          run: (request) => runWindowsElevatedProgram(request),
        }),
      );
    }),
} satisfies Parameters<typeof ElevationToolkit.toLayer>[0];

export const ElevationToolkitHandlersLive = ElevationToolkit.toLayer(handlers);
