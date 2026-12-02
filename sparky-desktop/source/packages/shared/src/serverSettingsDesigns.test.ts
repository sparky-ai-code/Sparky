import {
  DEFAULT_SERVER_SETTINGS,
  type ServerSettings,
  type UiCustomization,
} from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";

import { applyServerSettingsPatch } from "./serverSettings.ts";

const withUi = (uiCustomization: UiCustomization): ServerSettings => ({
  ...DEFAULT_SERVER_SETTINGS,
  uiCustomization,
});

const library = (overrides: Partial<UiCustomization> = {}): UiCustomization => ({
  css: "a{}",
  js: "",
  jsApproved: false,
  designs: [
    {
      id: "d1",
      name: "First",
      css: "a{}",
      js: "",
      jsApproved: false,
      archived: false,
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: "d2",
      name: "Second",
      css: "b{}",
      js: "run();",
      jsApproved: true,
      archived: false,
      createdAt: 2,
      updatedAt: 2,
    },
  ],
  activeDesignId: "d1",
  revision: 4,
  previousCss: "",
  previousJs: "",
  ...overrides,
});

describe("design library", () => {
  it("creates an unapproved design from the current content and makes it active", () => {
    const current = withUi(library({ js: "run();", jsApproved: true }));
    const next = applyServerSettingsPatch(current, {
      uiCustomization: { css: "c{}", js: "run();", designCreate: { id: "d3", name: "Third" } },
    });
    expect(next.uiCustomization.designs.map((d) => d.id)).toEqual(["d1", "d2", "d3"]);
    expect(next.uiCustomization.activeDesignId).toBe("d3");
  });

  it("a new design does not inherit approval for JavaScript that changed", () => {
    const current = withUi(library({ js: "old();", jsApproved: true }));
    const next = applyServerSettingsPatch(current, {
      uiCustomization: {
        js: "new();",
        jsApproved: false,
        designCreate: { id: "d3", name: "Third" },
      },
    });
    const created = next.uiCustomization.designs.find((d) => d.id === "d3");
    expect(created?.jsApproved).toBe(false);
  });

  it("ignores a design create whose id already exists", () => {
    const next = applyServerSettingsPatch(withUi(library()), {
      uiCustomization: { css: "z{}", designCreate: { id: "d1", name: "Dup" } },
    });
    expect(next.uiCustomization.designs).toHaveLength(2);
  });

  it("switching applies the design and its own JavaScript approval", () => {
    const next = applyServerSettingsPatch(withUi(library()), {
      uiCustomization: { designAction: { type: "activate", id: "d2" } },
    });
    expect(next.uiCustomization).toMatchObject({
      css: "b{}",
      js: "run();",
      jsApproved: true,
      activeDesignId: "d2",
      previousCss: "a{}",
      previousJs: "",
      revision: 5,
    });
  });

  it("archiving hides from the active list without deleting; restoring brings it back", () => {
    const archived = applyServerSettingsPatch(withUi(library()), {
      uiCustomization: { designAction: { type: "archive", id: "d2" } },
    });
    expect(archived.uiCustomization.designs.find((d) => d.id === "d2")?.archived).toBe(true);
    const restored = applyServerSettingsPatch(archived, {
      uiCustomization: { designAction: { type: "unarchive", id: "d2" } },
    });
    expect(restored.uiCustomization.designs.find((d) => d.id === "d2")?.archived).toBe(false);
  });

  it("deleting a design that is in use clears the live customization", () => {
    const next = applyServerSettingsPatch(withUi(library()), {
      uiCustomization: { designAction: { type: "delete", id: "d1" } },
    });
    expect(next.uiCustomization.designs.map((d) => d.id)).toEqual(["d2"]);
    expect(next.uiCustomization).toMatchObject({
      css: "",
      js: "",
      activeDesignId: "",
      revision: 5,
    });
  });

  it("deleting a design that is not in use leaves the live customization alone", () => {
    const next = applyServerSettingsPatch(withUi(library()), {
      uiCustomization: { designAction: { type: "delete", id: "d2" } },
    });
    expect(next.uiCustomization).toMatchObject({ css: "a{}", activeDesignId: "d1", revision: 4 });
  });

  it("renames a design without changing its content or the live customization", () => {
    const next = applyServerSettingsPatch(withUi(library()), {
      uiCustomization: { designRename: { id: "d2", name: "Renamed" } },
    });
    expect(next.uiCustomization.designs.find((d) => d.id === "d2")).toMatchObject({
      name: "Renamed",
      css: "b{}",
      js: "run();",
      jsApproved: true,
    });
    expect(next.uiCustomization).toMatchObject({ css: "a{}", activeDesignId: "d1", revision: 4 });
  });

  it("ignores a rename for a design that does not exist", () => {
    const next = applyServerSettingsPatch(withUi(library()), {
      uiCustomization: { designRename: { id: "missing", name: "Nope" } },
    });
    expect(next.uiCustomization.designs.map((d) => d.name)).toEqual(["First", "Second"]);
  });

  it("duplicates a design as a new library entry that never starts approved", () => {
    const next = applyServerSettingsPatch(withUi(library()), {
      uiCustomization: { designDuplicate: { sourceId: "d2", id: "d3", name: "Copy of Second" } },
    });
    expect(next.uiCustomization.designs.map((d) => d.id)).toEqual(["d1", "d2", "d3"]);
    expect(next.uiCustomization.designs.find((d) => d.id === "d3")).toMatchObject({
      name: "Copy of Second",
      css: "b{}",
      js: "run();",
      jsApproved: false,
      archived: false,
    });
    // Duplicating does not change the live customization or which design is active.
    expect(next.uiCustomization).toMatchObject({ css: "a{}", activeDesignId: "d1", revision: 4 });
  });

  it("ignores a duplicate whose source is missing or whose new id is already used", () => {
    const missingSource = applyServerSettingsPatch(withUi(library()), {
      uiCustomization: { designDuplicate: { sourceId: "missing", id: "d3", name: "Copy" } },
    });
    expect(missingSource.uiCustomization.designs).toHaveLength(2);
    const takenId = applyServerSettingsPatch(withUi(library()), {
      uiCustomization: { designDuplicate: { sourceId: "d2", id: "d1", name: "Copy" } },
    });
    expect(takenId.uiCustomization.designs).toHaveLength(2);
  });

  it("approval is also recorded on the active design", () => {
    const pending = withUi(
      library({
        js: "run();",
        jsApproved: false,
        designs: [
          {
            id: "d1",
            name: "First",
            css: "a{}",
            js: "run();",
            jsApproved: false,
            archived: false,
            createdAt: 1,
            updatedAt: 1,
          },
        ],
      }),
    );
    const approved = applyServerSettingsPatch(pending, {
      uiCustomization: { approveRevision: 4 },
    });
    expect(approved.uiCustomization.jsApproved).toBe(true);
    expect(approved.uiCustomization.designs[0]?.jsApproved).toBe(true);
  });
});
