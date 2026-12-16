import type { ChatImageAttachment } from "@sparky/contracts";

type RestoredImage = ChatImageAttachment & { file: File; previewUrl: string };

const MAX_CONCURRENT_IMAGE_RESTORES = 2;

interface RestorableImage {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly previewUrl?: string | undefined;
}

/**
 * Read sent images before a revert can release their preview URLs. Overlap at
 * most two downloads, keeping the original attachment order and a fresh
 * object URL for each image. The caller still decides whether to revert.
 */
export async function restoreComposerImagesFromAttachments(
  attachments: ReadonlyArray<RestorableImage>,
): Promise<RestoredImage[]> {
  if (attachments.length === 0) return [];
  const restored: Array<RestoredImage | undefined> = [];
  let nextIndex = 0;

  const restore = async () => {
    for (;;) {
      const index = nextIndex++;
      if (index >= attachments.length) return;
      const attachment = attachments[index]!;
      if (!attachment.previewUrl) continue;
      try {
        const response = await fetch(attachment.previewUrl);
        if (!response.ok) {
          await response.body?.cancel();
          continue;
        }
        const blob = await response.blob();
        const file = new File([blob], attachment.name, {
          type: attachment.mimeType,
          lastModified: Date.now(),
        });
        restored[index] = {
          id: attachment.id,
          name: attachment.name,
          mimeType: attachment.mimeType,
          sizeBytes: attachment.sizeBytes,
          previewUrl: URL.createObjectURL(file),
          file,
        } as RestoredImage;
      } catch {
        // A failed preview must not hide the other results from the caller.
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(attachments.length, MAX_CONCURRENT_IMAGE_RESTORES) }, restore),
  );
  return restored.filter((image) => image !== undefined);
}
