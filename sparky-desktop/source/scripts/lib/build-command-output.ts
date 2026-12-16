import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";

const TAIL_LENGTH = 20_000;

interface PendingTail {
  tail: string;
  readonly chunks: string[];
  pendingLength: number;
}

const createTail = (): PendingTail => ({ tail: "", chunks: [], pendingLength: 0 });

function append(state: PendingTail, chunk: string): PendingTail {
  if (chunk.length === 0) return state;

  if (chunk.length >= TAIL_LENGTH) {
    state.tail = chunk.slice(-TAIL_LENGTH);
    state.chunks.length = 0;
    state.pendingLength = 0;
    return state;
  }

  state.chunks.push(chunk);
  state.pendingLength += chunk.length;
  if (state.pendingLength >= TAIL_LENGTH) {
    // At least one full tail arrived since the last join, so the old tail
    // cannot contribute. Avoid flattening a 20k-character string per chunk.
    state.tail = state.chunks.join("").slice(-TAIL_LENGTH);
    state.chunks.length = 0;
    state.pendingLength = 0;
  }
  return state;
}

export const collectCommandOutputTail = <E>(
  stream: Stream.Stream<Uint8Array, E>,
  onChunk?: (chunk: string) => void,
): Effect.Effect<string, E> => {
  const decoded = stream.pipe(Stream.decodeText());
  const collect =
    onChunk === undefined
      ? decoded.pipe(Stream.runFold(createTail, append))
      : decoded.pipe(
          Stream.runFoldEffect(createTail, (state, chunk) =>
            Effect.sync(() => {
              onChunk(chunk);
              return append(state, chunk);
            }),
          ),
        );
  return collect.pipe(
    Effect.map((state) => (state.tail + state.chunks.join("")).slice(-TAIL_LENGTH)),
  );
};
