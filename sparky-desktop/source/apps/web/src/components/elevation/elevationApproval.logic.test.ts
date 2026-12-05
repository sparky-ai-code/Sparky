import { describe, expect, it } from "vite-plus/test";

import { formatElevationCommand } from "./elevationApproval.logic";

describe("formatElevationCommand", () => {
  it("shows the file and arguments unquoted when they have no spaces", () => {
    expect(formatElevationCommand("C:\Windows\System32\sc.exe", ["query", "Spooler"])).toBe(
      "C:\Windows\System32\sc.exe query Spooler",
    );
  });

  it("quotes arguments containing spaces or quotes", () => {
    expect(
      formatElevationCommand("C:\Tools\app.exe", ["--name", "My Service", 'say "hi"', ""]),
    ).toBe('C:\Tools\app.exe --name "My Service" "say \\"hi\\"" ""');
  });
});
