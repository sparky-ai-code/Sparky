import { COMMANDER_IMAGE_ICON_MAX_BYTES } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";

import { COMMANDER_MASCOT_ICONS } from "./commanderMascots";

describe("Commander mascot choices", () => {
  it("provides distinct, supported square PNG payloads for the icon upload flow", () => {
    expect(new Set(COMMANDER_MASCOT_ICONS.map((icon) => icon.id)).size).toBe(6);
    expect(new Set(COMMANDER_MASCOT_ICONS.map((icon) => icon.dataUrl)).size).toBe(6);
    for (const icon of COMMANDER_MASCOT_ICONS) {
      expect(icon.dataUrl).toMatch(/^data:image\/png;base64,/);
      const bytes = Uint8Array.from(atob(icon.dataUrl.split(",")[1]!), (char) =>
        char.charCodeAt(0),
      );
      expect(bytes.length).toBeLessThan(COMMANDER_IMAGE_ICON_MAX_BYTES);
      expect([...bytes.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
      const header = new DataView(bytes.buffer);
      expect(header.getUint32(16)).toBe(96);
      expect(header.getUint32(20)).toBe(96);
    }
  });
});
