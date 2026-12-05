import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";

import { AgentWidget } from "./AgentWidget";
import { questionsPayloadFromPendingInput } from "./pendingInputAdapter";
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
} from "./questionsWidget.logic";
import type { QuestionsWidgetPayload } from "./types";

const payload: QuestionsWidgetPayload = {
  kind: "questions",
  questions: [
    {
      id: "energy",
      text: "How would you describe your energy level right now?",
      allowOther: true,
      options: [
        { id: "wired", label: "Wired", description: "High energy, hard to sit still" },
        { id: "steady", label: "Steady", description: "Okay and even" },
      ],
    },
    { id: "sleep", text: "How did you sleep?", options: [{ id: "ok", label: "Okay" }] },
  ],
};

describe("questions widget logic", () => {
  it("pages between questions and clamps at the ends", () => {
    let state = initialQuestionsState();
    expect(state.index).toBe(0);
    expect(goTo(state, payload, -1).index).toBe(0);
    state = goTo(state, payload, 1);
    expect(state.index).toBe(1);
    expect(isLastQuestion(state, payload)).toBe(true);
    expect(goTo(state, payload, 5).index).toBe(1);
  });

  it("only allows Next once the current question has an answer", () => {
    let state = initialQuestionsState();
    expect(canAdvance(state, payload)).toBe(false);
    state = selectOption(state, "energy", "wired");
    expect(canAdvance(state, payload)).toBe(true);
  });

  it("Skip omits the answer and an all-skipped set resolves as skipped", () => {
    let state = skipQuestion(initialQuestionsState(), "energy");
    state = skipQuestion(state, "sleep");
    expect(buildResolution(state, payload)).toEqual({ answers: {}, skipped: true });
  });

  it("Other requires non-empty text and sends the free-text answer", () => {
    let state = selectOption(initialQuestionsState(), "energy", OTHER_OPTION_ID);
    expect(canAdvance(state, payload)).toBe(false);
    state = setOtherText(state, "energy", "  Buzzing  ");
    expect(canAdvance(state, payload)).toBe(true);
    expect(buildResolution(state, payload).answers).toEqual({ energy: "Buzzing" });
  });

  it("builds the answer payload keyed by question id with option labels", () => {
    let state = selectOption(initialQuestionsState(), "energy", "steady");
    state = selectOption(goTo(state, payload, 1), "sleep", "ok");
    expect(buildResolution(state, payload)).toEqual({
      answers: { energy: "Steady", sleep: "Okay" },
      skipped: false,
    });
  });

  it("arrow movement selects the next/previous option including Other", () => {
    const question = payload.questions[0]!;
    let state = moveSelection(initialQuestionsState(), question, 1);
    expect(state.drafts.energy?.optionId).toBe("wired");
    state = moveSelection(moveSelection(state, question, 1), question, 1);
    expect(state.drafts.energy?.optionId).toBe(OTHER_OPTION_ID);
    expect(moveSelection(state, question, 1).drafts.energy?.optionId).toBe(OTHER_OPTION_ID);
    expect(moveSelection(initialQuestionsState(), question, -1).drafts.energy?.optionId).toBe(
      OTHER_OPTION_ID,
    );
  });

  it("maps keyboard shortcuts", () => {
    const base = { ctrlKey: false, metaKey: false, altKey: false, inEditable: false };
    expect(widgetKeyAction({ ...base, key: "Enter", ctrlKey: true })).toBe("next");
    expect(widgetKeyAction({ ...base, key: "Enter", ctrlKey: true, inEditable: true })).toBe(
      "next",
    );
    expect(widgetKeyAction({ ...base, key: "ArrowDown" })).toBe("move-down");
    expect(widgetKeyAction({ ...base, key: "ArrowUp" })).toBe("move-up");
    expect(widgetKeyAction({ ...base, key: "ArrowDown", inEditable: true })).toBeNull();
    expect(widgetKeyAction({ ...base, key: "Enter" })).toBeNull();
  });
});

describe("AgentWidget", () => {
  it("renders pill, header, pager, options, Other and footer hints", () => {
    const markup = renderToStaticMarkup(<AgentWidget payload={payload} onResolve={() => {}} />);
    expect(markup).toContain("Needs your input");
    expect(markup).toContain("How would you describe your energy level right now?");
    expect(markup).toContain("1 of 2");
    expect(markup).toContain("High energy, hard to sit still");
    expect(markup).toContain("Other");
    expect(markup).toContain("Skip");
    expect(markup).toContain("Next");
    expect(markup).toContain("Ctrl");
    expect(markup).toMatch(/aria-label="Previous question"[^>]*disabled/);
  });

  it("maps provider pending input onto the widget payload", () => {
    const widget = questionsPayloadFromPendingInput({
      requestId: "r1" as never,
      createdAt: "2026-01-01T00:00:00.000Z",
      questions: [
        {
          id: "q1",
          header: "H",
          question: "Pick?",
          multiSelect: false,
          options: [
            { label: "A", description: "A" },
            { label: "B", description: "desc" },
          ],
        },
      ],
    });
    expect(widget.questions[0]).toMatchObject({
      id: "q1",
      text: "Pick?",
      allowOther: true,
      options: [
        { id: "A", label: "A" },
        { id: "B", label: "B", description: "desc" },
      ],
    });
  });
});
