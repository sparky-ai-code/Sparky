import { describe, expect, it } from "vite-plus/test";

import { AcpRequestError, acpErrorDetail } from "./openCodeAcp.ts";

describe("acpErrorDetail", () => {
  it("returns the provider's own text from a string data field", () => {
    expect(
      acpErrorDetail({ message: "Internal error", data: "Upstream request failed: Model is unavailable." }),
    ).toBe("Upstream request failed: Model is unavailable.");
  });

  it("reads message, details, or detail from an object data field", () => {
    expect(acpErrorDetail({ message: "Internal error", data: { message: "Rate limited" } })).toBe(
      "Rate limited",
    );
    expect(acpErrorDetail({ message: "Internal error", data: { details: "Quota exceeded" } })).toBe(
      "Quota exceeded",
    );
  });

  it("returns undefined when there is no data or it only repeats the message", () => {
    expect(acpErrorDetail({ message: "Internal error" })).toBeUndefined();
    expect(acpErrorDetail({ message: "Internal error", data: { message: "Internal error" } })).toBeUndefined();
    expect(acpErrorDetail({ message: "Internal error", data: { code: 42 } })).toBeUndefined();
  });
});

describe("AcpRequestError", () => {
  it("names the method and includes the provider's detail", () => {
    const error = new AcpRequestError("session/prompt", {
      code: -32603,
      message: "Internal error",
      data: "Upstream request failed: Model is unavailable.",
    });
    expect(error.message).toBe(
      "session/prompt failed: Internal error (Upstream request failed: Model is unavailable.)",
    );
  });

  it("keeps the plain message when there is no detail", () => {
    const error = new AcpRequestError("session/prompt", { message: "Internal error" });
    expect(error.message).toBe("session/prompt failed: Internal error");
  });
});
