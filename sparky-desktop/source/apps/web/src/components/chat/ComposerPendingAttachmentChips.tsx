import { memo } from "react";

import type { ComposerFileAttachment, ComposerFolderAttachment } from "~/composerDraftStore";
import {
  COMPOSER_INLINE_CHIP_CLASS_NAME,
  COMPOSER_INLINE_CHIP_ICON_CLASS_NAME,
  COMPOSER_INLINE_CHIP_LABEL_CLASS_NAME,
  COMPOSER_INLINE_CHIP_DISMISS_BUTTON_CLASS_NAME,
} from "../composerInlineChip";
import { XIcon } from "../Hugeicons";
import { PierreEntryIcon } from "./PierreEntryIcon";

export function formatAttachmentSize(sizeBytes: number): string {
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  if (sizeBytes < 1024 * 1024) return `${(sizeBytes / 1024).toFixed(1)} KB`;
  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Chip for a non-image file or a folder waiting in the composer draft. Reuses the
 * inline file-tag chip style so files and folders read like the @-path mentions
 * already shown in the prompt. Folders show their absolute path; files show their
 * name with an icon chosen from the file type.
 */
export const ComposerPendingAttachmentChip = memo(function ComposerPendingAttachmentChip(props: {
  attachment: ComposerFileAttachment | ComposerFolderAttachment;
  theme: "light" | "dark";
  onRemove: (attachmentId: string) => void;
}) {
  const { attachment } = props;
  const isFolder = attachment.type === "folder";
  const label = isFolder ? attachment.path : attachment.name;
  const title = isFolder
    ? attachment.path
    : `${attachment.name} (${formatAttachmentSize(attachment.sizeBytes)})`;

  return (
    <span
      className={`${COMPOSER_INLINE_CHIP_CLASS_NAME} max-w-[min(100%,28rem)] pr-0.5`}
      title={title}
      data-composer-attachment-kind={attachment.type}
    >
      <PierreEntryIcon
        pathValue={isFolder ? attachment.path : attachment.name}
        kind={isFolder ? "directory" : "file"}
        theme={props.theme}
        className={COMPOSER_INLINE_CHIP_ICON_CLASS_NAME}
      />
      <span className={COMPOSER_INLINE_CHIP_LABEL_CLASS_NAME}>{label}</span>
      <button
        type="button"
        className={COMPOSER_INLINE_CHIP_DISMISS_BUTTON_CLASS_NAME}
        aria-label={`Remove ${attachment.name}`}
        onClick={() => props.onRemove(attachment.id)}
      >
        <XIcon className="size-3" />
      </button>
    </span>
  );
});
