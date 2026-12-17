import { describe, expect, it } from "vite-plus/test";

import { markdownToSpeechText } from "./speechText";

describe("markdownToSpeechText", () => {
  it("normalizes multiline prose without losing ordinary punctuation or Unicode whitespace", () => {
    expect(
      markdownToSpeechText("  First paragraph.\r\n\r\n Wait ~ what? [Okay.]\nSecond step.  "),
    ).toBe("First paragraph. Wait ~ what? [Okay.] Second step.");
  });

  it("removes fenced code, Markdown links and images, HTML, and table delimiters together", () => {
    const message = [
      "# Build report",
      "~~~~txt",
      "Do not read this code.",
      "~~~",
      "Or this code.",
      "~~~~",
      "See [the docs](https://example.com/guide) and ![diagram](diagram.png).",
      "| Check | State |",
      "| :--- | ---: |",
      "| <b>Build</b> | Ready |",
    ].join("\r\n");
    expect(markdownToSpeechText(message)).toBe(
      "Build report See the docs and . Check State Build Ready",
    );
  });

  it("still handles standalone list markers, inline code, and pipe characters", () => {
    expect(markdownToSpeechText("1. First\n> Second\n- Third `x|y` | Tail")).toBe(
      "First Second Third x y Tail",
    );
  });

  it("keeps both comparisons when reading a range check", () => {
    const message = "Retry if latency < 10 ms or latency > 200 ms.";
    expect(markdownToSpeechText(message)).toBe(message);
  });

  it("keeps compact numeric comparisons in inline code", () => {
    expect(markdownToSpeechText("Check `n<0 or n>10` now.")).toBe("Check n<0 or n>10 now.");
  });

  it("does not consume text between a comparison and the next HTML tag", () => {
    expect(markdownToSpeechText("If x<limit, <strong>stop</strong> here.")).toBe(
      "If x<limit, stop here.",
    );
  });

  it("treats compact variable comparisons inside inline code as text", () => {
    expect(markdownToSpeechText("Check `x<low && y>high` before <em>sending.</em>")).toBe(
      "Check x<low && y>high before sending.",
    );
  });

  it("keeps angle brackets inside quoted attributes out of the spoken text", () => {
    expect(markdownToSpeechText('<span title="x < y && y > z">Result</span>')).toBe("Result");
    expect(markdownToSpeechText("<b title='n>0'>Ready</b>")).toBe("Ready");
  });

  it("still strips tags with attributes, closing tags, and line breaks", () => {
    expect(markdownToSpeechText('<span class="important">First</span><br/>Second')).toBe(
      "First Second",
    );
  });
});
