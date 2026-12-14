// Only offer a direct download when the browser reports a supported desktop.
function desktopPlatform({ userAgent = "", maxTouchPoints = 0, userAgentData }) {
  if (userAgentData?.mobile || /\b(Android|CrOS|iPhone|iPad|iPod|Mobile|Windows Phone)\b/i.test(userAgent)) return null;

  // iPadOS can report the same desktop user agent as a Mac.
  if (/\bMacintosh\b/i.test(userAgent)) return maxTouchPoints > 1 ? null : "mac";

  if (/\b(arm64|aarch64)\b/i.test(userAgent)) return null;
  if (/\bWindows NT\b/i.test(userAgent) && /\b(Win64|WOW64|x64)\b/i.test(userAgent)) return "windows";
  if (/\bLinux\b/i.test(userAgent) && /\b(x86_64|amd64)\b/i.test(userAgent)) return "linux";
  return null;
}

export function enhanceInstaller(page, browser) {
  const platform = desktopPlatform(browser);
  if (!platform) return;

  const link = page.querySelector("[data-system-download]");
  const label = link.querySelector("[data-download-label]");
  const card = page.getElementById(`platform-${platform}`);

  // Both Apple Silicon and Intel Macs can report "Intel Mac OS X".
  if (platform === "mac") {
    link.href = card ? "#platform-mac" : "download.html#platform-mac";
    if (label) label.textContent = "Choose macOS installer";
    return;
  }

  link.href = `https://sparky.llc/get?platform=${platform}`;
  if (label) label.textContent = platform === "linux" ? "Download for Linux" : "Download for Windows";
  card?.classList.add("recommended");
}

if (typeof document !== "undefined") enhanceInstaller(document, navigator);
