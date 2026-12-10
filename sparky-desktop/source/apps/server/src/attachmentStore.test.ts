// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { describe, expect, it } from "vite-plus/test";

import {
  attachmentRelativePath,
  createAttachmentId,
  fileAttachmentExtension,
  parseThreadSegmentFromAttachmentId,
  resolveAttachmentPath,
  resolveAttachmentPathById,
} from "./attachmentStore.ts";

describe("file and folder attachment paths", () => {
  it("keeps the extension of a file name, lowercased", () => {
    expect(fileAttachmentExtension("Quarterly.PDF")).toBe(".pdf");
    expect(fileAttachmentExtension("archive.tar.gz")).toBe(".gz");
  });

  it("stores names without a usable extension as .bin", () => {
    expect(fileAttachmentExtension("Makefile")).toBe(".bin");
    expect(fileAttachmentExtension("weird.ext with space")).toBe(".bin");
    expect(fileAttachmentExtension("../../escape.sh")).toBe(".sh");
    expect(fileAttachmentExtension("long.abcdefghijklmnopqrstuvwxyz")).toBe(".bin");
  });

  it("names a stored file by its attachment id and extension", () => {
    expect(
      attachmentRelativePath({
        type: "file",
        id: "thread-1-00000000-0000-4000-8000-000000000001",
        name: "notes.md",
        mimeType: "text/markdown",
        sizeBytes: 3,
      }),
    ).toBe("thread-1-00000000-0000-4000-8000-000000000001.md");
  });

  it("has no stored bytes for a folder, so it resolves to no path", () => {
    const folder = {
      type: "folder" as const,
      id: "thread-1-00000000-0000-4000-8000-000000000002",
      name: "project",
      path: "/work/project",
    };
    expect(attachmentRelativePath(folder)).toBeNull();
    expect(resolveAttachmentPath({ attachmentsDir: "/state/attachments", attachment: folder })).toBe(
      null,
    );
  });

  it("resolves a stored file under the attachments dir", () => {
    const attachmentsDir = NodePath.resolve("state", "attachments");
    const resolved = resolveAttachmentPath({
      attachmentsDir,
      attachment: {
        type: "file",
        id: "thread-1-00000000-0000-4000-8000-000000000003",
        name: "data.csv",
        mimeType: "text/csv",
        sizeBytes: 4,
      },
    });
    expect(resolved).toBe(
      NodePath.join(attachmentsDir, "thread-1-00000000-0000-4000-8000-000000000003.csv"),
    );
  });
});

describe("attachmentStore", () => {
  it("sanitizes thread ids when creating attachment ids", () => {
    const attachmentId = createAttachmentId("thread.folder/unsafe space");
    expect(attachmentId).toBeTruthy();
    if (!attachmentId) {
      return;
    }

    const threadSegment = parseThreadSegmentFromAttachmentId(attachmentId);
    expect(threadSegment).toBeTruthy();
    expect(threadSegment).toMatch(/^[a-z0-9_-]+$/i);
    expect(threadSegment).not.toContain(".");
    expect(threadSegment).not.toContain("%");
    expect(threadSegment).not.toContain("/");
  });

  it("parses exact thread segments from attachment ids without prefix collisions", () => {
    const fooId = "foo-00000000-0000-4000-8000-000000000001";
    const fooBarId = "foo-bar-00000000-0000-4000-8000-000000000002";

    expect(parseThreadSegmentFromAttachmentId(fooId)).toBe("foo");
    expect(parseThreadSegmentFromAttachmentId(fooBarId)).toBe("foo-bar");
  });

  it("normalizes created thread segments to lowercase", () => {
    const attachmentId = createAttachmentId("Thread.Foo");
    expect(attachmentId).toBeTruthy();
    if (!attachmentId) {
      return;
    }
    expect(parseThreadSegmentFromAttachmentId(attachmentId)).toBe("thread-foo");
  });

  it("resolves attachment path by id using the extension that exists on disk", () => {
    const attachmentsDir = NodeFS.mkdtempSync(
      NodePath.join(NodeOS.tmpdir(), "t3code-attachment-store-"),
    );
    try {
      const attachmentId = "thread-1-attachment";
      const pngPath = NodePath.join(attachmentsDir, `${attachmentId}.png`);
      NodeFS.writeFileSync(pngPath, Buffer.from("hello"));

      const resolved = resolveAttachmentPathById({
        attachmentsDir,
        attachmentId,
      });
      expect(resolved).toBe(pngPath);
    } finally {
      NodeFS.rmSync(attachmentsDir, { recursive: true, force: true });
    }
  });

  it("resolves non-image attachment files by id using their stored extension", () => {
    const attachmentsDir = NodeFS.mkdtempSync(
      NodePath.join(NodeOS.tmpdir(), "t3code-attachment-store-"),
    );
    try {
      const attachmentId = "thread-1-6f1c2b7e-3d4a-4b8e-9c1f-2a3b4c5d6e7f";
      const mdPath =NodePath.join(attachmentsDir, `${attachmentId}.md`);
      NodeFS.writeFileSync(mdPath, Buffer.from("# notes"));

      const resolved = resolveAttachmentPathById({
        attachmentsDir,
        attachmentId,
      });
      expect(resolved).toBe(mdPath);
    } finally {
      NodeFS.rmSync(attachmentsDir, { recursive: true, force: true });
    }
  });

  it("returns null when no attachment file exists for the id", () => {
    const attachmentsDir = NodeFS.mkdtempSync(
      NodePath.join(NodeOS.tmpdir(), "t3code-attachment-store-"),
    );
    try {
      const resolved = resolveAttachmentPathById({
        attachmentsDir,
        attachmentId: "thread-1-missing",
      });
      expect(resolved).toBeNull();
    } finally {
      NodeFS.rmSync(attachmentsDir, { recursive: true, force: true });
    }
  });
});
