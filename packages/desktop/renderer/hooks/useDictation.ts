/**
 * useDictation — 100% local speech-to-text (Whisper via transformers.js).
 *
 * Privacy: audio never leaves the machine. The Whisper model is fetched once
 * from the HuggingFace CDN, then cached by the browser; transcription runs
 * in-process on WASM/WebGPU. No cloud STT, no Google Web Speech API.
 *
 * Flow: start() → MediaRecorder captures mic → stop() decodes the audio to
 * 16 kHz mono PCM (Chromium decodes webm/opus natively) → Whisper → French text.
 */
import { useCallback, useRef, useState } from "react";
import { decodeToPcm16k } from "@/lib/audio/decode-to-pcm16k";
import { DICTATION_BAR_COUNT, levelsFromAnalyser } from "@/lib/audio/dictation-levels";

export type DictationStatus =
  | "idle"
  | "recording"
  | "loading-model"
  | "transcribing"
  | "error";

export interface UseDictationResult {
  status: DictationStatus;
  /** True while capturing microphone audio. */
  recording: boolean;
  /** True while the model loads or transcribes. */
  busy: boolean;
  /** Niveaux micro (7 barres) pendant l'enregistrement. */
  levels: readonly number[];
  error: Error | null;
  /** Begin microphone capture. */
  start: () => Promise<void>;
  /** Stop capture and resolve to the transcript (empty string if nothing heard). */
  stop: () => Promise<string>;
  /** Abort capture without transcribing. */
  cancel: () => void;
}

const WHISPER_MODEL = "onnx-community/whisper-base";

type TranscriberInput = Float32Array | { raw: Float32Array; sampling_rate: number };

// Lazily-created singleton transcriber — the model is heavy, load it once.
type Transcriber = (
  audio: TranscriberInput,
  opts: Record<string, unknown>,
) => Promise<{ text: string } | Array<{ text: string }>>;
let transcriberPromise: Promise<Transcriber> | null = null;

async function getTranscriber(): Promise<Transcriber> {
  if (!transcriberPromise) {
    transcriberPromise = (async () => {
      // Dynamic import keeps transformers.js out of the main bundle.
      const { pipeline } = await import("@huggingface/transformers");
      const pipe = await pipeline("automatic-speech-recognition", WHISPER_MODEL);
      return pipe as unknown as Transcriber;
    })().catch((err: unknown) => {
      // Reset so a transient load failure (e.g. offline model fetch) can retry.
      transcriberPromise = null;
      throw err;
    });
  }
  return transcriberPromise;
}

export function useDictation(): UseDictationResult {
  const [status, setStatus] = useState<DictationStatus>("idle");
  const [error, setError] = useState<Error | null>(null);
  const [levels, setLevels] = useState<number[]>(() => Array(DICTATION_BAR_COUNT).fill(0));
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);

  const stopLevelLoop = useCallback(() => {
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    void audioCtxRef.current?.close();
    audioCtxRef.current = null;
    analyserRef.current = null;
    setLevels(Array(DICTATION_BAR_COUNT).fill(0));
  }, []);

  const tickLevels = useCallback(() => {
    const analyser = analyserRef.current;
    if (!analyser) return;
    setLevels(levelsFromAnalyser(analyser));
    rafRef.current = requestAnimationFrame(tickLevels);
  }, []);

  const stopStream = useCallback(() => {
    stopLevelLoop();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    mediaRecorderRef.current = null;
  }, [stopLevelLoop]);

  const start = useCallback(async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const Ctx: typeof AudioContext =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = new Ctx();
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analyserRef.current = analyser;
      rafRef.current = requestAnimationFrame(tickLevels);
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.start();
      mediaRecorderRef.current = recorder;
      setStatus("recording");
    } catch (err) {
      setStatus("error");
      setError(err instanceof Error ? err : new Error(String(err)));
    }
  }, [tickLevels]);

  const stop = useCallback(async (): Promise<string> => {
    const recorder = mediaRecorderRef.current;
    if (!recorder) return "";

    const recorded = await new Promise<Blob>((resolve) => {
      recorder.onstop = () => resolve(new Blob(chunksRef.current, { type: recorder.mimeType }));
      recorder.stop();
    });
    stopStream();

    if (recorded.size === 0) {
      setStatus("idle");
      return "";
    }

    try {
      setStatus("loading-model");
      const transcribe = await getTranscriber();
      setStatus("transcribing");
      const pcm = await decodeToPcm16k(recorded);
      const out = await transcribe(
        { raw: pcm, sampling_rate: 16000 },
        { language: "french", task: "transcribe" },
      );
      const text = (Array.isArray(out) ? out[0]?.text : out.text) ?? "";
      setStatus("idle");
      return text.trim();
    } catch (err) {
      setStatus("error");
      setError(err instanceof Error ? err : new Error(String(err)));
      return "";
    }
  }, [stopStream]);

  const cancel = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.onstop = null;
      recorder.stop();
    }
    chunksRef.current = [];
    stopStream();
    setStatus("idle");
  }, [stopStream]);

  return {
    status,
    recording: status === "recording",
    busy: status === "loading-model" || status === "transcribing",
    levels,
    error,
    start,
    stop,
    cancel,
  };
}
