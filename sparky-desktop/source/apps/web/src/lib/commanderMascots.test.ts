import { createHash } from "node:crypto";
import { COMMANDER_IMAGE_ICON_MAX_BYTES } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";

import { COMMANDER_MASCOT_ICONS } from "./commanderMascots";

describe("Commander mascot choices", () => {
  it("provides distinct, supported square PNG payloads for the icon upload flow", () => {
    expect(COMMANDER_MASCOT_ICONS).toHaveLength(16);
    expect(COMMANDER_MASCOT_ICONS[0]?.id).toBe("spark");
    expect(new Set(COMMANDER_MASCOT_ICONS.map((icon) => icon.id)).size).toBe(16);
    expect(new Set(COMMANDER_MASCOT_ICONS.map((icon) => icon.label)).size).toBe(16);
    expect(new Set(COMMANDER_MASCOT_ICONS.map((icon) => icon.dataUrl)).size).toBe(16);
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

  it("keeps the original six PNGs so stored icons still select their preset", () => {
    const legacyDigests = {
      spark: "513f52890e43c5b1bb224e4168a61bd7d7ddcd84d1f44537777ae9117a29aa10",
      nova: "659728c4fa32513c7c28cb258aba78339b55c3677822092c43bed5a566566bb1",
      circuit: "066b4b3a1fc861ca197e90f917dd98960fef9a0db328431ea2d30f61376c4b21",
      comet: "ed9d8583ef1156660cec18d2e2e40d65ea6fcd998cc4b2686b92f5c63f1a874f",
      tide: "ce77b05637d68bc5d65781e9ed8b864955a2be150a72fa528708adc69f54b38a",
      ember: "4041a77778c7fa403b5bea5423dcfc8c6ca7d34fdba3998805a999ace762e8b1",
    } as const;
    for (const [id, digest] of Object.entries(legacyDigests)) {
      const icon = COMMANDER_MASCOT_ICONS.find((item) => item.id === id);
      expect(icon).toBeDefined();
      const data = Buffer.from(icon!.dataUrl.split(",")[1]!, "base64");
      expect(createHash("sha256").update(data).digest("hex")).toBe(digest);
    }
  });
});
