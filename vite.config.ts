// Git hooks run from the repo root, which is not a pnpm workspace package.
// Format staged files with the workspace's own `vp fmt` (sparky-desktop/source/vite.config.ts).
// The command runs from that directory, so strip the workspace prefix from each staged path.
export default {
  staged: {
    "sparky-desktop/source/**/*.{ts,tsx,js,jsx,mjs,cjs,json,md,css}":
      "sh -c 'cd sparky-desktop/source && for f in \"$@\"; do echo \"${f#sparky-desktop/source/}\"; done | xargs ./node_modules/.bin/vp fmt' _",
  },
};
