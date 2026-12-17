#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif
#include "transcribe.h"

/* 16 kHz signed PCM16LE over stdin; the only other input is the fixed asset
 * in our working directory. No audio files, shell, URL, or downloader. */
#define MAX_SAMPLES (16000 * 30)
#define CHUNK_BYTES 8192

int main(void) {
#ifdef _WIN32
    if (_setmode(_fileno(stdin), _O_BINARY) < 0) return 2;
#endif
    float *samples = malloc(sizeof(float) * MAX_SAMPLES);
    if (samples == NULL) return 2;
    unsigned char input[CHUNK_BYTES];
    size_t count = 0, n;
    float peak = 0.0f;
    while ((n = fread(input, 1, sizeof(input), stdin)) != 0) {
        if (n % 2 != 0 || n / 2 > MAX_SAMPLES - count) {
            free(samples);
            return 2;
        }
        for (size_t i = 0; i < n; i += 2) {
            int sample = input[i] | (input[i + 1] << 8);
            if (sample >= 32768) sample -= 65536;
            const float value = sample / 32768.0f;
            samples[count++] = value;
            const float absolute = value < 0 ? -value : value;
            if (absolute > peak) peak = absolute;
        }
    }
    if (ferror(stdin) || count == 0) {
        free(samples);
        return 2;
    }
    /* Keep absolute silence from being hallucinated into words. */
    if (peak < 0.002f) {
        free(samples);
        return 0;
    }

    struct transcribe_model_load_params load_params;
    transcribe_model_load_params_init(&load_params);
    load_params.backend = TRANSCRIBE_BACKEND_CPU;
    struct transcribe_session_params session_params;
    transcribe_session_params_init(&session_params);
    session_params.n_threads = 4;
    struct transcribe_session *session = NULL;
    transcribe_status status = transcribe_open(
        "cohere-transcribe-2.0-nano-Q8_0.gguf", &load_params, &session_params, &session
    );
    if (status != TRANSCRIBE_OK) {
        fprintf(stderr, "could not open bundled Hex model (%s)\n", transcribe_status_string(status));
        free(samples);
        return 3;
    }

    struct transcribe_run_params params;
    transcribe_run_params_init(&params);
    params.transcript_style = TRANSCRIBE_TRANSCRIPT_STYLE_CLEAN;
    status = transcribe_run(session, samples, (int) count, &params);
    free(samples);
    if (status == TRANSCRIBE_OK) {
        const char *text = transcribe_full_text(session);
        if (text != NULL) puts(text);
    } else {
        fprintf(stderr, "Hex transcription failed (%s)\n", transcribe_status_string(status));
    }
    transcribe_close(session);
    return status == TRANSCRIBE_OK ? 0 : 4;
}
