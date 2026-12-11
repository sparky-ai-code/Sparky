import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import {
  CHAT_ATTACHMENT_MIME_TYPE_MAX_CHARS,
  type ClientOrchestrationCommand,
  type IsoDateTime,
  type OrchestrationCommand,
  OrchestrationDispatchCommandError,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
  PROVIDER_SEND_TURN_MAX_IMAGE_BYTES,
  PROVIDER_SEND_TURN_MAX_UPLOAD_DATA_URL_CHARS,
} from "@sparky/contracts";

import { createAttachmentId, resolveAttachmentPath } from "../attachmentStore.ts";
import { ServerConfig } from "../config.ts";
import { parseBase64DataUrl } from "../imageMime.ts";
import * as WorkspacePaths from "../workspace/WorkspacePaths.ts";

export const canonicalizeClientCommandTimestamps = (
  command: ClientOrchestrationCommand,
  receivedAt: IsoDateTime,
): ClientOrchestrationCommand => {
  const canonicalCommand =
    "createdAt" in command
      ? {
          ...command,
          createdAt: receivedAt,
        }
      : command;

  if (canonicalCommand.type !== "thread.turn.start" || !canonicalCommand.bootstrap?.createThread) {
    return canonicalCommand;
  }

  return {
    ...canonicalCommand,
    bootstrap: {
      ...canonicalCommand.bootstrap,
      createThread: {
        ...canonicalCommand.bootstrap.createThread,
        createdAt: receivedAt,
      },
    },
  };
};

export const normalizeDispatchCommand = (command: ClientOrchestrationCommand) =>
  Effect.gen(function* () {
    const receivedAt = DateTime.formatIso(yield* DateTime.now);
    const canonicalCommand = canonicalizeClientCommandTimestamps(command, receivedAt);
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const serverConfig = yield* ServerConfig;
    const workspacePaths = yield* WorkspacePaths.WorkspacePaths;

    const normalizeProjectWorkspaceRoot = (workspaceRoot: string) =>
      workspacePaths.normalizeWorkspaceRoot(workspaceRoot).pipe(
        Effect.mapError(
          (cause) =>
            new OrchestrationDispatchCommandError({
              message: cause.message,
            }),
        ),
      );

    const normalizeProjectWorkspaceRootForCreate = (
      workspaceRoot: string,
      createIfMissing: boolean | undefined,
    ) =>
      workspacePaths
        .normalizeWorkspaceRoot(workspaceRoot, {
          createIfMissing: createIfMissing === true,
        })
        .pipe(
          Effect.mapError(
            (cause) =>
              new OrchestrationDispatchCommandError({
                message: cause.message,
              }),
          ),
        );

    if (canonicalCommand.type === "project.create") {
      return {
        ...canonicalCommand,
        workspaceRoot: yield* normalizeProjectWorkspaceRootForCreate(
          canonicalCommand.workspaceRoot,
          canonicalCommand.createWorkspaceRootIfMissing,
        ),
        createWorkspaceRootIfMissing: canonicalCommand.createWorkspaceRootIfMissing === true,
      } satisfies OrchestrationCommand;
    }

    if (
      canonicalCommand.type === "project.meta.update" &&
      canonicalCommand.workspaceRoot !== undefined
    ) {
      return {
        ...canonicalCommand,
        workspaceRoot: yield* normalizeProjectWorkspaceRoot(canonicalCommand.workspaceRoot),
      } satisfies OrchestrationCommand;
    }

    if (canonicalCommand.type !== "thread.turn.start") {
      return canonicalCommand as OrchestrationCommand;
    }

    const uploadDataUrlChars = canonicalCommand.message.attachments.reduce(
      (total, attachment) =>
        attachment.type === "folder" ? total : total + attachment.dataUrl.length,
      0,
    );
    if (uploadDataUrlChars > PROVIDER_SEND_TURN_MAX_UPLOAD_DATA_URL_CHARS) {
      return yield* new OrchestrationDispatchCommandError({
        message: `Turn uploads total ${uploadDataUrlChars} characters, over the ${PROVIDER_SEND_TURN_MAX_UPLOAD_DATA_URL_CHARS}-character limit per message. Attach fewer or smaller files.`,
      });
    }

    const normalizedAttachments = yield* Effect.forEach(
      canonicalCommand.message.attachments,
      (attachment) =>
        Effect.gen(function* () {
          const attachmentId = createAttachmentId(canonicalCommand.threadId);
          if (!attachmentId) {
            return yield* new OrchestrationDispatchCommandError({
              message: "Failed to create a safe attachment id.",
            });
          }

          if (attachment.type === "folder") {
            // Folders are referenced in place, never copied, so only check that the path is a real directory.
            const folderPath = attachment.path.trim();
            if (!path.isAbsolute(folderPath) || folderPath.includes("\0")) {
              return yield* new OrchestrationDispatchCommandError({
                message: `Folder attachment '${attachment.name}' must be an absolute path.`,
              });
            }
            const stat = yield* Effect.result(fileSystem.stat(folderPath));
            if (stat._tag === "Failure" || stat.success.type !== "Directory") {
              return yield* new OrchestrationDispatchCommandError({
                message: `Folder attachment '${attachment.name}' does not exist or is not a directory.`,
              });
            }
            return {
              type: "folder" as const,
              id: attachmentId,
              name: attachment.name,
              path: folderPath,
            };
          }

          const isImage = attachment.type === "image";
          const parsed = parseBase64DataUrl(attachment.dataUrl);
          if (!parsed || (isImage && !parsed.mimeType.startsWith("image/"))) {
            return yield* new OrchestrationDispatchCommandError({
              message: isImage
                ? `Invalid image attachment payload for '${attachment.name}'.`
                : `Invalid file attachment payload for '${attachment.name}'.`,
            });
          }

          // The persisted MIME type comes from the data URL header, so check it against the stored schema.
          if (parsed.mimeType.length > CHAT_ATTACHMENT_MIME_TYPE_MAX_CHARS) {
            return yield* new OrchestrationDispatchCommandError({
              message: `Attachment '${attachment.name}' has a MIME type longer than ${CHAT_ATTACHMENT_MIME_TYPE_MAX_CHARS} characters.`,
            });
          }

          const bytes = Buffer.from(parsed.base64, "base64");
          if (bytes.byteLength === 0) {
            return yield* new OrchestrationDispatchCommandError({
              message: `Attachment '${attachment.name}' is empty.`,
            });
          }
          if (isImage && bytes.byteLength > PROVIDER_SEND_TURN_MAX_IMAGE_BYTES) {
            return yield* new OrchestrationDispatchCommandError({
              message: `Image attachment '${attachment.name}' is too large: ${bytes.byteLength} bytes exceeds the ${PROVIDER_SEND_TURN_MAX_IMAGE_BYTES}-byte limit.`,
            });
          }
          if (!isImage && bytes.byteLength > PROVIDER_SEND_TURN_MAX_FILE_BYTES) {
            return yield* new OrchestrationDispatchCommandError({
              message: `File '${attachment.name}' is too large: ${bytes.byteLength} bytes exceeds the ${PROVIDER_SEND_TURN_MAX_FILE_BYTES}-byte limit.`,
            });
          }

          const persistedAttachment = isImage
            ? {
                type: "image" as const,
                id: attachmentId,
                name: attachment.name,
                mimeType: parsed.mimeType.toLowerCase(),
                sizeBytes: bytes.byteLength,
              }
            : {
                type: "file" as const,
                id: attachmentId,
                name: attachment.name,
                mimeType: parsed.mimeType.toLowerCase(),
                sizeBytes: bytes.byteLength,
              };

          const attachmentPath = resolveAttachmentPath({
            attachmentsDir: serverConfig.attachmentsDir,
            attachment: persistedAttachment,
          });
          if (!attachmentPath) {
            return yield* new OrchestrationDispatchCommandError({
              message: `Failed to resolve persisted path for '${attachment.name}'.`,
            });
          }

          yield* fileSystem.makeDirectory(path.dirname(attachmentPath), { recursive: true }).pipe(
            Effect.mapError(
              () =>
                new OrchestrationDispatchCommandError({
                  message: `Failed to create attachment directory for '${attachment.name}'.`,
                }),
            ),
          );
          yield* fileSystem.writeFile(attachmentPath, bytes).pipe(
            Effect.mapError(
              () =>
                new OrchestrationDispatchCommandError({
                  message: `Failed to persist attachment '${attachment.name}'.`,
                }),
            ),
          );

          return persistedAttachment;
        }),
      { concurrency: 1 },
    );

    return {
      ...canonicalCommand,
      message: {
        ...canonicalCommand.message,
        attachments: normalizedAttachments,
      },
    } satisfies OrchestrationCommand;
  });
