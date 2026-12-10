import type { PreviewAnnotationPayload, ProviderDriverKind, ServerProvider } from "@sparky/contracts";
import { applyClaudePromptEffortPrefix, resolvePromptInjectedEffort } from "@sparky/shared/model";
import { truncate } from "@sparky/shared/String";

import { appendPreviewAnnotationPrompt } from "../../lib/previewAnnotation";
import {
  appendElementContextsToPrompt,
  type ElementContextDraft,
  formatElementContextLabel,
} from "../../lib/elementContext";
import {
  appendTerminalContextsToPrompt,
  formatTerminalContextLabel,
  type TerminalContextDraft,
} from "../../lib/terminalContext";
import { getProviderModelCapabilities } from "../../providerModels";
import { appendReviewCommentsToPrompt, type ReviewCommentContext } from "../../reviewCommentContext";
import { replacePluginTokensWithNames } from "../plugins/pluginCatalog";

// Pure message-preparation helpers shared by the normal send path and the
// queue-for-next-turn path, so both turn the composer into the same payload.

export const IMAGE_ONLY_BOOTSTRAP_PROMPT =
  "[User attached one or more images without additional text. Respond using the conversation context and the attached image(s).]";

export function formatOutgoingPrompt(params: {
  provider: ProviderDriverKind;
  model: string | null;
  models: ReadonlyArray<ServerProvider["models"][number]>;
  effort: string | null;
  text: string;
}): string {
  const caps = getProviderModelCapabilities(params.models, params.model, params.provider);
  const promptEffort = resolvePromptInjectedEffort(caps, params.effort);
  return applyClaudePromptEffortPrefix(params.text, promptEffort);
}

/**
 * Builds the text sent to the provider: the prompt with terminal, element,
 * preview and review context appended, then the provider effort prefix.
 */
export function buildOutgoingMessageText(input: {
  prompt: string;
  terminalContexts: TerminalContextDraft[];
  elementContexts: ElementContextDraft[];
  previewAnnotations: PreviewAnnotationPayload[];
  reviewComments: ReviewCommentContext[];
  provider: ProviderDriverKind;
  model: string | null;
  models: ReadonlyArray<ServerProvider["models"][number]>;
  effort: string | null;
}): string {
  const messageTextWithContexts = appendElementContextsToPrompt(
    appendTerminalContextsToPrompt(input.prompt, input.terminalContexts),
    input.elementContexts,
  );
  const messageTextWithPreviewAnnotations = input.previewAnnotations.reduce(
    (text, annotation) => appendPreviewAnnotationPrompt(text, annotation),
    messageTextWithContexts,
  );
  const messageTextForSend = appendReviewCommentsToPrompt(
    messageTextWithPreviewAnnotations,
    input.reviewComments,
  );
  return formatOutgoingPrompt({
    provider: input.provider,
    model: input.model,
    models: input.models,
    effort: input.effort,
    text: messageTextForSend || IMAGE_ONLY_BOOTSTRAP_PROMPT,
  });
}

/** Thread title seed: the prompt, else a label for the first attachment, else a fallback. */
export function buildOutgoingTitle(input: {
  prompt: string;
  firstImageName: string | null;
  terminalContexts: TerminalContextDraft[];
  elementContexts: ElementContextDraft[];
}): string {
  let titleSeed = replacePluginTokensWithNames(input.prompt);
  if (!titleSeed) {
    if (input.firstImageName) {
      titleSeed = `Image: ${input.firstImageName}`;
    } else if (input.terminalContexts.length > 0) {
      titleSeed = formatTerminalContextLabel(input.terminalContexts[0]!);
    } else if (input.elementContexts.length > 0) {
      titleSeed = formatElementContextLabel(input.elementContexts[0]!);
    } else {
      titleSeed = "New thread";
    }
  }
  return truncate(titleSeed);
}

/** Rebuilds a composer image's File from its data URL, for restoring a queued draft. */
export async function dataUrlToFile(
  dataUrl: string,
  name: string,
  mimeType: string,
): Promise<File> {
  const blob = await (await fetch(dataUrl)).blob();
  return new File([blob], name, { type: mimeType });
}
