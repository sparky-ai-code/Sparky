import { describe, expect, it } from "vite-plus/test";

import {
  compareSemverVersions,
  normalizeSemverVersion,
  parseSemver,
  satisfiesSemverRange,
} from "./semver.ts";

describe("semver helpers", () => {
  it("matches supported range groups", () => {
    const range = "^22.16 || ^23.11 || >=24.10";

    expect(satisfiesSemverRange("22.16.0", range)).toBe(true);
    expect(satisfiesSemverRange("23.11.1", range)).toBe(true);
    expect(satisfiesSemverRange("24.10.0", range)).toBe(true);
    expect(satisfiesSemverRange("22.15.9", range)).toBe(false);
    expect(satisfiesSemverRange("23.10.9", range)).toBe(false);
    expect(satisfiesSemverRange("24.9.9", range)).toBe(false);
  });

  it("normalizes versions with a missing patch segment", () => {
    expect(normalizeSemverVersion("2.1")).toBe("2.1.0");
  });

  it("adds a missing patch before the full prerelease and build suffix", () => {
    expect(normalizeSemverVersion("v2.1-rc-hotfix.5+linux-x64")).toBe(
      "v2.1.0-rc-hotfix.5+linux-x64",
    );
    expect(normalizeSemverVersion("2.1+build.7")).toBe("2.1.0+build.7");
  });

  it("compares the entire prerelease even when an identifier contains a hyphen", () => {
    expect(compareSemverVersions("1.0.0-rc-hotfix.5", "1.0.0-rc-hotfix.10")).toBeLessThan(0);
  });

  it("compares timestamp-sized prerelease identifiers without losing precision", () => {
    const earlier = "1.2.3-nightly.20261214083812000+linux";
    const later = "1.2.3-nightly.20261214083812001+mac";
    expect(compareSemverVersions(earlier, later)).toBeLessThan(0);
    expect(compareSemverVersions(later, earlier)).toBeGreaterThan(0);
    expect(compareSemverVersions(earlier, earlier)).toBe(0);
  });

  it("rejects empty prerelease identifiers instead of treating them as a release", () => {
    expect(parseSemver("1.2.3-+linux")).toBe(null);
    expect(parseSemver("1.2.3-rc..1+linux")).toBe(null);
    expect(parseSemver("1.2.3-rc.")).toBe(null);
  });

  it("orders nonnumeric prerelease identifiers by ASCII rather than locale", () => {
    expect(compareSemverVersions("1.0.0-A", "1.0.0-a")).toBeLessThan(0);
  });

  it("ignores build metadata without falling back to lexical version comparison", () => {
    expect(compareSemverVersions("2.1.9+win-x64", "2.1.10")).toBeLessThan(0);
    expect(compareSemverVersions("2.1.9+win-x64", "2.1.9")).toBe(0);
    expect(compareSemverVersions("2.1.9-rc.5+linux-x64", "2.1.9-rc.5+win-x64")).toBe(0);
  });

  it("rejects malformed build metadata instead of dropping arbitrary suffixes", () => {
    expect(parseSemver("2.1.9+")).toBe(null);
    expect(parseSemver("2.1.9+build..7")).toBe(null);
    expect(parseSemver("2.1.9+linux+win")).toBe(null);
  });

  it("compares prerelease versions before stable versions", () => {
    expect(compareSemverVersions("2.1.111-beta.1", "2.1.111")).toBeLessThan(0);
  });

  it("falls back to lexical comparison for malformed numeric segments", () => {
    expect(compareSemverVersions("1.2.3abc", "1.2.10")).toBeGreaterThan(0);
  });

  it("supports comparison comparators", () => {
    expect(satisfiesSemverRange("24.9.0", ">=24.0 <24.10")).toBe(true);
    expect(satisfiesSemverRange("24.10.0", ">=24.0 <24.10")).toBe(false);
  });

  it("honors caret range upper bounds for zero-major versions", () => {
    expect(satisfiesSemverRange("0.2.3", "^0.2.3")).toBe(true);
    expect(satisfiesSemverRange("0.2.9", "^0.2.3")).toBe(true);
    expect(satisfiesSemverRange("0.3.0", "^0.2.3")).toBe(false);
    expect(satisfiesSemverRange("0.5.0", "^0.2.3")).toBe(false);
    expect(satisfiesSemverRange("0.0.3", "^0.0.3")).toBe(true);
    expect(satisfiesSemverRange("0.0.4", "^0.0.3")).toBe(false);
  });

  it("rejects invalid versions and unsupported range syntax", () => {
    expect(satisfiesSemverRange("not-a-version", ">=24.0")).toBe(false);
    expect(satisfiesSemverRange("24.10.0", "~24.10")).toBe(false);
  });

  it("keeps the range checker stringifiable and executable as plain JavaScript", () => {
    const source = satisfiesSemverRange.toString();
    const recreated = Function(`return (${source});`)() as typeof satisfiesSemverRange;

    expect(source).toContain("function satisfiesSemverRange");
    expect(source).not.toContain(": string");
    expect(source).not.toContain(": boolean");
    expect(recreated("24.10.0", ">=24.10")).toBe(true);
    expect(recreated("24.9.9", ">=24.10")).toBe(false);
  });
});
