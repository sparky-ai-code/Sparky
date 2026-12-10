# tiny-voca (vendored)

The files in this folder are a copy of the plain-JavaScript port of the
tiny-voca speech model and its phonemizer (`tiny-voca.js`, `text.js`,
`dizione/`), taken from https://github.com/n4ze3m/tiny-voca at commit
`8ecb8f250ef9a7fea00a885662b80053e9de81ed`.

- Model: n4ze3m/tiny-voca on Hugging Face (about 4.5M parameters, 24 kHz mono, voices F2 and M2).
- Phonemizer: port of n4ze3m/dizione.
- License: Apache-2.0 (see `apps/desktop/resources/read-aloud/LICENSE`, the single copy kept in the repo).

The model file (`gguf/tiny-voca-js.gguf`) is bundled with the desktop app in
`apps/desktop/resources/read-aloud/`. The server serves it to the app from the
path in `SPARKY_READ_ALOUD_MODEL_PATH`, which the desktop app sets. See
`apps/server/src/readAloud/bundledTinyVocaModel.ts`.

Files here are kept as upstream wrote them so they can be re-synced from
upstream. Do not hand-edit them; change the wrappers in the parent folder.
