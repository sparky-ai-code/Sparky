import { scopeThreadRef } from "@sparky/client-runtime/environment";
import { type EnvironmentId, type ThreadId } from "@sparky/contracts";
import { useNavigate } from "@tanstack/react-router";
import { buildThreadRouteParams } from "../../threadRoutes";
import { type ThreadContinuation } from "../../uiStateStore";

/** Link back to the thread that a "Continue in new thread" draft was created from. */
export function ContinuedFromChip(props: { continuation: ThreadContinuation }) {
  const { continuation } = props;
  const navigate = useNavigate();
  const openSourceThread = () => {
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(
        scopeThreadRef(
          continuation.environmentId as EnvironmentId,
          continuation.threadId as ThreadId,
        ),
      ),
    });
  };

  return (
    <div className="flex justify-center px-3 pt-2">
      <button
        type="button"
        onClick={openSourceThread}
        className="inline-flex max-w-full items-center gap-1 rounded-full border border-border px-2.5 py-0.5 text-muted-foreground text-xs transition-colors hover:bg-accent hover:text-foreground"
      >
        <span className="shrink-0">Continued from</span>
        <span className="min-w-0 truncate font-medium text-foreground">{continuation.title}</span>
      </button>
    </div>
  );
}
