/**
 * Pure helpers for the read-aloud voice settings. Shared by the main thread and the
 * speech worker, so this module must not touch DOM, worker, or model APIs.
 */

/** Pick the requested voice if the model offers it, else the default voice, else the first. */
export function resolveReadAloudVoice(
  voices: readonly string[],
  requested: string,
  fallback: string,
): string | undefined {
  if (voices.includes(requested)) {
    return requested;
  }
  if (voices.includes(fallback)) {
    return fallback;
  }
  return voices[0];
}

/**
 * Sample offsets in the synthesized audio where each word boundary falls.
 * `durations[n]` is the number of frames token `n` occupies and `hop` is samples per frame,
 * so the offset of token `n` is the sum of the frames before it times `hop`.
 */
export function wordBoundarySamples(
  ids: readonly number[],
  durations: ArrayLike<number>,
  spaceId: number,
  hop: number,
  audioLength: number,
): number[] {
  const offsets: number[] = [];
  let frames = 0;
  ids.forEach((id, index) => {
    if (id === spaceId) {
      offsets.push(Math.min(frames * hop, audioLength));
    }
    frames += durations[index] ?? 0;
  });
  return offsets;
}

/**
 * Returns a copy of `audio` with `gapSamples` of silence inserted at each offset.
 * Offsets must be sorted ascending and within the audio length.
 */
export function insertSilenceAt(
  audio: Float32Array,
  offsets: readonly number[],
  gapSamples: number,
): Float32Array {
  if (gapSamples <= 0 || offsets.length === 0) {
    return audio;
  }
  const out = new Float32Array(audio.length + gapSamples * offsets.length);
  let read = 0;
  let write = 0;
  for (const offset of offsets) {
    out.set(audio.subarray(read, offset), write);
    write += offset - read;
    read = offset;
    // The gap stays zero because a new Float32Array is zero-filled.
    write += gapSamples;
  }
  out.set(audio.subarray(read), write);
  return out;
}
