import { EnvironmentId } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";

import { formatHeaderThreadTitle, shouldShowOpenInPicker } from "./ChatHeader";

describe("formatHeaderThreadTitle", () => {
  it("keeps titles of five words or fewer unchanged", () => {
    expect(formatHeaderThreadTitle("Fix login bug")).toBe("Fix login bug");
    expect(formatHeaderThreadTitle("one two three four five")).toBe("one two three four five");
  });

  it("cuts titles longer than five words to five words and appends three dots", () => {
    expect(formatHeaderThreadTitle("one two three four five six seven")).toBe(
      "one two three four five...",
    );
  });

  it("counts words on whitespace, collapsing repeated spaces", () => {
    expect(formatHeaderThreadTitle("one   two  three\tfour five six")).toBe(
      "one two three four five...",
    );
  });

  it("returns an empty or whitespace-only title unchanged", () => {
    expect(formatHeaderThreadTitle("")).toBe("");
    expect(formatHeaderThreadTitle("   ")).toBe("   ");
  });
});

describe("shouldShowOpenInPicker", () => {
  const primaryEnvironmentId = EnvironmentId.make("environment-primary");

  it("shows the picker for projects in the primary environment", () => {
    expect(
      shouldShowOpenInPicker({
        activeProjectName: "codething-mvp",
        activeThreadEnvironmentId: primaryEnvironmentId,
        primaryEnvironmentId,
      }),
    ).toBe(true);
  });

  it("hides the picker when hosted static mode has no primary environment", () => {
    expect(
      shouldShowOpenInPicker({
        activeProjectName: "codething-mvp",
        activeThreadEnvironmentId: EnvironmentId.make("environment-remote"),
        primaryEnvironmentId: null,
      }),
    ).toBe(false);
  });

  it("hides the picker for remote environments", () => {
    expect(
      shouldShowOpenInPicker({
        activeProjectName: "codething-mvp",
        activeThreadEnvironmentId: EnvironmentId.make("environment-remote"),
        primaryEnvironmentId,
      }),
    ).toBe(false);
  });

  it("hides the picker when there is no active project", () => {
    expect(
      shouldShowOpenInPicker({
        activeProjectName: undefined,
        activeThreadEnvironmentId: primaryEnvironmentId,
        primaryEnvironmentId,
      }),
    ).toBe(false);
  });

  it("hides the picker when the thread has no workspace environment", () => {
    expect(
      shouldShowOpenInPicker({
        activeProjectName: "codething-mvp",
        activeThreadEnvironmentId: undefined,
        primaryEnvironmentId,
      }),
    ).toBe(false);
  });
});
