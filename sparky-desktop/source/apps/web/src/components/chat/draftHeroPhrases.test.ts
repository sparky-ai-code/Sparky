import { describe, expect, it } from "vite-plus/test";

import {
  DRAFT_HERO_PHRASES,
  DRAFT_HERO_PROJECT_TOKEN,
  pickDraftHeroPhrase,
} from "./draftHeroPhrases";

describe("draftHeroPhrases", () => {
  it("has a non-empty list where every phrase keeps the project slot", () => {
    expect(DRAFT_HERO_PHRASES.length).toBeGreaterThan(0);
    for (const phrase of DRAFT_HERO_PHRASES) {
      expect(phrase).toContain(DRAFT_HERO_PROJECT_TOKEN);
    }
  });

  it("returns one of its entries when picking", () => {
    expect(DRAFT_HERO_PHRASES).toContain(pickDraftHeroPhrase());
    expect(DRAFT_HERO_PHRASES).toContain(pickDraftHeroPhrase(() => 0));
    expect(DRAFT_HERO_PHRASES).toContain(pickDraftHeroPhrase(() => 0.999999));
  });

  it("maps the random value to the first and last entries at the bounds", () => {
    expect(pickDraftHeroPhrase(() => 0)).toBe(DRAFT_HERO_PHRASES[0]);
    expect(pickDraftHeroPhrase(() => 0.999999)).toBe(
      DRAFT_HERO_PHRASES[DRAFT_HERO_PHRASES.length - 1],
    );
  });
});
