const HEADER_BYTES = 44;
const PEAK_LIMIT = 0.99;

function writeTag(view: DataView, offset: number, value: string): void {
  for (let index = 0; index < value.length; index += 1) {
    view.setUint8(offset + index, value.charCodeAt(index));
  }
}

/** Write one globally limited, mono 16-bit PCM wave without flattening speech chunks. */
export function encodeReadAloudWave(
  chunks: readonly Float32Array[],
  sampleRate: number,
): ArrayBuffer {
  let samples = 0;
  let peak = 0;
  for (const chunk of chunks) {
    samples += chunk.length;
    for (let index = 0; index < chunk.length; index += 1) {
      peak = Math.max(peak, Math.abs(chunk[index]!));
    }
  }

  const dataBytes = samples * 2;
  const wave = new ArrayBuffer(HEADER_BYTES + dataBytes);
  const view = new DataView(wave);
  writeTag(view, 0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeTag(view, 8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeTag(view, 36, "data");
  view.setUint32(40, dataBytes, true);

  const needsLimiting = peak > PEAK_LIMIT;
  let offset = HEADER_BYTES;
  for (const chunk of chunks) {
    for (let index = 0; index < chunk.length; index += 1) {
      const sample = chunk[index]!;
      // Match the old limiter's Float32Array rounding before PCM rounding.
      const bounded = needsLimiting ? Math.fround((sample * PEAK_LIMIT) / peak) : sample;
      view.setInt16(offset, Math.round(bounded * 32767), true);
      offset += 2;
    }
  }
  return wave;
}
