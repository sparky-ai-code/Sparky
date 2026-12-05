/**
 * Typed payloads for interactive agent widgets rendered in the chat timeline.
 *
 * `AgentWidgetPayload` is a discriminated union on `kind`. To add a widget:
 *   1. add its payload interface here and extend the union,
 *   2. build it on top of `WidgetCard` in `widgets/`,
 *   3. add a case to `AgentWidget`.
 *
 * TODO (not built yet): `choice` (single pick, no pager), `confirm`
 * (yes/no with optional detail), `form` (multiple typed fields).
 */

export interface QuestionOption {
  id: string;
  label: string;
  description?: string;
}

export interface WidgetQuestion {
  id: string;
  text: string;
  options: ReadonlyArray<QuestionOption>;
  /** Appends an "Other" row that reveals a free-text input. */
  allowOther?: boolean;
}

export interface QuestionsWidgetPayload {
  kind: "questions";
  questions: ReadonlyArray<WidgetQuestion>;
}

export type AgentWidgetPayload = QuestionsWidgetPayload;

export type AgentWidgetKind = AgentWidgetPayload["kind"];

/** Answers keyed by question id. An empty record means the user skipped everything. */
export type QuestionAnswers = Record<string, string>;

export interface WidgetResolution {
  answers: QuestionAnswers;
  skipped: boolean;
}
