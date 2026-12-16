use flate2::write::GzEncoder;
use flate2::Compression;
use serde::Serialize;
use std::io::{self, BufWriter, Write};

/// Avoid gzip CPU and framing overhead for bodies below 1 KiB.
pub(crate) const GZIP_THRESHOLD_BYTES: usize = 1024;
const GZIP_STREAM_BUFFER_BYTES: usize = 8 * 1024;

#[derive(Debug)]
pub(crate) struct EncodedJson {
    pub(crate) bytes: bytes::Bytes,
    pub(crate) compressed: bool,
}

/// Serialize once, then optionally gzip. Callers should enable this only for
/// endpoints whose request-body gzip support is known.
pub(crate) fn encode_json<T: Serialize>(
    value: &T,
    gzip_supported: bool,
) -> anyhow::Result<EncodedJson> {
    if !gzip_supported {
        return Ok(EncodedJson {
            bytes: serde_json::to_vec(value)?.into(),
            compressed: false,
        });
    }

    let mut writer = BodyWriter::Pending(Vec::with_capacity(128));
    serde_json::to_writer(&mut writer, value)?;
    match writer {
        BodyWriter::Pending(raw) if raw.len() < GZIP_THRESHOLD_BYTES => Ok(EncodedJson {
            bytes: raw.into(),
            compressed: false,
        }),
        BodyWriter::Pending(raw) => {
            // Modest compressed requests can go directly to the encoder
            // without allocating the streaming buffer.
            let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
            encoder.write_all(&raw)?;
            Ok(EncodedJson {
                bytes: encoder.finish()?.into(),
                compressed: true,
            })
        }
        BodyWriter::Compressed(encoder) => Ok(EncodedJson {
            bytes: encoder.into_inner()?.finish()?.into(),
            compressed: true,
        }),
    }
}

enum BodyWriter {
    Pending(Vec<u8>),
    Compressed(BufWriter<GzEncoder<Vec<u8>>>),
}

impl Write for BodyWriter {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        match self {
            Self::Pending(prefix) if bytes.len() < GZIP_STREAM_BUFFER_BYTES - prefix.len() => {
                prefix.extend_from_slice(bytes);
            }
            Self::Pending(prefix) => {
                // Buffer the serializer's small writes, but do not retain a
                // full uncompressed copy of a gzip-capable request.
                let mut gzip = BufWriter::with_capacity(
                    GZIP_STREAM_BUFFER_BYTES,
                    GzEncoder::new(Vec::new(), Compression::default()),
                );
                gzip.write_all(prefix)?;
                gzip.write_all(bytes)?;
                *self = Self::Compressed(gzip);
            }
            Self::Compressed(gzip) => gzip.write_all(bytes)?,
        }
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        match self {
            Self::Pending(_) => Ok(()),
            Self::Compressed(gzip) => gzip.flush(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::read::GzDecoder;
    use std::io::Read;

    #[test]
    fn gzip_round_trips_json_and_shrinks_repetitive_payloads() {
        let value = serde_json::json!({"prompt": "repeated context ".repeat(10_000)});
        let original = serde_json::to_vec(&value).unwrap();
        let encoded = encode_json(&value, true).unwrap();
        assert!(encoded.compressed);
        let mut decoded = Vec::new();
        GzDecoder::new(encoded.bytes.as_ref())
            .read_to_end(&mut decoded)
            .unwrap();
        assert_eq!(decoded, original);
        eprintln!(
            "gzip measurement: raw={} bytes, gzip={} bytes, reduction={:.1}%",
            original.len(),
            encoded.bytes.len(),
            (1.0 - encoded.bytes.len() as f64 / original.len() as f64) * 100.0
        );
    }

    #[test]
    fn preserves_exact_thresholds_and_gzip_bytes() {
        for size in [
            GZIP_THRESHOLD_BYTES - 1,
            GZIP_THRESHOLD_BYTES,
            GZIP_THRESHOLD_BYTES + 1,
            GZIP_STREAM_BUFFER_BYTES - 1,
            GZIP_STREAM_BUFFER_BYTES,
            GZIP_STREAM_BUFFER_BYTES + 1,
        ] {
            let value = "x".repeat(size - 2);
            let raw = serde_json::to_vec(&value).unwrap();
            assert_eq!(raw.len(), size);
            assert_eq!(encode_json(&value, false).unwrap().bytes, raw);

            let encoded = encode_json(&value, true).unwrap();
            assert_eq!(encoded.compressed, size >= GZIP_THRESHOLD_BYTES);
            if encoded.compressed {
                let mut baseline = GzEncoder::new(Vec::new(), Compression::default());
                baseline.write_all(&raw).unwrap();
                assert_eq!(encoded.bytes, baseline.finish().unwrap());
            } else {
                assert_eq!(encoded.bytes, raw);
            }
        }
    }

    #[test]
    fn small_payloads_and_unsupported_endpoints_remain_identity_encoded() {
        let small = serde_json::json!({"prompt": "small"});
        let encoded = encode_json(&small, true).unwrap();
        assert!(!encoded.compressed);
        assert_eq!(
            encoded.bytes.as_ref(),
            serde_json::to_vec(&small).unwrap().as_slice()
        );

        let large = serde_json::json!({"prompt": "repeated context ".repeat(10_000)});
        let encoded = encode_json(&large, false).unwrap();
        assert!(!encoded.compressed);
        assert_eq!(
            encoded.bytes.as_ref(),
            serde_json::to_vec(&large).unwrap().as_slice()
        );
    }
}
