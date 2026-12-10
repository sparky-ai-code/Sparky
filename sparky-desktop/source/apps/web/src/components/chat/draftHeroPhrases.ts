// Headline phrases for the new-thread hero. `{project}` marks where the
// dotted project selector is rendered, so every phrase keeps that styling.
export const DRAFT_HERO_PHRASES = [
  "What should we build in {project}?",
  "What are we making in {project} today?",
  "Where should we start in {project}?",
  "What shall we create in {project}?",
  "What's the next thing for {project}?",
  "What should we ship in {project}?",
  "What are we working on in {project} today?",
  "What idea should we explore in {project}?",
  "What should we fix or build in {project}?",
  "Where do we begin in {project}?",
] as const;

export const DRAFT_HERO_PROJECT_TOKEN = "{project}";

export function pickDraftHeroPhrase(random: () => number = Math.random): string {
  const index = Math.min(
    Math.floor(random() * DRAFT_HERO_PHRASES.length),
    DRAFT_HERO_PHRASES.length - 1,
  );
  return DRAFT_HERO_PHRASES[index]!;
}
