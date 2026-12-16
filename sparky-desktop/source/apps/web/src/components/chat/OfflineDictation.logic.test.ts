import { describe, expect, it } from "vite-plus/test";
import { appendDictationText } from "./OfflineDictation.logic";

describe("offline dictation inserts text without replacing the draft", () => {
  it("inserts clean text, preserving existing whitespace", () => {
    expect(appendDictationText("", " Hello ")).toBe("Hello");
    expect(appendDictationText("Ask about", "the build")).toBe("Ask about the build");
    expect(appendDictationText("One\n", "Two")).toBe("One\nTwo");
    expect(appendDictationText("Draft", "  ")).toBe("Draft");
    expect(appendDictationText("النص", "الجديد")).toBe("النص الجديد");
  });
});
