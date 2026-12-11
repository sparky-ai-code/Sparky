import { useState } from "react";

import { Button } from "./ui/button";
import {
  AlertDialog,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "./ui/alert-dialog";

export interface RevertCheckpointRequest {
  readonly turnCount: number;
  readonly resolve: (confirmed: boolean) => void;
}

export function revertCheckpointConfirmCopy(turnCount: number): {
  readonly title: string;
  readonly description: string;
} {
  return {
    title: `Revert this thread to checkpoint ${turnCount}?`,
    description:
      "This will discard newer messages and turn diffs in this thread. This action cannot be undone.",
  };
}

/**
 * Styled replacement for the native confirm() used before reverting a thread to a checkpoint.
 * Yes resolves true. No, Escape and a backdrop click all resolve false.
 */
export function RevertCheckpointDialog(props: {
  readonly request: RevertCheckpointRequest | null;
  readonly onSettled: () => void;
}) {
  const { request, onSettled } = props;
  // Keep the last checkpoint number while the dialog animates closed.
  const [turnCount, setTurnCount] = useState(request?.turnCount ?? 0);
  if (request && request.turnCount !== turnCount) {
    setTurnCount(request.turnCount);
  }
  const copy = revertCheckpointConfirmCopy(turnCount);

  const settle = (confirmed: boolean) => {
    request?.resolve(confirmed);
    onSettled();
  };

  return (
    <AlertDialog
      open={request !== null}
      onOpenChange={(open) => {
        if (!open) settle(false);
      }}
    >
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>{copy.title}</AlertDialogTitle>
          <AlertDialogDescription>{copy.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <Button variant="outline" onClick={() => settle(false)}>
            No
          </Button>
          <Button variant="destructive" onClick={() => settle(true)}>
            Yes
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
