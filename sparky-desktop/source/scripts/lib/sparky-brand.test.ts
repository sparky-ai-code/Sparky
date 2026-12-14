// @effect-diagnostics nodeBuiltinImport:off - Check the exact assets packaged by Electron.
import * as NodeFS from "node:fs";

import { PNG } from "pngjs";
import { describe, expect, it } from "vite-plus/test";

import { BRAND_ASSET_PATHS as assets } from "./brand-assets.ts";
import { WINDOWS_ICON_SIZES } from "./icon-export.ts";

const read = (path: string) => NodeFS.readFileSync(new URL(`../../${path}`, import.meta.url));

function checkArtwork(bytes: Buffer, size: number, inset = 0, source = false) {
  const { width, height, data } = PNG.sync.read(bytes);
  expect([width, height]).toEqual([size, size]);
  // Alpha-weight the original silhouette, not its bounds. In the composite
  // use the blue channel to distinguish white from amber, ignoring the glow
  // in the bottom fifth of the tile.
  let mass = 0,
    x = 0,
    y = 0;
  for (let row = 0; row < size; row++) {
    if (!source && row >= inset + (size - 2 * inset) * 0.8) break;
    for (let col = 0; col < size; col++) {
      const offset = (row * size + col) * 4;
      const weight = source
        ? data[offset + 3]!
        : Math.max(0, data[offset + 2]! - 185) * data[offset + 3]!;
      mass += weight;
      x += col * weight;
      y += row * weight;
    }
  }
  expect(mass).toBeGreaterThan(0);
  expect(Math.abs(x / mass - (size - 1) / 2)).toBeLessThan(1);
  expect(Math.abs(y / mass - (size - 1) / 2)).toBeLessThan(1);
  for (const pixel of [0, size - 1, size * (size - 1), size * size - 1]) {
    expect(data[pixel * 4 + 3]).toBeLessThan(12);
  }
}

describe("Sparky production artwork", () => {
  it("centers the master, loading artwork, compact logo, and desktop exports", () => {
    const master = read("assets/prod/sparky-logo-source.png");
    expect(master.equals(read("../../sparky-logo.png"))).toBe(true);
    checkArtwork(master, 1024, 0, true);
    checkArtwork(read("apps/web/public/sparky-logo.png"), 256);
    checkArtwork(read("apps/web/public/sparky-logo-compact.png"), 96);
    checkArtwork(read(assets.productionWebAppleTouchIconPng), 180);
    checkArtwork(read(assets.productionLinuxIconPng), 1024);
    checkArtwork(read(assets.productionMacIconPng), 1024, 100);
  });

  it("keeps the staged desktop resources in sync with packaging", () => {
    for (const folder of ["assets", "resources"]) {
      expect(
        read(`apps/desktop/${folder}/icon.png`).equals(read(assets.productionLinuxIconPng)),
      ).toBe(true);
      expect(
        read(`apps/desktop/${folder}/icon.ico`).equals(read(assets.productionWindowsIconIco)),
      ).toBe(true);
    }
    expect(
      read("apps/desktop/resources/icon.icns").equals(read("assets/prod/sparky-macos.icns")),
    ).toBe(true);
  });

  it("ships real transparent PNGs at every Windows icon size", () => {
    const ico = read(assets.productionWindowsIconIco);
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBe(WINDOWS_ICON_SIZES.length);
    WINDOWS_ICON_SIZES.forEach((size, index) => {
      const entry = 6 + index * 16;
      const start = ico.readUInt32LE(entry + 12);
      expect(ico[entry] || 256).toBe(size);
      const png = ico.subarray(start, start + ico.readUInt32LE(entry + 8));
      checkArtwork(png, size);
      if (size === 16) expect(png.equals(read(assets.productionWebFavicon16Png))).toBe(true);
      if (size === 32) expect(png.equals(read(assets.productionWebFavicon32Png))).toBe(true);
    });
  });

  it("includes standard and Retina renditions in the macOS fallback", () => {
    const icns = read("assets/prod/sparky-macos.icns");
    expect(icns.toString("ascii", 0, 4)).toBe("icns");
    expect(icns.readUInt32BE(4)).toBe(icns.length);
    const dimensions: Record<string, number> = {};
    for (let i = 8; i < icns.length; ) {
      const length = icns.readUInt32BE(i + 4);
      expect(length).toBeGreaterThan(8);
      const png = icns.subarray(i + 8, i + length);
      const size = png.readUInt32BE(16);
      checkArtwork(png, size, Math.round((size * 100) / 1024));
      dimensions[icns.toString("ascii", i, i + 4)] = size;
      i += length;
    }
    expect(dimensions).toEqual({
      icp4: 16,
      icp5: 32,
      icp6: 64,
      ic07: 128,
      ic08: 256,
      ic09: 512,
      ic10: 1024,
      ic11: 32,
      ic12: 64,
      ic13: 256,
      ic14: 512,
    });
  });
});
