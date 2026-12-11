import { describe, expect, it } from "vite-plus/test";

import { readAloudErrorToastOptions } from "./readAloudErrorToast";

describe("readAloudErrorToastOptions", () => {
  it("keeps the real cause as the description so the toast shows it", () => {
    const options = readAloudErrorToastOptions("The speech model is unavailable (HTTP 503).");
    expect(options.title).toBe("Couldn't read aloud");
    expect(options.description).toBe("The speech model is unavailable (HTTP 503).");
  });

  it("never sets the tooltip style, which renders only the title and hides the cause", () => {
    expect(readAloudErrorToastOptions("boom")).not.toHaveProperty("data");
  });

  it("falls back to a generic cause when the message is blank", () => {
    expect(readAloudErrorToastOptions("   ").description).toBe("Speech synthesis failed.");
  });
});
