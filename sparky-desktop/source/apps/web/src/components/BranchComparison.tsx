import type { EnvironmentId, VcsCompareRefsResult, VcsRef } from "@sparky/contracts";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { readLocalApi } from "../localApi";
import { useAtomCommand } from "../state/use-atom-command";
import { vcsEnvironment } from "../state/vcs";
import { confirmComparedBranchSwitch } from "./BranchComparison.logic";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPopup,
  DialogTitle,
} from "./ui/dialog";

interface Props {
  environmentId: EnvironmentId;
  cwd: string;
  target: VcsRef;
  running: boolean;
  onClose: () => void;
  canSwitch: () => boolean;
  onSwitch: () => void;
}

export function BranchComparison({
  environmentId,
  cwd,
  target,
  running,
  onClose,
  canSwitch,
  onSwitch,
}: Props) {
  const compare = useAtomCommand(vcsEnvironment.compareRefs, { reportFailure: false });
  const [result, setResult] = useState<VcsCompareRefsResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [queued, setQueued] = useState(false);
  const mounted = useRef(false);
  const asking = useRef(false);

  useEffect(() => {
    mounted.current = true;
    let current = true;
    void compare({
      environmentId,
      input: { cwd, refName: target.name, isRemote: !!target.isRemote },
    }).then((response) => {
      if (!current) return;
      if (response._tag === "Success") setResult(response.value);
      else setError("Could not compare these revisions. Your checkout has not changed.");
    });
    return () => {
      mounted.current = false;
      current = false;
    };
  }, [compare, cwd, environmentId, target.name, target.isRemote]);

  const requestSwitch = async () => {
    const api = readLocalApi();
    if (asking.current || !api) return;
    asking.current = true;
    try {
      await confirmComparedBranchSwitch({
        canSwitch: () => mounted.current && canSwitch(),
        confirm: () =>
          api.dialogs.confirm(
            `Switch this thread to ${target.name}? A change of checkout will stop its idle session. The branch may have advanced since this comparison.`,
          ),
        select: () => {
          onSwitch();
          onClose();
        },
      });
    } catch {
      if (mounted.current)
        setError("Could not confirm the switch. Check the thread before retrying.");
    } finally {
      asking.current = false;
    }
  };
  const promptWhenReady = useEffectEvent(() => {
    setQueued(false);
    void requestSwitch();
  });
  useEffect(() => {
    if (queued && !running) promptWhenReady();
  }, [queued, running]);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup className="max-w-4xl">
        <DialogHeader>
          <DialogTitle className="break-all">Compare HEAD with {target.name}</DialogTitle>
          <DialogDescription>
            Read-only comparison of committed files. Local edits are excluded.
            {target.isRemote ? " The remote-tracking ref is local and may be stale." : ""}
          </DialogDescription>
          {result && (
            <code className="break-all text-xs">
              {result.base} → {result.head}
            </code>
          )}
        </DialogHeader>
        <div className="min-h-0 overflow-auto border-y bg-muted/30 p-4">
          {error ? (
            <p role="alert">{error}</p>
          ) : !result ? (
            <p role="status">Comparing commits…</p>
          ) : (
            <>
              {result.truncated && (
                <p className="mb-3 text-sm font-medium">
                  Partial diff. Only the first 120 KB are shown.
                </p>
              )}
              <pre className="text-xs leading-relaxed">
                {result.diff || "No committed differences."}
              </pre>
            </>
          )}
        </div>
        <DialogFooter>
          {queued && (
            <span role="status" className="text-xs">
              Waiting for this turn. Closing cancels the request.
            </span>
          )}
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          {result && !target.current && (
            <Button
              disabled={queued || !!error}
              onClick={() => {
                if (running) setQueued(true);
                else void requestSwitch();
              }}
            >
              {running ? "Switch after this turn" : "Switch to branch…"}
            </Button>
          )}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
