import { memo, useEffect, useReducer, useRef } from "react";
import { cn } from "~/lib/utils";
import { WidgetCard, WidgetKeycap, WidgetPager } from "./WidgetCard";
import {
  OTHER_OPTION_ID,
  buildResolution,
  canAdvance,
  goTo,
  initialQuestionsState,
  isLastQuestion,
  moveSelection,
  selectOption,
  setOtherText,
  skipQuestion,
  widgetKeyAction,
  type QuestionsWidgetState,
} from "./questionsWidget.logic";
import type { QuestionsWidgetPayload, WidgetResolution } from "./types";

type Action =
  | { type: "select"; questionId: string; optionId: string }
  | { type: "other"; questionId: string; text: string }
  | { type: "move"; payload: QuestionsWidgetPayload; delta: 1 | -1 }
  | { type: "go"; payload: QuestionsWidgetPayload; index: number }
  | { type: "skip"; questionId: string };

function reducer(state: QuestionsWidgetState, action: Action): QuestionsWidgetState {
  switch (action.type) {
    case "select":
      return selectOption(state, action.questionId, action.optionId);
    case "other":
      return setOtherText(state, action.questionId, action.text);
    case "move": {
      const question = action.payload.questions[state.index];
      return question ? moveSelection(state, question, action.delta) : state;
    }
    case "go":
      return goTo(state, action.payload, action.index);
    case "skip":
      return skipQuestion(state, action.questionId);
  }
}

function isEditable(target: EventTarget | null) {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

export const QuestionsWidget = memo(function QuestionsWidget({
  payload,
  disabled = false,
  onResolve,
}: {
  payload: QuestionsWidgetPayload;
  disabled?: boolean | undefined;
  onResolve: (resolution: WidgetResolution) => void;
}) {
  const [state, dispatch] = useReducer(reducer, undefined, initialQuestionsState);
  const otherInputRef = useRef<HTMLInputElement>(null);
  const total = payload.questions.length;
  const question = payload.questions[state.index];
  const last = isLastQuestion(state, payload);
  const advanceable = canAdvance(state, payload);
  const draft = question ? state.drafts[question.id] : undefined;
  const otherSelected = draft?.optionId === OTHER_OPTION_ID;

  // Finish: Next/Submit commits the current draft; Skip marks the question skipped first.
  const finish = (finalState: QuestionsWidgetState) =>
    onResolve(buildResolution(finalState, payload));
  const next = () => {
    if (disabled || !advanceable) return;
    if (last) finish(state);
    else dispatch({ type: "go", payload, index: state.index + 1 });
  };
  const skip = () => {
    if (disabled || !question) return;
    const skippedState = skipQuestion(state, question.id);
    if (last) finish(skippedState);
    else {
      dispatch({ type: "skip", questionId: question.id });
      dispatch({ type: "go", payload, index: state.index + 1 });
    }
  };

  const latest = useRef({ next, dispatch, question });
  latest.current = { next, dispatch, question };

  useEffect(() => {
    if (otherSelected) otherInputRef.current?.focus();
  }, [otherSelected, state.index]);

  useEffect(() => {
    if (disabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const action = widgetKeyAction({
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        inEditable: isEditable(event.target),
      });
      if (!action) return;
      event.preventDefault();
      if (action === "next") latest.current.next();
      else {
        latest.current.dispatch({
          type: "move",
          payload,
          delta: action === "move-down" ? 1 : -1,
        });
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [disabled, payload]);

  if (!question) return null;

  const rows = [
    ...question.options.map((option) => ({
      id: option.id,
      label: option.label,
      description: option.description,
    })),
    ...(question.allowOther
      ? [{ id: OTHER_OPTION_ID, label: "Other", description: undefined }]
      : []),
  ];

  return (
    <WidgetCard
      title={question.text}
      headerEnd={
        total > 1 ? (
          <WidgetPager
            index={state.index}
            total={total}
            onPrevious={() => dispatch({ type: "go", payload, index: state.index - 1 })}
            onNext={() => dispatch({ type: "go", payload, index: state.index + 1 })}
          />
        ) : null
      }
      footer={
        <>
          <button
            type="button"
            disabled={disabled}
            onClick={skip}
            className="h-[29px] rounded-lg bg-[#f1f1f1] px-3 text-[14px] text-foreground outline-none transition-colors hover:bg-[#e8e8e8] focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50 dark:bg-muted dark:hover:bg-accent"
          >
            Skip
          </button>
          <button
            type="button"
            disabled={disabled || !advanceable}
            onClick={next}
            className="flex h-[29px] items-center gap-2 rounded-lg bg-[#1a1a1a] pr-2 pl-3 text-[14px] text-white outline-none transition-colors hover:bg-black focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50 dark:bg-primary dark:text-primary-foreground"
          >
            {last ? "Submit" : "Next"}
            <span className="flex items-center gap-1" aria-hidden="true">
              <WidgetKeycap>Ctrl</WidgetKeycap>
              <WidgetKeycap>⏎</WidgetKeycap>
            </span>
          </button>
        </>
      }
    >
      <div role="radiogroup" aria-label={question.text}>
        {rows.map((row, rowIndex) => {
          const selected = draft?.optionId === row.id;
          return (
            <div
              key={row.id}
              className={cn(
                rowIndex > 0 && "border-t border-border",
                rowIndex === rows.length - 1 && "border-b-0",
              )}
            >
              <button
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={disabled}
                onClick={() =>
                  dispatch({ type: "select", questionId: question.id, optionId: row.id })
                }
                className="flex w-full items-start gap-[18px] px-[18px] py-[17px] text-left outline-none focus-visible:bg-muted/60 disabled:cursor-default"
              >
                <span
                  className={cn(
                    "mt-px flex size-5 shrink-0 items-center justify-center rounded-full border-[1.5px]",
                    selected
                      ? "border-[#2a7fe8] bg-[#2a7fe8]"
                      : "border-[#d4d4d4] dark:border-border",
                  )}
                >
                  {selected ? <span className="size-2 rounded-full bg-white" /> : null}
                </span>
                <span className="flex min-w-0 flex-col gap-[9px]">
                  <span className="text-[14px] text-foreground leading-[22px]">{row.label}</span>
                  {row.description ? (
                    <span className="text-[14px] text-muted-foreground leading-[18px]">
                      {row.description}
                    </span>
                  ) : null}
                </span>
              </button>
              {row.id === OTHER_OPTION_ID && selected ? (
                <div className="px-[18px] pb-3 pl-[56px]">
                  <input
                    ref={otherInputRef}
                    type="text"
                    aria-label="Other answer"
                    placeholder="Type your answer"
                    value={draft?.otherText ?? ""}
                    disabled={disabled}
                    onChange={(event) =>
                      dispatch({ type: "other", questionId: question.id, text: event.target.value })
                    }
                    className="h-8 w-full rounded-md border border-border bg-background px-2.5 text-[14px] text-foreground outline-none placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-ring/30"
                  />
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </WidgetCard>
  );
});
