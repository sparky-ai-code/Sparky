/**
 * Sparky Flash: a lighter build of Sparky with fewer features.
 *
 * Set `SPARKY_FLASH=1` when building or running the web app. `vite.config.ts`
 * turns it into `import.meta.env.VITE_SPARKY_FLASH` at build time, so code
 * gated on `isFlash` is removed from the Flash bundle. See FLASH.md.
 */
export const isFlash: boolean = import.meta.env.VITE_SPARKY_FLASH === "true";

/** Settings sections that Sparky Flash keeps. Every other section is dropped. */
export const FLASH_SETTINGS_PATHS: ReadonlySet<string> = new Set([
  "/settings/general",
  "/settings/appearance",
  "/settings/models",
  "/settings/keybindings",
  "/settings/archived",
]);

/** True when `pathname` is a settings section that Flash hides and redirects. */
export function isFlashDroppedSettingsPath(pathname: string): boolean {
  return isFlash && pathname.startsWith("/settings/") && !FLASH_SETTINGS_PATHS.has(pathname);
}
