# Offline voice dictation

On desktop, use the microphone next to the chat composer. Click Stop to
transcribe (or wait for the 29-second recording limit), or Cancel to discard.
Speech is inserted into the current draft without sending it. The plain web
client does not show the microphone.

The Electron build packages the CPU transcription engine used by Anomaly
Hex 3.8.1 and its Cohere Transcribe 2 Nano Q8 model, including redistribution
notices. The model contains 527,797,280 bytes before installer compression.
A build may fetch it or use `SPARKY_HEX_BUILD_MODEL` to point at a local copy.
Both paths check the same size and SHA-256; packaging fails if the model is
missing or wrong. The installed app does not download it.

Build prerequisites: a working CMake toolchain and Git on the target platform
(Xcode on macOS, MSVC on Windows, and a C/C++ compiler on Linux). The Linux
helper must be built on its target architecture. macOS universal builds combine
the Intel and Apple Silicon helpers; Windows selects x64 or ARM64 in CMake.

The browser requests microphone access only on a click, and discards the
recording on cancel or if the composer closes. Audio is decoded in memory,
passed to the local helper over a pipe, and never written as a recording.
No cloud inference, OpenCode rewrite, external Hex app, or background listener
is used.
