import { COMMANDER_LUCIDE_ICON_NAMES } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  COMMANDER_ICON_COMPONENTS,
  isCommanderIconName,
  pinCommandersToTop,
} from "./commanderSidebar.ts";

describe("pinCommandersToTop", () => {
  it("moves Commanders above other threads and keeps each group's order", () => {
    const items = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];
    const result = pinCommandersToTop(items, new Set(["c", "a"]));
    expect(result.map((item) => item.id)).toEqual(["a", "c", "b", "d"]);
  });

  it("returns the list unchanged when there are no Commanders", () => {
    const items = [{ id: "x" }, { id: "y" }];
    expect(pinCommandersToTop(items, new Set())).toEqual(items);
  });
});

describe("commander icons", () => {
  it("has a component for every curated icon name in the contracts", () => {
    for (const name of COMMANDER_LUCIDE_ICON_NAMES) {
      expect(COMMANDER_ICON_COMPONENTS[name], name).toBeTruthy();
    }
  });

  it("accepts only curated names", () => {
    expect(isCommanderIconName("rocket")).toBe(true);
    expect(isCommanderIconName("not-an-icon")).toBe(false);
  });
});
