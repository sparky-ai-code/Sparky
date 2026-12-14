import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import { Atom } from "effect/unstable/reactivity";
import { InboxIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { useProjects, useThreadShells } from "../../state/entities";
import { useEnvironments } from "../../state/environments";
import { environmentShell } from "../../state/shell";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useThreadSelectionStore } from "../../threadSelectionStore";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { SidebarMenuButton, SidebarMenuItem, useSidebar } from "../ui/sidebar";
import { ApprovalList } from "./ApprovalList";
import {
  inboxRows,
  waitingWorkers,
  type ApprovalRow,
  type ApprovalTarget,
  type ApprovalWorker,
} from "./inbox";
import { liveApprovalsAtom, useApprovalFocus } from "./review";

function OpenInbox(props: {
  workers: ReadonlyArray<ApprovalWorker>;
  offline: boolean;
  onOpen: (target: ApprovalTarget) => void;
}) {
  // Subscribe only while open, and only for visible shells with a pending flag.
  const requests = useMemo(() => {
    const sources = props.workers.map((worker) => ({
      worker,
      source: liveApprovalsAtom(worker.ref),
    }));
    return Atom.make((get) => {
      const rows: ApprovalRow[] = [];
      let unverified = 0;
      for (const { worker, source } of sources) {
        const current = get(source);
        if (!current?.length) unverified++;
        else rows.push(...inboxRows(worker, current));
      }
      return { rows, unverified };
    });
  }, [props.workers]);
  const result = useAtomValue(requests);
  return <ApprovalList {...result} offline={props.offline} onOpen={props.onOpen} />;
}

export function ApprovalInbox() {
  const [open, setOpen] = useState(false);
  const { isMobile, setOpenMobile } = useSidebar();
  const navigate = useNavigate();
  const projects = useProjects();
  const shells = useThreadShells();
  const { environments, isReady } = useEnvironments();
  const connections = useMemo(
    () =>
      Atom.make(
        (get) =>
          new Map(
            environments.flatMap((environment) =>
              get(environmentShell.stateValueAtom(environment.environmentId)).status === "live"
                ? [[environment.environmentId, environment.label] as const]
                : [],
            ),
          ),
      ),
    [environments],
  );
  const live = useAtomValue(connections);
  const workers = useMemo(() => waitingWorkers(projects, shells, live), [projects, shells, live]);
  const offline = !isReady || !live.size || live.size !== environments.length;

  const openRequest = (target: ApprovalTarget) => {
    useApprovalFocus.setState({ target });
    useThreadSelectionStore.getState().clearSelection();
    setOpen(false);
    if (isMobile) setOpenMobile(false);
    void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(target.ref) });
  };

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="sm"
        className="sidebar-row-action gap-2 px-2 py-1.5 text-muted-foreground/80 hover:bg-accent hover:text-foreground"
        data-testid="sidebar-approval-inbox"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <InboxIcon aria-hidden="true" className="size-3.5" />
        <span className="flex-1 truncate text-left text-xs">Approvals</span>
        {workers.length > 0 && (
          <span className="rounded-md bg-amber-500/15 px-1.5 text-xs tabular-nums">
            {workers.length} {workers.length === 1 ? "worker" : "workers"}
          </span>
        )}
      </SidebarMenuButton>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Approval inbox</DialogTitle>
            <DialogDescription>
              Review one request at a time in its original chat. Opening it grants nothing.
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            {open && <OpenInbox workers={workers} offline={offline} onOpen={openRequest} />}
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </SidebarMenuItem>
  );
}
