// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import type { ChatAttachment } from "@sparky/contracts";
import { describe, expect, it } from "vite-plus/test";

import { loadClaudeInput } from "./claudeCodeProcess.ts";

function withTempDirs(run: (dirs: { attachmentsDir: string; folder: string }) => Promise<void>) {
  const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "sparky-claude-attach-"));
  const attachmentsDir = NodePath.join(root, "attachments");
  const folder = NodePath.join(root, "project");
  NodeFS.mkdirSync(attachmentsDir, { recursive: true });
  NodeFS.mkdirSync(folder, { recursive: true });
  NodeFS.writeFileSync(NodePath.join(folder, "README.md"), "# project");
  return run({ attachmentsDir, folder }).finally(() => {
    NodeFS.rmSync(root, { recursive: true, force: true });
  });
}

describe("loadClaudeInput attachments", () => {
  it("passes a file of any type to the agent as a readable stored path", async () => {
    await withTempDirs(async ({ attachmentsDir }) => {
      const id = "thread-1-00000000-0000-4000-8000-000000000001";
      NodeFS.writeFileSync(NodePath.join(attachmentsDir, `${id}.zip`), "zip-bytes");
      const attachment: ChatAttachment = {
        type: "file",
        id,
        name: "bundle.zip",
        mimeType: "application/zip",
        sizeBytes: 9,
      };

      const content = await loadClaudeInput("Unpack it", [attachment], attachmentsDir);

      expect(content).toEqual([
        {
          type: "text",
          text: expect.stringContaining(
            `File "bundle.zip" (application/zip, 9 bytes) is saved at ${NodePath.join(attachmentsDir, `${id}.zip`)}`,
          ),
        },
      ]);
    });
  });

  it("passes a folder as a path the agent can list and read, with no copy", async () => {
    await withTempDirs(async ({ attachmentsDir, folder }) => {
      const attachment: ChatAttachment = {
        type: "folder",
        id: "thread-1-00000000-0000-4000-8000-000000000002",
        name: "project",
        path: folder,
      };

      const content = await loadClaudeInput("Review it", [attachment], attachmentsDir);

      expect(content).toEqual([
        {
          type: "text",
          text: expect.stringContaining(`Folder "project" is at ${folder}`),
        },
      ]);
      expect(NodeFS.readdirSync(attachmentsDir)).toEqual([]);
    });
  });

  it("keeps images as image parts alongside file references", async () => {
    await withTempDirs(async ({ attachmentsDir }) => {
      const id = "thread-1-00000000-0000-4000-8000-000000000003";
      NodeFS.writeFileSync(NodePath.join(attachmentsDir, `${id}.png`), "png-bytes");
      const attachments: ReadonlyArray<ChatAttachment> = [
        { type: "image", id, name: "shot.png", mimeType: "image/png", sizeBytes: 9 },
      ];

      const content = await loadClaudeInput("See this", attachments, attachmentsDir);

      expect(content.map((block) => block.type)).toEqual(["text", "image"]);
    });
  });

  it("fails loudly when a stored file is missing instead of sending a turn without it", async () => {
    await withTempDirs(async ({ attachmentsDir }) => {
      const attachment: ChatAttachment = {
        type: "file",
        id: "thread-1-00000000-0000-4000-8000-000000000004",
        name: "gone.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1,
      };

      await expect(loadClaudeInput("", [attachment], attachmentsDir)).rejects.toThrow(
        "Could not load attachment 'gone.pdf'.",
      );
    });
  });

  it("fails loudly when a folder path no longer exists", async () => {
    await withTempDirs(async ({ attachmentsDir }) => {
      const attachment: ChatAttachment = {
        type: "folder",
        id: "thread-1-00000000-0000-4000-8000-000000000005",
        name: "moved",
        path: NodePath.join(attachmentsDir, "no-such-folder"),
      };

      await expect(loadClaudeInput("", [attachment], attachmentsDir)).rejects.toThrow(
        "Could not load attachment 'moved'.",
      );
    });
  });
});
