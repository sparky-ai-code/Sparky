import type { PendingUserInput } from "../../session-logic";
import type { QuestionsWidgetPayload } from "./types";

/** Maps the provider `user-input.requested` questions onto the widget payload. */
export function questionsPayloadFromPendingInput(input: PendingUserInput): QuestionsWidgetPayload {
  return {
    kind: "questions",
    questions: input.questions.map((question) => ({
      id: question.id,
      text: question.question,
      allowOther: true,
      options: question.options.map((option) => ({
        id: option.label,
        label: option.label,
        ...(option.description && option.description !== option.label
          ? { description: option.description }
          : {}),
      })),
    })),
  };
}
