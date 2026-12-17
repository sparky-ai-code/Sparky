import { MicIcon, SquareIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../ui/button";

type State = "idle" | "requesting" | "recording" | "transcribing";
const MAX_MS = 29_000;
const MAX_RECORDING_BYTES = 2 * 1024 * 1024;
const SAMPLE_RATE = 16_000;

async function encodePcm16(chunks: Blob[], mimeType: string): Promise<ArrayBuffer> {
  const resampler = new OfflineAudioContext(1, 1, SAMPLE_RATE);
  const decoded = await resampler.decodeAudioData(
    await new Blob(chunks, { type: mimeType }).arrayBuffer(),
  );
  const frameCount = Math.min(decoded.length, SAMPLE_RATE * 30);
  const pcm = new ArrayBuffer(frameCount * 2);
  const out = new DataView(pcm);
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, i) =>
    decoded.getChannelData(i),
  );
  for (let frame = 0; frame < frameCount; frame++) {
    let mixed = 0;
    for (const channel of channels) mixed += channel[frame] ?? 0;
    const clamped = Math.max(-1, Math.min(1, mixed / channels.length));
    out.setInt16(frame * 2, Math.round(clamped < 0 ? clamped * 32_768 : clamped * 32_767), true);
  }
  return pcm;
}

interface Capture {
  recorder?: MediaRecorder;
  stream?: MediaStream;
  timeout?: ReturnType<typeof setTimeout>;
  nativeJob?: true;
}

function stopCapture(capture: Capture) {
  if (capture.timeout) clearTimeout(capture.timeout);
  if (capture.recorder && capture.recorder.state !== "inactive") capture.recorder.stop();
  capture.stream?.getTracks().forEach((track) => track.stop());
}

export function OfflineDictationButton({ onTranscript }: { onTranscript: (text: string) => void }) {
  const current = useRef<Capture | null>(null);
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<State>("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    void window.desktopBridge
      ?.isOfflineDictationAvailable?.()
      .then((available) => {
        if (mounted) setReady(available);
      })
      .catch(() => {});
    return () => {
      mounted = false;
      const capture = current.current;
      current.current = null;
      if (capture) {
        stopCapture(capture);
        if (capture.nativeJob)
          void window.desktopBridge?.cancelOfflineDictation?.().catch(() => {});
      }
    };
  }, []);

  if (!ready) return null;

  function cancel(message?: string) {
    const capture = current.current;
    current.current = null;
    if (capture) {
      stopCapture(capture);
      if (capture.nativeJob) void window.desktopBridge?.cancelOfflineDictation?.().catch(() => {});
    }
    setState("idle");
    setError(message ?? null);
  }

  async function start() {
    if (current.current) return;
    const capture: Capture = {};
    current.current = capture;
    setError(null);
    setState("requesting");
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("No microphone API");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (current.current !== capture) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      capture.stream = stream;
      const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 64_000 });
      capture.recorder = recorder;
      const chunks: Blob[] = [];
      let bytes = 0;
      recorder.ondataavailable = ({ data }) => {
        if (current.current !== capture || !data.size) return;
        bytes += data.size;
        if (bytes > MAX_RECORDING_BYTES) {
          cancel("This recording is too large. Try a shorter dictation.");
          return;
        }
        chunks.push(data);
      };
      recorder.onerror = () => {
        if (current.current === capture) cancel("Couldn’t record audio. Check your microphone.");
      };
      recorder.onstop = () => {
        stopCapture(capture);
        if (current.current !== capture) return;
        setState("transcribing");
        void (async () => {
          try {
            if (!chunks.length) {
              setError("No speech was captured. Try again.");
              return;
            }
            const pcm = await encodePcm16(chunks, recorder.mimeType);
            if (current.current !== capture) return;
            capture.nativeJob = true;
            const text = await window.desktopBridge?.transcribeOfflineDictation?.(pcm);
            if (current.current !== capture) return;
            if (text) onTranscript(text);
            else setError("No speech was captured. Try again.");
          } catch {
            if (current.current === capture)
              setError("Couldn’t transcribe this recording. Try a shorter dictation.");
          } finally {
            if (current.current === capture) {
              current.current = null;
              setState("idle");
            }
          }
        })();
      };
      recorder.start(1000);
      capture.timeout = setTimeout(() => stopCapture(capture), MAX_MS);
      setState("recording");
    } catch {
      if (current.current === capture)
        cancel("Couldn’t start recording. Check microphone permissions.");
    }
  }

  return (
    <div className="relative flex shrink-0 items-center gap-0.5">
      {state === "recording" ? (
        <Button
          type="button"
          size="icon-sm"
          variant="secondary"
          aria-label="Stop dictation and transcribe"
          title="Stop dictation and transcribe"
          onClick={() => {
            if (current.current) stopCapture(current.current);
          }}
        >
          <SquareIcon className="text-destructive" />
        </Button>
      ) : state === "idle" ? (
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label="Start offline dictation"
          title="Start offline dictation"
          onClick={() => void start()}
        >
          <MicIcon />
        </Button>
      ) : (
        <span role="status" className="px-1 text-xs text-muted-foreground">
          {state === "requesting" ? "Microphone…" : "Transcribing…"}
        </span>
      )}
      {state !== "idle" ? (
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          aria-label="Cancel dictation"
          title="Cancel dictation"
          onClick={() => cancel()}
        >
          <XIcon />
        </Button>
      ) : null}
      {error ? (
        <span
          role="alert"
          className="absolute right-0 bottom-full z-10 mb-2 w-52 rounded-lg border bg-background p-2 text-xs text-destructive shadow-sm"
        >
          {error}
        </span>
      ) : null}
    </div>
  );
}
