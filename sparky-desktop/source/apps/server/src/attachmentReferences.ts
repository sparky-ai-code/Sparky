import type { ChatAttachment } from "@sparky/contracts";

/**
 * Text the agent reads to find a non-image attachment. Files are stored under
 * the attachments dir and folders are referenced where they live, so the agent
 * can open them with its own file tools. Names are JSON-quoted so a hostile
 * file name cannot break out of its line.
 */
export function describeAttachmentReference(
  attachment: ChatAttachment,
  location: string,
): string | null {
  switch (attachment.type) {
    case "image":
      return null;
    case "file":
      return `- File ${JSON.stringify(attachment.name)} (${attachment.mimeType}, ${attachment.sizeBytes} bytes) is saved at ${location}. Read it from that path when you need its contents.`;
    case "folder":
      return `- Folder ${JSON.stringify(attachment.name)} is at ${location}. List and read the files in it as needed.`;
  }
}

/** Appends reference lines to the user's text, under one heading. */
export function appendAttachmentReferences(
  text: string,
  references: ReadonlyArray<string>,
): string {
  if (references.length === 0) {
    return text;
  }
  const block = ["Attached references:", ...references].join("\n");
  return text.trim().length > 0 ? `${text}\n\n${block}` : block;
}
