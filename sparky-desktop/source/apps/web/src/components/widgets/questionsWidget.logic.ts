import type { QuestionsWidgetPayload, WidgetQuestion, WidgetResolution } from "./types";

export const OTHER_OPTION_ID = "__other__";

export interface QuestionDraft {
  optionId?: string;
  otherText?: string;
  skipped?: boolean;
}

export interface QuestionsWidgetState {
  index: number;
  drafts: Record<string, QuestionDraft>;
}

export const initialQuestionsState = (): QuestionsWidgetState => ({ index: 0, drafts: {} });

export function optionIdsFor(question: WidgetQuestion): string[] {
  const ids = question.options.map((option) => option.id);
  if (question.allowOther) ids.push(OTHER_OPTION_ID);
  return ids;
}

export function resolveAnswer(question: WidgetQuestion, draft: QuestionDraft | undefined) {
  if (!draft || draft.skipped || !draft.optionId) return null;
  if (draft.optionId === OTHER_OPTION_ID) {
    const text = draft.otherText?.trim();
    return text ? text : null;
  }
  return question.options.find((option) => option.id === draft.optionId)?.label ?? null;
}

export function selectOption(
  state: QuestionsWidgetState,
  questionId: string,
  optionId: string,
): QuestionsWidgetState {
  const previous = state.drafts[questionId];
  return {
    ...state,
    drafts: {
      ...state.drafts,
      [questionId]: {
        optionId,
        ...(optionId === OTHER_OPTION_ID && previous?.otherText
          ? { otherText: previous.otherText }
          : {}),
      },
    },
  };
}

export function setOtherText(
  state: QuestionsWidgetState,
  questionId: string,
  otherText: string,
): QuestionsWidgetState {
  return {
    ...state,
    drafts: { ...state.drafts, [questionId]: { optionId: OTHER_OPTION_ID, otherText } },
  };
}

/** Moves the selection by `delta` (wrapping is intentionally disabled). */
export function moveSelection(
  state: QuestionsWidgetState,
  question: WidgetQuestion,
  delta: 1 | -1,
): QuestionsWidgetState {
  const ids = optionIdsFor(question);
  if (ids.length === 0) return state;
  const current = state.drafts[question.id]?.optionId;
  const currentIndex = current ? ids.indexOf(current) : -1;
  const nextIndex =
    currentIndex === -1
      ? delta === 1
        ? 0
        : ids.length - 1
      : Math.min(ids.length - 1, Math.max(0, currentIndex + delta));
  return selectOption(state, question.id, ids[nextIndex]!);
}

export function goTo(
  state: QuestionsWidgetState,
  payload: QuestionsWidgetPayload,
  index: number,
): QuestionsWidgetState {
  const clamped = Math.max(0, Math.min(payload.questions.length - 1, index));
  return clamped === state.index ? state : { ...state, index: clamped };
}

export function skipQuestion(
  state: QuestionsWidgetState,
  questionId: string,
): QuestionsWidgetState {
  return { ...state, drafts: { ...state.drafts, [questionId]: { skipped: true } } };
}

export function isLastQuestion(state: QuestionsWidgetState, payload: QuestionsWidgetPayload) {
  return state.index >= payload.questions.length - 1;
}

export function canAdvance(state: QuestionsWidgetState, payload: QuestionsWidgetPayload) {
  const question = payload.questions[state.index];
  return question ? resolveAnswer(question, state.drafts[question.id]) !== null : false;
}

/** Builds the payload sent back to the agent. Unanswered/skipped questions are omitted. */
export function buildResolution(
  state: QuestionsWidgetState,
  payload: QuestionsWidgetPayload,
): WidgetResolution {
  const answers: Record<string, string> = {};
  for (const question of payload.questions) {
    const answer = resolveAnswer(question, state.drafts[question.id]);
    if (answer !== null) answers[question.id] = answer;
  }
  return { answers, skipped: Object.keys(answers).length === 0 };
}

export type WidgetKeyAction = "next" | "move-down" | "move-up" | null;

/** Ctrl/Cmd+Enter presses Next from anywhere; arrows move selection outside editable fields. */
export function widgetKeyAction(input: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  inEditable: boolean;
}): WidgetKeyAction {
  if (input.key === "Enter" && (input.ctrlKey || input.metaKey)) return "next";
  if (input.altKey || input.ctrlKey || input.metaKey || input.inEditable) return null;
  if (input.key === "ArrowDown") return "move-down";
  if (input.key === "ArrowUp") return "move-up";
  return null;
}
