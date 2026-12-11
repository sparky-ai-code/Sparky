/**
 * Content for the toast shown when read-aloud fails. The description carries the real
 * cause, so the toast must use the standard style: the tooltip style renders only the title.
 */
export const READ_ALOUD_ERROR_TITLE = "Couldn't read aloud";
export const READ_ALOUD_ERROR_TIMEOUT_MS = 2000;

export function readAloudErrorToastOptions(message: string): {
  readonly title: string;
  readonly description: string;
  readonly timeout: number;
} {
  const cause = message.trim() || "Speech synthesis failed.";
  return {
    title: READ_ALOUD_ERROR_TITLE,
    description: cause,
    timeout: READ_ALOUD_ERROR_TIMEOUT_MS,
  };
}
