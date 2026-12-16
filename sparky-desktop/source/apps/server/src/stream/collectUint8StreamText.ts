import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";

export interface CollectedUint8StreamText {
  readonly text: string;
  readonly truncated: boolean;
  readonly bytes: number;
}

interface CollectState {
  readonly chunks: Uint8Array[];
  bytes: number;
  truncated: boolean;
}

export const collectUint8StreamText = <E>(input: {
  readonly stream: Stream.Stream<Uint8Array, E>;
  readonly maxBytes?: number | undefined;
  readonly truncatedMarker?: string | null | undefined;
}): Effect.Effect<CollectedUint8StreamText, E> => {
  const maxBytes = input.maxBytes ?? Number.POSITIVE_INFINITY;
  const truncatedMarker = input.truncatedMarker ?? "";

  return input.stream.pipe(
    Stream.runFold(
      (): CollectState => ({
        chunks: [],
        bytes: 0,
        truncated: false,
      }),
      (state, chunk): CollectState => {
        /*
         * keep draining after truncation so the child process can exit normally.
         * its a know issue that on windows killing after the output cap can force an expensive taskkill operation and hurt performance
         */
        if (state.truncated) {
          return state;
        }

        const remainingBytes = maxBytes - state.bytes;
        if (remainingBytes <= 0) {
          state.truncated = true;
          return state;
        }

        const nextChunk =
          chunk.byteLength > remainingBytes ? chunk.slice(0, remainingBytes) : chunk;
        state.chunks.push(nextChunk);
        // The seed is new for every evaluation; don't allocate a second
        // accumulator for every chunk.
        state.bytes += nextChunk.byteLength;
        state.truncated = chunk.byteLength > remainingBytes;
        return state;
      },
    ),
    Effect.map((state): CollectedUint8StreamText => {
      const single = state.chunks.length === 1 ? state.chunks[0] : undefined;
      // Keep the UTF-8 decoder (and its replacement/BOM semantics) identical.
      // For a single chunk, use only the received view rather than copying it.
      const buffer =
        single === undefined
          ? Buffer.concat(state.chunks, state.bytes)
          : Buffer.isBuffer(single)
            ? single
            : Buffer.from(single.buffer, single.byteOffset, single.byteLength);
      const text = buffer.toString("utf8");
      return {
        text: state.truncated && truncatedMarker.length > 0 ? `${text}${truncatedMarker}` : text,
        bytes: state.bytes,
        truncated: state.truncated,
      };
    }),
  );
};
