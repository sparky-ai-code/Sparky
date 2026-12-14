import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { enhanceInstaller } from "./installer.js";

const macUA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
const linuxUA = "Mozilla/5.0 (X11; Linux x86_64)";
const windowsUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)";

// Inject browser signals instead of navigating to a live download URL.
function render(browser, isHomepage) {
  const recommended = [];
  const label = isHomepage ? { textContent: "Choose installer" } : null;
  const link = {
    href: isHomepage ? "download.html" : "#installers",
    querySelector: (selector) => selector === "[data-download-label]" ? label : null,
  };
  const page = {
    querySelector: (selector) => selector === "[data-system-download]" ? link : null,
    getElementById: (id) => isHomepage ? null : {
      classList: { add: (name) => recommended.push([id, name]) },
    },
  };
  enhanceInstaller(page, browser);
  return { href: link.href, label: label?.textContent, recommended };
}

test("the homepage and installer page agree on supported x64 desktops", () => {
  for (const [userAgent, platform, name] of [
    [linuxUA, "linux", "Linux"],
    [windowsUA, "windows", "Windows"],
    ["Mozilla/5.0 (Windows NT 10.0; WOW64)", "windows", "Windows"],
  ]) {
    const href = `https://sparky.llc/get?platform=${platform}`;
    assert.deepEqual(render({ userAgent }, true), { href, label: `Download for ${name}`, recommended: [] });
    assert.deepEqual(render({ userAgent }, false), { href, label: undefined, recommended: [[`platform-${platform}`, "recommended"]] });
  }
});

test("Mac browsers can choose their chip without an Apple Silicon recommendation", () => {
  const mac = { userAgent: macUA };
  assert.deepEqual(render(mac, true), { href: "download.html#platform-mac", label: "Choose macOS installer", recommended: [] });
  assert.deepEqual(render(mac, false), { href: "#platform-mac", label: undefined, recommended: [] });
});

test("mobile, unsupported and ambiguous devices keep the chooser", () => {
  for (const browser of [
    {},
    { userAgent: "Mozilla/5.0 (Linux; Android 15; x86_64) Mobile" },
    { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 16_2 like Mac OS X)" },
    { userAgent: macUA, maxTouchPoints: 5 },
    { userAgent: "Mozilla/5.0 (X11; CrOS x86_64)" },
    { userAgent: "Mozilla/5.0 (X11; Linux)" },
    { userAgent: "Mozilla/5.0 (X11; Linux aarch64)" },
    { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; ARM64)" },
    { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win32)" },
    { userAgent: linuxUA, userAgentData: { mobile: true } },
  ]) {
    assert.deepEqual(render(browser, true), { href: "download.html", label: "Choose installer", recommended: [] }, browser.userAgent);
    assert.deepEqual(render(browser, false), { href: "#installers", label: undefined, recommended: [] }, browser.userAgent);
  }
});

test("without JavaScript both pages still offer a chooser and explicit installers", () => {
  const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
  const home = read("index.html");
  const downloads = read("download.html");
  for (const page of [home, downloads]) {
    assert.match(page, /<script type="module" src="\.\/installer\.js"/);
    assert.match(page, /href="https:\/\/sparky\.llc\/get\?platform=windows"/);
    assert.match(page, /href="https:\/\/sparky\.llc\/get\?platform=linux"/);
  }
  assert.match(home, /data-system-download href="download\.html"/);
  assert.match(downloads, /data-system-download href="#installers"/);
  assert.match(downloads, /id="installers"/);
  assert.match(downloads, /id="platform-mac"/);
  assert.match(downloads, /platform=macos" aria-label="Download for macOS \(Apple Silicon\)"/);
  assert.match(downloads, /platform=macosintel" aria-label="Download for macOS \(Intel\)"/);
});
