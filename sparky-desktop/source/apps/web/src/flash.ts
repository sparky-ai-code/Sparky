/**
 * Sparky Flash: a lighter build of Sparky with fewer features.
 *
 * Set `SPARKY_FLASH=1` when building or running the web app. `vite.config.ts`
 * turns it into `import.meta.env.VITE_SPARKY_FLASH` at build time, so code
 * gated on `isFlash` is removed from the Flash bundle. See FLASH.md.
 */
export const isFlash: boolean = import.meta.env.VITE_SPARKY_FLASH === "true";
