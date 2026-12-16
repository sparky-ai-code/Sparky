import { useMemo, useRef, useState } from "react";
import {
  handoffChoices,
  handoffScope,
  previewHandoff,
  THREAD_HANDOFF_MAX_CHARS,
  type HandoffChoice,
} from "../../selectiveHandoff";
import { continueWithSelectedContext, type NewDraftHandler } from "../../threadHandoff";
import type { Thread } from "../../types";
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
import { Textarea } from "../ui/textarea";

export function SelectiveHandoffDialog({
  thread,
  projectName,
  logicalProjectKey,
  handleNewThread,
  onClose,
}: {
  thread: Thread;
  projectName: string;
  logicalProjectKey: string;
  handleNewThread: NewDraftHandler;
  onClose: () => void;
}) {
  const [scope] = useState(() => handoffScope(thread));
  const choices = useMemo(() => handoffChoices(thread), [thread]);
  const [picked, setPicked] = useState<readonly HandoffChoice[]>([]);
  const [assignment, setAssignment] = useState("");
  const [issue, setIssue] = useState("");
  const [opening, setOpening] = useState(false);
  const pending = useRef(false);
  const selection = { scope, choices: picked, assignment };
  const review = previewHandoff(handoffScope(thread), choices, selection);

  async function openDraft() {
    if (pending.current || "issue" in review) return;
    pending.current = true;
    setOpening(true);
    try {
      const result = await continueWithSelectedContext({
        thread,
        selection,
        handleNewThread,
        logicalProjectKey,
      });
      if ("issue" in result) setIssue(result.issue);
      else onClose();
    } catch {
      setIssue("Could not open the new draft. Check your project drafts before trying again.");
    } finally {
      pending.current = false;
      setOpening(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending.current) onClose();
      }}
    >
      <DialogPopup className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Choose handoff context</DialogTitle>
          <DialogDescription>
            New draft in <strong>{projectName}</strong> · {thread.branch ?? "current checkout"} ·{" "}
            {thread.modelSelection.instanceId} / {thread.modelSelection.model}. Switch models in the
            composer before sending. Nothing runs or sends now.
          </DialogDescription>
        </DialogHeader>
        <DialogPanel className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Choose recent visible messages, reported tool statuses or project file names. No file
            contents, logs or attachments. Check your selection for sensitive text.
          </p>
          {choices.length === 0 ? (
            <p className="text-sm">No eligible context in the current chat.</p>
          ) : (
            <div className="max-h-52 space-y-3 overflow-y-auto rounded-lg border p-3">
              {(["Messages", "Tool status", "File references"] as const).map((group) => {
                const items = choices.filter((item) => item.group === group);
                if (!items.length) return null;
                return (
                  <fieldset key={group} disabled={opening} className="min-w-0 space-y-1">
                    <legend className="text-xs font-medium text-muted-foreground">{group}</legend>
                    {items.map((item) => (
                      <label
                        key={item.key}
                        className="flex cursor-pointer items-start gap-2 rounded-md px-1 py-1.5 text-sm hover:bg-accent"
                      >
                        <input
                          type="checkbox"
                          className="mt-1 shrink-0"
                          checked={picked.some((choice) => choice.key === item.key)}
                          onChange={(event) => {
                            const checked = event.currentTarget.checked;
                            setIssue("");
                            setPicked((previous) =>
                              checked
                                ? [...previous, item]
                                : previous.filter((choice) => choice.key !== item.key),
                            );
                          }}
                        />
                        <span className="min-w-0">
                          <span className="block text-xs text-muted-foreground">{item.label}</span>
                          <span className="line-clamp-2 break-words">{item.text}</span>
                        </span>
                      </label>
                    ))}
                  </fieldset>
                );
              })}
            </div>
          )}
          <label className="block space-y-1 text-sm">
            <span className="font-medium">New task (optional)</span>
            <Textarea
              disabled={opening}
              maxLength={THREAD_HANDOFF_MAX_CHARS}
              value={assignment}
              onChange={(event) => {
                setIssue("");
                setAssignment(event.currentTarget.value);
              }}
              placeholder="What should the next chat work on?"
            />
          </label>
          {"prompt" in review ? (
            <section aria-label="Draft preview" className="space-y-2">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Exact draft · {picked.length} selected</span>
                <span>
                  {review.prompt.length} / {THREAD_HANDOFF_MAX_CHARS}
                </span>
              </div>
              <pre className="max-h-52 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-xs">
                {review.prompt}
              </pre>
            </section>
          ) : (
            <p role="status" className="text-sm text-muted-foreground">
              {review.issue}
            </p>
          )}
          {issue && (
            <p role="alert" className="text-sm text-destructive">
              {issue}
            </p>
          )}
        </DialogPanel>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={opening} onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={opening || "issue" in review}
            onClick={() => void openDraft()}
          >
            {opening ? "Opening…" : "Open draft"}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
