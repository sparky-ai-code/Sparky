import * as Schema from "effect/Schema";

import { ModelSelection } from "./orchestration.ts";

/**
 * A one-shot reply generated on the local machine with the caller's own
 * provider instance (for example, their ChatGPT or Claude subscription login).
 * The reply is not a chat thread: no repository access, no tools, nothing saved.
 */
export const ChatReplyGenerationInput = Schema.Struct({
  modelSelection: ModelSelection,
  systemPrompt: Schema.String.check(Schema.isMaxLength(20_000)),
  prompt: Schema.String.check(Schema.isMaxLength(20_000)),
});
export type ChatReplyGenerationInput = typeof ChatReplyGenerationInput.Type;

export const ChatReplyGenerationResult = Schema.Struct({
  text: Schema.String,
});
export type ChatReplyGenerationResult = typeof ChatReplyGenerationResult.Type;
