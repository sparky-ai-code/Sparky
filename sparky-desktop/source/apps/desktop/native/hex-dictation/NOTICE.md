# Sparky's offline dictation bundle

- Anomaly's Hex 3.8.1 uses transcribe.cpp (MIT), fork revision
  `48a100638f108a5c65ebce08658fb05a08cdf000`.
  https://github.com/anomalyco/hex/blob/v3.8.1/Cargo.toml
- We compile only that speech engine, not the Hex app, launcher, history,
  downloading service, or OpenCode rewrite integration.
- Cohere Transcribe 2 Nano was developed by Cohere and Cohere Labs, under the
  Apache License 2.0. The converter identifies source revision `f99c597`.
  https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano/commit/f99c597
- The bundled `cohere-transcribe-2.0-nano-Q8_0.gguf` is the exact Hex catalog
  artifact converted and quantized by handy-computer. The conversion rearranges
  tensors and reduces numeric precision. Sparky redistributes it unchanged.
  https://huggingface.co/handy-computer/cohere-transcribe-2.0-nano-gguf/tree/e964315c3683c5c767418452ccce0819f455ac11
