import { describe, expect, it } from "vite-plus/test";

import { formatNotificationBadgeLabel, isWindowsUserAgent } from "./notificationBadgeIcon";

describe("formatNotificationBadgeLabel", () => {
  it("shows exact counts up to nine", () => {
    expect(formatNotificationBadgeLabel(1)).toBe("1");
    expect(formatNotificationBadgeLabel(9)).toBe("9");
  });

  it("collapses larger counts so they fit the icon", () => {
    expect(formatNotificationBadgeLabel(10)).toBe("9+");
    expect(formatNotificationBadgeLabel(120)).toBe("9+");
  });
});

describe("isWindowsUserAgent", () => {
  it("detects Windows user agents only", () => {
    expect(isWindowsUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe(true);
    expect(isWindowsUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)")).toBe(false);
  });
});
