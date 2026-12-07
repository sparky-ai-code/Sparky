# tiny-voca (vendored)

The files in this folder are a copy of the plain-JavaScript port of the
tiny-voca speech model and its phonemizer (`tiny-voca.js`, `text.js`,
`dizione/`), taken from https://github.com/n4ze3m/tiny-voca at commit
`8ecb8f250ef9a7fea00a885662b80053e9de81ed`.

- Model: n4ze3m/tiny-voca on Hugging Face (about 4.5M parameters, 24 kHz mono, voices F2 and M2).
- Phonemizer: port of n4ze3m/dizione.
- License: Apache-2.0 (see `LICENSE` in this folder).

The model file itself is not part of the repository. The server downloads
`gguf/tiny-voca-js.gguf` once into the Sparky data folder (`read-aloud/`)
and serves it to the app. See `apps/server/src/readAloud/tinyVocaModelCache.ts`.

Files here are kept as upstream wrote them so they can be re-synced from
upstream. Do not hand-edit them; change the wrappers in the parent folder.
