// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  CommandId,
  type ClientOrchestrationCommand,
  MessageId,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
  PROVIDER_SEND_TURN_MAX_UPLOAD_DATA_URL_CHARS,
  ThreadId,
} from "@sparky/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ServerConfig from "../config.ts";
import * as WorkspacePaths from "../workspace/WorkspacePaths.ts";
import { normalizeDispatchCommand } from "./Normalizer.ts";

const testLayer = Layer.mergeAll(
  ServerConfig.layerTest(process.cwd(), {
    prefix: "sparky-normalizer-attachments-",
  }),
  WorkspacePaths.layer,
).pipe(Layer.provideMerge(NodeServices.layer));

function turnStart(attachments: ReadonlyArray<unknown>): ClientOrchestrationCommand {
  return {
    type: "thread.turn.start",
    commandId: CommandId.make("command-attachments"),
    threadId: ThreadId.make("thread-attachments"),
    message: {
      messageId: MessageId.make("message-attachments"),
      role: "user",
      text: "Look at these",
      attachments,
    },
    runtimeMode: "full-access",
    interactionMode: "default",
    createdAt: "2031-01-01T00:00:00.000Z",
  } as unknown as ClientOrchestrationCommand;
}

function dataUrl(mimeType: string, bytes: Buffer): string {
  return `data:${mimeType};base64,${bytes.toString("base64")}`;
}

function uploadedFile(name: string, mimeType: string, bytes: Buffer) {
  return {
    type: "file",
    name,
    mimeType,
    sizeBytes: bytes.byteLength,
    dataUrl: dataUrl(mimeType, bytes),
  };
}

function messageAttachments(command: unknown): ReadonlyArray<Record<string, unknown>> {
  const { message } = command as { readonly message: { readonly attachments: unknown } };
  return message.attachments as ReadonlyArray<Record<string, unknown>>;
}

describe("normalizeDispatchCommand attachments", () => {
  it.effect("stores a file of any type under the attachments dir and returns its reference", () =>
    Effect.gen(function* () {
      const config = yield* ServerConfig.ServerConfig;
      const bytes = Buffer.from("PK\u0003\u0004 zip payload");
      const result = yield* normalizeDispatchCommand(
        turnStart([uploadedFile("bundle.zip", "application/zip", bytes)]),
      );

      const [stored] = messageAttachments(result);
      expect(stored).toMatchObject({
        type: "file",
        name: "bundle.zip",
        mimeType: "application/zip",
        sizeBytes: bytes.byteLength,
      });
      expect(String(stored?.id)).toMatch(/^thread-attachments-/);
      const onDisk = NodePath.join(config.attachmentsDir, `${String(stored?.id)}.zip`);
      expect(NodeFS.readFileSync(onDisk).equals(bytes)).toBe(true);
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("accepts a file exactly at the size limit", () =>
    Effect.gen(function* () {
      const bytes = Buffer.alloc(PROVIDER_SEND_TURN_MAX_FILE_BYTES, 7);
      const result = yield* normalizeDispatchCommand(
        turnStart([uploadedFile("big.bin", "application/octet-stream", bytes)]),
      );
      expect(messageAttachments(result)[0]).toMatchObject({
        type: "file",
        sizeBytes: PROVIDER_SEND_TURN_MAX_FILE_BYTES,
      });
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("rejects a file one byte over the limit with a clear error naming the file", () =>
    Effect.gen(function* () {
      const bytes = Buffer.alloc(PROVIDER_SEND_TURN_MAX_FILE_BYTES + 1, 7);
      const error = yield* normalizeDispatchCommand(
        turnStart([uploadedFile("huge.mov", "video/quicktime", bytes)]),
      ).pipe(Effect.flip);
      expect(error.message).toContain("File 'huge.mov' is too large");
      expect(error.message).toContain(String(PROVIDER_SEND_TURN_MAX_FILE_BYTES));
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("rejects a turn whose uploads together exceed the per-message budget", () =>
    Effect.gen(function* () {
      const bytes = Buffer.alloc(PROVIDER_SEND_TURN_MAX_FILE_BYTES, 7);
      const error = yield* normalizeDispatchCommand(
        turnStart([
          uploadedFile("a.bin", "application/octet-stream", bytes),
          uploadedFile("b.bin", "application/octet-stream", bytes),
          uploadedFile("c.bin", "application/octet-stream", bytes),
        ]),
      ).pipe(Effect.flip);
      expect(error.message).toContain("over the");
      expect(error.message).toContain(String(PROVIDER_SEND_TURN_MAX_UPLOAD_DATA_URL_CHARS));
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("rejects an empty file", () =>
    Effect.gen(function* () {
      const error = yield* normalizeDispatchCommand(
        turnStart([uploadedFile("empty.txt", "text/plain", Buffer.alloc(0))]),
      ).pipe(Effect.flip);
      expect(error.message).toContain("'empty.txt' is empty");
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("keeps images stored as images with the image limit", () =>
    Effect.gen(function* () {
      const config = yield* ServerConfig.ServerConfig;
      const bytes = Buffer.from("png-bytes");
      const result = yield* normalizeDispatchCommand(
        turnStart([
          {
            type: "image",
            name: "shot.png",
            mimeType: "image/png",
            sizeBytes: bytes.byteLength,
            dataUrl: dataUrl("image/png", bytes),
          },
        ]),
      );
      const [stored] = messageAttachments(result);
      expect(stored).toMatchObject({ type: "image", mimeType: "image/png" });
      expect(
        NodeFS.existsSync(NodePath.join(config.attachmentsDir, `${String(stored?.id)}.png`)),
      ).toBe(true);
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("accepts an existing folder and returns its path without copying it", () =>
    Effect.gen(function* () {
      const config = yield* ServerConfig.ServerConfig;
      const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "sparky-folder-attach-"));
      try {
        NodeFS.writeFileSync(NodePath.join(folder, "notes.md"), "hello");
        const result = yield* normalizeDispatchCommand(
          turnStart([{ type: "folder", name: "project", path: folder }]),
        );
        expect(messageAttachments(result)[0]).toMatchObject({
          type: "folder",
          name: "project",
          path: folder,
        });
        expect(String(messageAttachments(result)[0]?.id)).toMatch(/^thread-attachments-/);
        // Folders are referenced in place: nothing is written under the attachments dir.
        expect(NodeFS.existsSync(NodePath.join(config.attachmentsDir, "notes.md"))).toBe(false);
      } finally {
        NodeFS.rmSync(folder, { recursive: true, force: true });
      }
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("rejects a folder path that does not exist", () =>
    Effect.gen(function* () {
      const missing = NodePath.join(NodeOS.tmpdir(), "sparky-missing-folder-does-not-exist");
      const error = yield* normalizeDispatchCommand(
        turnStart([{ type: "folder", name: "gone", path: missing }]),
      ).pipe(Effect.flip);
      expect(error.message).toContain(
        "Folder attachment 'gone' does not exist or is not a directory",
      );
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("rejects a folder path that is a regular file", () =>
    Effect.gen(function* () {
      const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "sparky-file-not-folder-"));
      try {
        const file = NodePath.join(folder, "plain.txt");
        NodeFS.writeFileSync(file, "not a directory");
        const error = yield* normalizeDispatchCommand(
          turnStart([{ type: "folder", name: "plain", path: file }]),
        ).pipe(Effect.flip);
        expect(error.message).toContain("is not a directory");
      } finally {
        NodeFS.rmSync(folder, { recursive: true, force: true });
      }
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("rejects a relative folder path", () =>
    Effect.gen(function* () {
      const error = yield* normalizeDispatchCommand(
        turnStart([{ type: "folder", name: "relative", path: "src/app" }]),
      ).pipe(Effect.flip);
      expect(error.message).toContain("must be an absolute path");
    }).pipe(Effect.provide(testLayer)),
  );
});
