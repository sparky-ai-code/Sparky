const ICON_SIZE = 32;
const BADGE_COLOR = "#dc2626";

/** Label drawn on the badge. Counts above nine collapse to "9+" so they fit the icon. */
export function formatNotificationBadgeLabel(count: number): string {
  return count > 9 ? "9+" : String(count);
}

export function isWindowsUserAgent(userAgent: string): boolean {
  return /windows/i.test(userAgent);
}

/**
 * Draws the unread count as a PNG for the Windows taskbar overlay. Electron
 * cannot draw text onto the taskbar icon itself, so the renderer makes the image.
 */
export function renderNotificationBadgeDataUrl(count: number): string | null {
  if (count <= 0 || typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = ICON_SIZE;
  canvas.height = ICON_SIZE;
  const context = canvas.getContext("2d");
  if (!context) return null;

  const label = formatNotificationBadgeLabel(count);
  context.fillStyle = BADGE_COLOR;
  context.beginPath();
  context.arc(ICON_SIZE / 2, ICON_SIZE / 2, ICON_SIZE / 2, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = "#ffffff";
  context.font = `bold ${label.length > 1 ? 16 : 20}px system-ui, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(label, ICON_SIZE / 2, ICON_SIZE / 2 + 1);
  return canvas.toDataURL("image/png");
}
