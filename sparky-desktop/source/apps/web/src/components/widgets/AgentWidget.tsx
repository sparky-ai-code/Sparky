import { QuestionsWidget } from "./QuestionsWidget";
import { WidgetStatusPill } from "./WidgetCard";
import type { AgentWidgetPayload, WidgetResolution } from "./types";

/** Dispatches on `payload.kind`. Add new widget kinds here (see types.ts TODO). */
export function AgentWidget({
  payload,
  pending = true,
  disabled,
  onResolve,
}: {
  payload: AgentWidgetPayload;
  pending?: boolean;
  disabled?: boolean | undefined;
  onResolve: (resolution: WidgetResolution) => void;
}) {
  switch (payload.kind) {
    case "questions":
      return (
        <div className="mx-auto w-full max-w-3xl py-2">
          {pending ? <WidgetStatusPill /> : null}
          <QuestionsWidget payload={payload} disabled={disabled} onResolve={onResolve} />
        </div>
      );
  }
}
