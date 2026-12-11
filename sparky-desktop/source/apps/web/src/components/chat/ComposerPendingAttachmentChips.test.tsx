import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  ComposerPendingAttachmentChip,
  formatAttachmentSize,
} from "./ComposerPendingAttachmentChips";

describe("formatAttachmentSize", () => {
  it("formats bytes, kilobytes, and megabytes", () => {
    expect(formatAttachmentSize(512)).toBe("512 B");
    expect(formatAttachmentSize(2048)).toBe("2.0 KB");
    expect(formatAttachmentSize(3 * 1024 * 1024)).toBe("3.0 MB");
  });
});

describe("ComposerPendingAttachmentChip", () => {
  it("shows a folder chip with its absolute path and a remove control", () => {
    const markup = renderToStaticMarkup(
      <ComposerPendingAttachmentChip
        attachment={{
          type: "folder",
          id: "folder_1",
          name: "Downloads",
          path: "C:\\Users\\ANS\\Downloads",
        }}
        theme="light"
        onRemove={vi.fn()}
      />,
    );

    expect(markup).toContain('data-composer-attachment-kind="folder"');
    expect(markup).toContain("C:\\Users\\ANS\\Downloads");
    expect(markup).toContain('aria-label="Remove Downloads"');
  });

  it("shows a file chip with its name and size", () => {
    const markup = renderToStaticMarkup(
      <ComposerPendingAttachmentChip
        attachment={{
          type: "file",
          id: "file_1",
          name: "report.pdf",
          mimeType: "application/pdf",
          sizeBytes: 2048,
          file: new File(["x"], "report.pdf", { type: "application/pdf" }),
        }}
        theme="dark"
        onRemove={vi.fn()}
      />,
    );

    expect(markup).toContain('data-composer-attachment-kind="file"');
    expect(markup).toContain('title="report.pdf (2.0 KB)"');
    expect(markup).toContain(">report.pdf<");
    expect(markup).toContain('aria-label="Remove report.pdf"');
  });
});
