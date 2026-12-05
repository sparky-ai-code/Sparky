import type { ElevationApprovalRequest, EnvironmentId } from "@sparky/contracts";
import { useAtomValue } from "@effect/atom-react";
import { useState } from "react";

import { primaryEnvironmentIdAtom } from "../../state/primaryEnvironment";
import { primaryElevationRequestsAtom, serverEnvironment } from "../../state/server";
import { isAtomCommandInterrupted } from "@sparky/client-runtime/state/runtime";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { formatElevationCommand } from "./elevationApproval.logic";

/**
 * Asks the user before Sparky starts a Windows UAC prompt. The agent's request
 * waits on this answer. Declining or closing the dialog returns "not elevated"
 * to the agent. Nothing runs until the user approves.
 */
export function ElevationApprovalDialog() {
  const environmentId = useAtomValue(primaryEnvironmentIdAtom);
  const requests = useAtomValue(primaryElevationRequestsAtom);
  const current = requests[0] ?? null;
  if (environmentId === null || current === null) {
    return null;
  }
  return (
    <ActiveElevationApproval
      key={current.requestId}
      environmentId={environmentId}
      request={current}
    />
  );
}

function ActiveElevationApproval({
  environmentId,
  request,
}: {
  readonly environmentId: EnvironmentId;
  readonly request: ElevationApprovalRequest;
}) {
  const respond = useAtomCommand(serverEnvironment.respondElevationRequest, {
    reportFailure: false,
  });
  const [isResponding, setIsResponding] = useState(false);
  const [responseError, setResponseError] = useState<string | null>(null);

  const answer = async (decision: "approve" | "decline") => {
    if (isResponding) return;
    setIsResponding(true);
    setResponseError(null);
    try {
      const result = await respond({
        environmentId,
        input: { requestId: request.requestId, decision },
      });
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        setResponseError("This request is no longer pending. It may have expired.");
      }
    } finally {
      setIsResponding(false);
    }
  };

  const command = formatElevationCommand(request.file, request.arguments);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) void answer("decline");
      }}
    >
      <DialogPopup className="max-w-lg" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Allow administrator access?</DialogTitle>
          <DialogDescription>
            Sparky wants to run this command as administrator. If you approve, Windows will show its
            own permission prompt (UAC). Sparky does not see or store your password.
          </DialogDescription>
        </DialogHeader>
        <DialogPanel className="space-y-3" scrollFade={false}>
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">Reason</p>
            <p className="text-sm text-foreground">{request.reason}</p>
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">Command</p>
            <pre className="whitespace-pre-wrap break-all rounded-md bg-muted p-3 font-mono text-xs text-foreground">
              {command}
            </pre>
          </div>
          {responseError ? <p className="text-sm text-destructive">{responseError}</p> : null}
        </DialogPanel>
        <DialogFooter>
          <Button
            disabled={isResponding}
            type="button"
            variant="outline"
            onClick={() => void answer("decline")}
          >
            Decline
          </Button>
          <Button disabled={isResponding} type="button" onClick={() => void answer("approve")}>
            Approve and continue to UAC
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
