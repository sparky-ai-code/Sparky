import { describe, expect, it } from "vite-plus/test";

import {
  addRecentSite,
  BROWSER_RECENTS_LIMIT,
  parseRecentSites,
  updateRecentSiteTitle,
} from "./browserRecents";

describe("addRecentSite", () => {
  it("puts the newest site first and keeps only three", () => {
    let sites = addRecentSite([], "https://a.example");
    sites = addRecentSite(sites, "https://b.example");
    sites = addRecentSite(sites, "https://c.example");
    sites = addRecentSite(sites, "https://d.example");
    expect(sites.map((site) => site.url)).toEqual([
      "https://d.example",
      "https://c.example",
      "https://b.example",
    ]);
    expect(sites).toHaveLength(BROWSER_RECENTS_LIMIT);
  });

  it("moves a re-opened site to the front without duplicating it", () => {
    let sites = addRecentSite([], "https://a.example");
    sites = addRecentSite(sites, "https://b.example");
    sites = addRecentSite(sites, "https://a.example");
    expect(sites.map((site) => site.url)).toEqual(["https://a.example", "https://b.example"]);
  });

  it("keeps the known title when re-opening without a new one", () => {
    let sites = addRecentSite([], "https://a.example", "Home");
    sites = addRecentSite(sites, "https://a.example");
    expect(sites[0]?.title).toBe("Home");
  });

  it("ignores non-web URLs", () => {
    const sites = addRecentSite([], "file:///C:/secret.html");
    expect(sites).toEqual([]);
  });
});

describe("updateRecentSiteTitle", () => {
  it("updates the title of a known site only", () => {
    const sites = addRecentSite([], "https://a.example");
    expect(updateRecentSiteTitle(sites, "https://a.example", "A")[0]?.title).toBe("A");
    expect(updateRecentSiteTitle(sites, "https://unknown.example", "X")).toBe(sites);
  });
});

describe("parseRecentSites", () => {
  it("drops malformed, non-web and duplicate entries", () => {
    const parsed = parseRecentSites([
      { url: "https://a.example", title: "A" },
      { url: "https://a.example", title: "A again" },
      { url: "javascript:alert(1)", title: "bad" },
      "nope",
      { url: "https://b.example" },
    ]);
    expect(parsed).toEqual([
      { url: "https://a.example", title: "A" },
      { url: "https://b.example", title: "" },
    ]);
  });

  it("returns an empty list for non-array data", () => {
    expect(parseRecentSites({ url: "https://a.example" })).toEqual([]);
  });
});
