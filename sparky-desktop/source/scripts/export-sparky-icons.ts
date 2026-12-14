#!/usr/bin/env node
// @effect-diagnostics nodeBuiltinImport:off - Offline artwork export, not part of app startup or packaging.

import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { BRAND_ASSET_PATHS as paths } from "./lib/brand-assets.ts";
import { encodePngIco, WINDOWS_ICON_SIZES } from "./lib/icon-export.ts";

function chunk(type: string, payload: Buffer) {
  const header = Buffer.alloc(8);
  header.write(type, "ascii");
  header.writeUInt32BE(payload.length + header.length, 4);
  return Buffer.concat([header, payload]);
}

// Center the entire square, never its bounding box. The transparent padding is
// intentional: the optical center of Sparky's asymmetric mark is not its bbox.
export function exportSparkyIcons(root: string) {
  const files = new Map<string, Buffer>();
  const magick = (args: string[], input?: Buffer) =>
    NodeChildProcess.execFileSync(
      "magick",
      [...args, "-strip", "-depth", "8", "-define", "png:compression-level=9", "png:-"],
      {
        cwd: root,
        input,
        maxBuffer: 8 * 1024 * 1024,
      },
    );
  const compose = (markWidth: number) =>
    magick([
      "assets/prod/sparky-gold-background.png",
      "(",
      "assets/prod/sparky-logo-source.png",
      "-channel",
      "RGB",
      "-evaluate",
      "set",
      "100%",
      "+channel",
      "-resize",
      String(markWidth),
      ")",
      "-gravity",
      "center",
      "-compose",
      "Over",
      "-composite",
      "(",
      "-size",
      "1254x1254",
      "xc:none",
      "-fill",
      "white",
      "-draw",
      "roundrectangle 0,0,1253,1253,276,276",
      ")",
      "-alpha",
      "set",
      "-compose",
      "CopyAlpha",
      "-composite",
    ]);
  const full = compose(590);
  const compact = compose(858);
  const resize = (source: Buffer, size: number, inset = 0) =>
    magick(
      [
        "png:-",
        "-resize",
        String(size - 2 * inset),
        ...(inset
          ? ["-background", "none", "-gravity", "center", "-extent", `${size}x${size}`]
          : []),
        ...(size >= 512 ? ["+dither", "-colors", "256"] : []),
      ],
      source,
    );

  const linux = resize(full, 1024);
  const mac = resize(full, 1024, 100);
  const windows = WINDOWS_ICON_SIZES.map((size) => ({
    size,
    contents: resize(size <= 48 ? compact : full, size),
  }));
  const ico = encodePngIco(windows);
  const macSizes: Record<string, number> = {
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
  };
  const renditions = new Map([[1024, mac]]);
  const entries = Object.entries(macSizes).map(([type, size]) => {
    const png =
      renditions.get(size) ??
      (size <= 32 ? resize(compact, size, Math.round((size * 100) / 1024)) : resize(mac, size));
    renditions.set(size, png);
    return chunk(type, png);
  });
  const icns = chunk("icns", Buffer.concat(entries));
  files.set(paths.productionLinuxIconPng, linux);
  files.set(paths.productionMacIconPng, mac);
  files.set("assets/prod/sparky-macos.icns", icns);
  files.set(paths.productionWindowsIconIco, ico);
  files.set(paths.productionWebFaviconIco, ico);
  files.set(paths.productionWebFavicon16Png, resize(compact, 16));
  files.set(paths.productionWebFavicon32Png, resize(compact, 32));
  files.set(paths.productionWebAppleTouchIconPng, resize(full, 180));
  files.set("apps/web/public/sparky-logo.png", resize(full, 256));
  files.set("apps/web/public/sparky-logo-compact.png", resize(compact, 96));
  for (const folder of ["assets", "resources"]) {
    files.set(`apps/desktop/${folder}/icon.png`, linux);
    files.set(`apps/desktop/${folder}/icon.ico`, ico);
  }
  files.set("apps/desktop/resources/icon.icns", icns);
  return files;
}

if (import.meta.main) {
  const root = NodePath.resolve(import.meta.dirname, "..");
  for (const [path, contents] of exportSparkyIcons(root))
    NodeFS.writeFileSync(NodePath.resolve(root, path), contents);
}
