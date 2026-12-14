import { useState, useEffect, useCallback, useRef } from "react";
import { auth } from "@/lib/firebase";
import { transcribeAudioOnServer } from "@/lib/gemini";
import {
  TARGET_SAMPLE_RATE,
  appendLiveFinalChunk,
  computeRmsLevel,
  downsampleTo16kHz,
  encodeWavFromPcm16,
  int16ToBase64,
  mergeStreamingTranscript,
  uint8ToBase64,
} from "@/lib/audioUtils";
import { countFillerWords } from "@/shared/tracks";
import type { DeliveryMetrics } from "@/shared/schemas";

interface BrowserSpeechRecognitionAlternative {
  transcript: string;
}

interface BrowserSpeechRecognitionResult {
  isFinal: boolean;
  0: BrowserSpeechRecognitionAlternative;
}

interface BrowserSpeechRecognitionEvent {
  results: ArrayLike<BrowserSpeechRecognitionResult>;
}

interface BrowserSpeechRecognitionErrorEvent {
  error: string;
}

interface BrowserSpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognitionInstance;

export type SpeechEngineMode = "idle" | "connecting" | "gemini-live" | "browser-fallback";

export interface UseSpeechRecognitionOptions {
  lang?: string;
  contextHint?: string;
  onError?: (errorCode: string, message: string) => void;
}

export function combineTranscriptSegments(committed: string, sessionText: string): string {
  const left = committed.trim();
  const right = sessionText.trim();
  if (!left) return right;
  if (!right) return left;
  return `${left} ${right}`;
}

export function extractSessionTranscript(results: ArrayLike<BrowserSpeechRecognitionResult>): string {
  const parts: string[] = [];
  for (let i = 0; i < results.length; i++) {
    const segment = results[i]?.[0]?.transcript?.trim();
    if (segment) parts.push(segment);
  }
  return parts.join(" ").trim();
}

export function computeDeliveryMetrics(params: {
  transcript: string;
  firstSpeechAt: number | null;
  lastSpeechAt: number | null;
  longestPauseMs: number;
  fallbackEndTime?: number;
}): DeliveryMetrics {
  const trimmed = params.transcript.trim();
  const wordCount = trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
  const fillerCount = countFillerWords(trimmed);
  const fillersPer100Words =
    wordCount > 0 ? Math.round(((fillerCount / wordCount) * 100) * 10) / 10 : 0;

  let speakingTimeSec = 0;
  if (params.firstSpeechAt !== null) {
    const endTs = params.lastSpeechAt ?? params.fallbackEndTime ?? params.firstSpeechAt;
    speakingTimeSec = Math.max(1, Math.round((endTs - params.firstSpeechAt) / 1000));
  }

  const wpm =
    wordCount > 0 && speakingTimeSec > 0 ? Math.round((wordCount / speakingTimeSec) * 60) : 0;
  const longestPauseSec = Math.round((params.longestPauseMs / 1000) * 10) / 10;

  return {
    wordCount,
    wpm,
    speakingTimeSec,
    longestPauseSec,
    fillerCount,
    fillersPer100Words,
  };
}

const MAX_RECORDED_SAMPLES = TARGET_SAMPLE_RATE * 240; // Up to 4 minutes of lossless 16kHz PCM
const MAX_PENDING_WS_CHUNKS = 80;
const VOICE_ACTIVITY_RMS_THRESHOLD = 0.012;
const MIN_SPEECH_FRAMES_FOR_VERIFY = 4; // ~250ms of actual vocal energy

function getPreferredRecorderMimeType(): {
  recorderMime: string;
  apiMime: "audio/webm" | "audio/ogg" | "audio/mp4";
} | null {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return null;
  }
  const candidates: Array<{
    recorderMime: string;
    apiMime: "audio/webm" | "audio/ogg" | "audio/mp4";
  }> = [
    { recorderMime: "audio/webm;codecs=opus", apiMime: "audio/webm" },
    { recorderMime: "audio/webm", apiMime: "audio/webm" },
    { recorderMime: "audio/ogg;codecs=opus", apiMime: "audio/ogg" },
    { recorderMime: "audio/mp4", apiMime: "audio/mp4" },
  ];
  for (const candidate of candidates) {
    if (MediaRecorder.isTypeSupported(candidate.recorderMime)) {
      return candidate;
    }
  }
  return null;
}

function getBrowserSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    webkitSpeechRecognition?: SpeechRecognitionCtor;
    SpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.webkitSpeechRecognition || win.SpeechRecognition || null;
}

export const useSpeechRecognition = (options?: UseSpeechRecognitionOptions) => {
  const lang = options?.lang || "en-US";
  const contextHintRef = useRef(options?.contextHint || "");
  contextHintRef.current = options?.contextHint || "";
  const onErrorRef = useRef(options?.onError);
  onErrorRef.current = options?.onError;

  const [transcript, setTranscriptState] = useState("");
  const [confirmedTranscript, setConfirmedTranscript] = useState("");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [isListening, setIsListening] = useState(false);
  const [isFinalizing, setIsFinalizing] = useState(false);
  const [engineMode, setEngineMode] = useState<SpeechEngineMode>("idle");
  const [isSupported, setIsSupported] = useState(true);

  // Core lifecycle & session version guard (prevents stale async callbacks after clear/question change)
  const isListeningRef = useRef(false);
  const sessionGenerationRef = useRef(0);
  const manuallyEditedRef = useRef(false);

  // Transcript state refs (accessed inside audio/WS callbacks without stale closures)
  const committedBaseRef = useRef("");
  const liveFinalRef = useRef("");
  const interimRef = useRef("");
  const fullTranscriptRef = useRef("");

  // Live audio & WebSocket capture refs
  const wsRef = useRef<WebSocket | null>(null);
  const wsReadyRef = useRef(false);
  const wsPendingChunksRef = useRef<string[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const scriptNodeRef = useRef<ScriptProcessorNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);

  // Full-audio recording refs for high-accuracy Gemini 3.5 Transcribe verification
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaRecorderMimeRef = useRef<"audio/webm" | "audio/ogg" | "audio/mp4" | null>(null);
  const mediaRecorderBlobsRef = useRef<Blob[]>([]);
  const recordedPcmChunksRef = useRef<Int16Array[]>([]);
  const recordedSampleCountRef = useRef(0);
  const speechFrameCountRef = useRef(0);
  const pendingVerificationRef = useRef<Promise<string> | null>(null);

  // Fallback browser Web Speech API ref (engaged only if live WS disconnects mid-answer)
  const fallbackRecRef = useRef<BrowserSpeechRecognitionInstance | null>(null);

  // Delivery analytics timing refs
  const firstSpeechAtRef = useRef<number | null>(null);
  const lastSpeechAtRef = useRef<number | null>(null);
  const longestPauseMsRef = useRef<number>(0);

  const syncTranscriptViews = useCallback(() => {
    const merged = mergeStreamingTranscript(
      committedBaseRef.current,
      liveFinalRef.current,
      interimRef.current
    );
    fullTranscriptRef.current = merged.full;
    setConfirmedTranscript(merged.confirmed);
    setInterimTranscript(merged.interim);
    setTranscriptState(merged.full);
  }, []);

  const recordVoiceActivityTimestamp = useCallback((now: number) => {
    if (firstSpeechAtRef.current === null) {
      firstSpeechAtRef.current = now;
    } else if (lastSpeechAtRef.current !== null) {
      const gap = now - lastSpeechAtRef.current;
      if (gap >= 1200 && gap > longestPauseMsRef.current) {
        longestPauseMsRef.current = gap;
      }
    }
    lastSpeechAtRef.current = now;
  }, []);

  const stopBrowserFallback = useCallback(() => {
    const rec = fallbackRecRef.current;
    fallbackRecRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {
        // Ignore stop races
      }
    }
  }, []);

  const startBrowserFallback = useCallback(() => {
    if (!isListeningRef.current || fallbackRecRef.current) return;
    const Ctor = getBrowserSpeechRecognitionCtor();
    if (!Ctor) return;

    try {
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = lang;

      // Snapshot everything confirmed so far before browser ASR streams incremental results
      const fallbackPrefix = mergeStreamingTranscript(
        committedBaseRef.current,
        liveFinalRef.current,
        ""
      ).confirmed;
      committedBaseRef.current = fallbackPrefix;
      liveFinalRef.current = "";
      interimRef.current = "";

      rec.onresult = (event: BrowserSpeechRecognitionEvent) => {
        if (!isListeningRef.current) return;
        recordVoiceActivityTimestamp(Date.now());
        const sessionText = extractSessionTranscript(event.results);
        liveFinalRef.current = sessionText;
        interimRef.current = "";
        syncTranscriptViews();
      };

      rec.onerror = () => {
        // Silent — full-audio PCM/MediaRecorder verification still covers accuracy
      };

      rec.onend = () => {
        if (!isListeningRef.current || fallbackRecRef.current !== rec) return;
        committedBaseRef.current = fullTranscriptRef.current;
        liveFinalRef.current = "";
        try {
          rec.start();
        } catch {
          // Ignore
        }
      };

      fallbackRecRef.current = rec;
      setEngineMode("browser-fallback");
      rec.start();
    } catch {
      // Ignore fallback init errors; full-audio verification still runs
    }
  }, [lang, recordVoiceActivityTimestamp, syncTranscriptViews]);

  const teardownAudioAndSocket = useCallback(
    async (options?: { flushSocket?: boolean }): Promise<Blob | null> => {
      stopBrowserFallback();

      // Stop MediaRecorder and wait briefly for its final dataavailable chunk
      let recordedBlob: Blob | null = null;
      const recorder = mediaRecorderRef.current;
      mediaRecorderRef.current = null;
      if (recorder && recorder.state !== "inactive") {
        recordedBlob = await new Promise<Blob | null>((resolve) => {
          const timeout = setTimeout(() => {
            if (mediaRecorderBlobsRef.current.length > 0) {
              resolve(
                new Blob(mediaRecorderBlobsRef.current, {
                  type: recorder.mimeType || "audio/webm",
                })
              );
            } else {
              resolve(null);
            }
          }, 450);

          recorder.onstop = () => {
            clearTimeout(timeout);
            if (mediaRecorderBlobsRef.current.length > 0) {
              resolve(
                new Blob(mediaRecorderBlobsRef.current, {
                  type: recorder.mimeType || "audio/webm",
                })
              );
            } else {
              resolve(null);
            }
          };

          try {
            recorder.stop();
          } catch {
            clearTimeout(timeout);
            resolve(null);
          }
        });
      } else if (mediaRecorderBlobsRef.current.length > 0) {
        recordedBlob = new Blob(mediaRecorderBlobsRef.current, {
          type: mediaRecorderMimeRef.current || "audio/webm",
        });
      }

      // Disconnect audio graph cleanly
      if (workletNodeRef.current) {
        workletNodeRef.current.port.onmessage = null;
        try {
          workletNodeRef.current.disconnect();
        } catch {
          // Ignore
        }
        workletNodeRef.current = null;
      }

      if (scriptNodeRef.current) {
        scriptNodeRef.current.onaudioprocess = null;
        try {
          scriptNodeRef.current.disconnect();
        } catch {
          // Ignore
        }
        scriptNodeRef.current = null;
      }

      if (sourceNodeRef.current) {
        try {
          sourceNodeRef.current.disconnect();
        } catch {
          // Ignore
        }
        sourceNodeRef.current = null;
      }

      if (silentGainRef.current) {
        try {
          silentGainRef.current.disconnect();
        } catch {
          // Ignore
        }
        silentGainRef.current = null;
      }

      if (audioCtxRef.current) {
        const ctx = audioCtxRef.current;
        audioCtxRef.current = null;
        void ctx.close().catch(() => {});
      }

      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
      }

      // Flush and close Live WebSocket
      const ws = wsRef.current;
      wsRef.current = null;
      wsReadyRef.current = false;
      wsPendingChunksRef.current = [];

      if (ws) {
        if (options?.flushSocket && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send(JSON.stringify({ type: "flush" }));
          } catch {
            // Ignore
          }
          await new Promise((resolve) => setTimeout(resolve, 260));
        }
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        try {
          if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
            ws.close(1000, "Recording stopped");
          }
        } catch {
          // Ignore
        }
      }

      setEngineMode("idle");
      return recordedBlob;
    },
    [stopBrowserFallback]
  );

  /**
   * Sends the complete recorded audio segment to Gemini 3.5 Transcribe for
   * high-accuracy verbatim verification, preserving every spoken word & technical term.
   */
  const runFullAudioVerification = useCallback(
    async (params: {
      recordedBlob: Blob | null;
      pcmChunks: Int16Array[];
      speechFrames: number;
      basePrefix: string;
      liveSnapshot: string;
      generation: number;
      overrideContextHint?: string;
    }): Promise<string> => {
      const {
        recordedBlob,
        pcmChunks,
        speechFrames,
        basePrefix,
        liveSnapshot,
        generation,
        overrideContextHint,
      } = params;

      // Skip server call if user typed manually or spoke nothing audible
      if (manuallyEditedRef.current || speechFrames < MIN_SPEECH_FRAMES_FOR_VERIFY) {
        return combineTranscriptSegments(basePrefix, liveSnapshot);
      }

      if (!auth.currentUser) {
        return combineTranscriptSegments(basePrefix, liveSnapshot);
      }

      let audioBase64 = "";
      let mimeType: "audio/wav" | "audio/webm" | "audio/ogg" | "audio/mp4" = "audio/wav";

      try {
        // Prefer compact WebM/Opus or OGG/Opus MediaRecorder blob for ultra-fast upload (<100ms)
        if (recordedBlob && recordedBlob.size >= 800 && recordedBlob.size <= 7_500_000) {
          const arrayBuffer = await recordedBlob.arrayBuffer();
          audioBase64 = uint8ToBase64(new Uint8Array(arrayBuffer));
          mimeType = mediaRecorderMimeRef.current || "audio/webm";
        } else if (pcmChunks.length > 0) {
          const wavBytes = encodeWavFromPcm16(pcmChunks, TARGET_SAMPLE_RATE);
          if (wavBytes.byteLength >= 4000 && wavBytes.byteLength <= 7_800_000) {
            audioBase64 = uint8ToBase64(wavBytes);
            mimeType = "audio/wav";
          }
        }
      } catch {
        return combineTranscriptSegments(basePrefix, liveSnapshot);
      }

      if (!audioBase64) {
        return combineTranscriptSegments(basePrefix, liveSnapshot);
      }

      setIsFinalizing(true);
      try {
        const result = await transcribeAudioOnServer({
          audioBase64,
          mimeType,
          language: lang,
          contextHint: overrideContextHint || contextHintRef.current || undefined,
        });

        const verifiedSegment = (result.transcript || "").trim();
        const combined = verifiedSegment
          ? combineTranscriptSegments(basePrefix, verifiedSegment)
          : combineTranscriptSegments(basePrefix, liveSnapshot);

        // Only apply to live UI if the user hasn't cleared, switched questions, or manually edited
        if (
          sessionGenerationRef.current === generation &&
          !manuallyEditedRef.current &&
          !isListeningRef.current
        ) {
          committedBaseRef.current = combined;
          liveFinalRef.current = "";
          interimRef.current = "";
          fullTranscriptRef.current = combined;
          setConfirmedTranscript(combined);
          setInterimTranscript("");
          setTranscriptState(combined);
        }

        return combined;
      } catch (err) {
        console.warn("Full-audio verification skipped, keeping live transcript:", err);
        return combineTranscriptSegments(basePrefix, liveSnapshot);
      } finally {
        if (sessionGenerationRef.current === generation) {
          setIsFinalizing(false);
        }
      }
    },
    [lang]
  );

  // Check browser microphone capture capability once on mount
  useEffect(() => {
    if (typeof window === "undefined") return;
    const hasGetUserMedia = Boolean(navigator.mediaDevices?.getUserMedia);
    const hasWebSpeech = Boolean(getBrowserSpeechRecognitionCtor());
    setIsSupported(hasGetUserMedia || hasWebSpeech);
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      isListeningRef.current = false;
      sessionGenerationRef.current += 1;
      void teardownAudioAndSocket({ flushSocket: false });
    };
  }, [teardownAudioAndSocket]);

  const setTranscript = useCallback(
    (nextValue: string) => {
      // Manual edit takes ownership so async audio events never overwrite typed edits
      manuallyEditedRef.current = true;
      recordedPcmChunksRef.current = [];
      recordedSampleCountRef.current = 0;
      mediaRecorderBlobsRef.current = [];
      speechFrameCountRef.current = 0;
      pendingVerificationRef.current = null;

      if (isListeningRef.current) {
        isListeningRef.current = false;
        setIsListening(false);
        void teardownAudioAndSocket({ flushSocket: false });
      }

      committedBaseRef.current = nextValue;
      liveFinalRef.current = "";
      interimRef.current = "";
      fullTranscriptRef.current = nextValue;
      setConfirmedTranscript(nextValue);
      setInterimTranscript("");
      setTranscriptState(nextValue);
    },
    [teardownAudioAndSocket]
  );

  const startListening = useCallback(() => {
    if (isListeningRef.current) return;
    if (typeof window === "undefined") return;

    const generation = ++sessionGenerationRef.current;
    isListeningRef.current = true;
    manuallyEditedRef.current = false;
    setIsListening(true);
    setEngineMode("connecting");

    // Lock in any previously spoken or manually edited text as the immutable prefix
    committedBaseRef.current = fullTranscriptRef.current.trim();
    liveFinalRef.current = "";
    interimRef.current = "";
    recordedPcmChunksRef.current = [];
    recordedSampleCountRef.current = 0;
    mediaRecorderBlobsRef.current = [];
    speechFrameCountRef.current = 0;
    pendingVerificationRef.current = null;
    wsReadyRef.current = false;
    wsPendingChunksRef.current = [];

    const beginCapture = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        startBrowserFallback();
        return;
      }

      // Acquire microphone stream and Firebase auth token in parallel for minimal startup latency
      const [streamResult, tokenResult] = await Promise.allSettled([
        navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
        }),
        auth.currentUser ? auth.currentUser.getIdToken() : Promise.resolve(""),
      ]);

      if (!isListeningRef.current || sessionGenerationRef.current !== generation) {
        if (streamResult.status === "fulfilled") {
          streamResult.value.getTracks().forEach((t) => t.stop());
        }
        return;
      }

      if (streamResult.status === "rejected") {
        isListeningRef.current = false;
        setIsListening(false);
        setEngineMode("idle");

        const errName = (streamResult.reason as { name?: string })?.name || "";
        if (errName === "NotAllowedError" || errName === "PermissionDeniedError") {
          onErrorRef.current?.(
            "not-allowed",
            "Microphone permission was denied. Allow mic access or switch to text mode."
          );
        } else {
          onErrorRef.current?.(
            "audio-capture",
            "No microphone input detected. Check your mic or switch to text mode."
          );
        }
        return;
      }

      const stream = streamResult.value;
      mediaStreamRef.current = stream;

      const idToken = tokenResult.status === "fulfilled" ? tokenResult.value : "";

      // 1. Start compact MediaRecorder backup in parallel for ultra-fast full-audio verification
      const recFormat = getPreferredRecorderMimeType();
      if (recFormat) {
        try {
          const recorder = new MediaRecorder(stream, {
            mimeType: recFormat.recorderMime,
            audioBitsPerSecond: 32_000,
          });
          mediaRecorderMimeRef.current = recFormat.apiMime;
          mediaRecorderBlobsRef.current = [];
          recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) {
              mediaRecorderBlobsRef.current.push(ev.data);
            }
          };
          recorder.start(250);
          mediaRecorderRef.current = recorder;
        } catch {
          mediaRecorderRef.current = null;
          mediaRecorderMimeRef.current = null;
        }
      }

      // 2. Open WebSocket to Gemini 3.5 Transcribe Live immediately
      if (idToken) {
        const wsProtocol = window.location.protocol === "https:" ? "wss:" : "ws:";
        const wsUrl = `${wsProtocol}//${window.location.host}/api/transcribe/live`;
        try {
          const ws = new WebSocket(wsUrl);
          wsRef.current = ws;

          ws.onopen = () => {
            if (sessionGenerationRef.current !== generation || wsRef.current !== ws) {
              ws.close();
              return;
            }
            ws.send(JSON.stringify({ type: "auth", token: idToken, lang }));
          };

          ws.onmessage = (event) => {
            if (sessionGenerationRef.current !== generation || !isListeningRef.current) return;
            let payload: { type?: string; text?: string; code?: string; message?: string };
            try {
              payload = JSON.parse(String(event.data));
            } catch {
              return;
            }

            if (payload.type === "ready") {
              wsReadyRef.current = true;
              setEngineMode("gemini-live");
              while (wsPendingChunksRef.current.length > 0 && ws.readyState === WebSocket.OPEN) {
                const queued = wsPendingChunksRef.current.shift();
                if (queued) {
                  ws.send(JSON.stringify({ type: "audio", data: queued }));
                }
              }
              return;
            }

            if (payload.type === "interim" && typeof payload.text === "string") {
              interimRef.current = payload.text;
              syncTranscriptViews();
              return;
            }

            if (payload.type === "final" && typeof payload.text === "string") {
              liveFinalRef.current = appendLiveFinalChunk(liveFinalRef.current, payload.text);
              interimRef.current = "";
              syncTranscriptViews();
              return;
            }

            if (payload.type === "error" || payload.type === "closed") {
              wsReadyRef.current = false;
              if (isListeningRef.current && sessionGenerationRef.current === generation) {
                startBrowserFallback();
              }
            }
          };

          ws.onerror = () => {
            wsReadyRef.current = false;
            if (isListeningRef.current && sessionGenerationRef.current === generation) {
              startBrowserFallback();
            }
          };

          ws.onclose = () => {
            wsReadyRef.current = false;
            if (
              isListeningRef.current &&
              sessionGenerationRef.current === generation &&
              wsRef.current === ws
            ) {
              startBrowserFallback();
            }
          };
        } catch {
          startBrowserFallback();
        }
      } else {
        startBrowserFallback();
      }

      // 3. Start low-latency ~64ms 16kHz PCM audio pipeline (AudioWorklet with ScriptProcessor fallback)
      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

      if (!AudioCtxCtor) {
        startBrowserFallback();
        return;
      }

      const audioCtx = new AudioCtxCtor({ latencyHint: "interactive" });
      if (audioCtx.state === "suspended") {
        await audioCtx.resume().catch(() => {});
      }

      if (!isListeningRef.current || sessionGenerationRef.current !== generation) {
        void audioCtx.close().catch(() => {});
        return;
      }

      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      sourceNodeRef.current = source;

      // Zero-gain sink keeps the Web Audio graph pulling without speaker feedback
      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;
      silentGain.connect(audioCtx.destination);
      silentGainRef.current = silentGain;

      const handleFloatFrame = (floatFrame: Float32Array) => {
        if (!isListeningRef.current || sessionGenerationRef.current !== generation) return;

        // Track real acoustic voice activity for accurate pause & WPM analytics
        const rms = computeRmsLevel(floatFrame);
        if (rms >= VOICE_ACTIVITY_RMS_THRESHOLD) {
          speechFrameCountRef.current += 1;
          recordVoiceActivityTimestamp(Date.now());
        }

        // Exact downsampling from hardware rate (48kHz / 44.1kHz) to crisp 16kHz Int16 PCM
        const pcm16 = downsampleTo16kHz(floatFrame, audioCtx.sampleRate, TARGET_SAMPLE_RATE);
        if (pcm16.length === 0) return;

        // Accumulate lossless PCM backup up to 4 minutes
        if (recordedSampleCountRef.current + pcm16.length <= MAX_RECORDED_SAMPLES) {
          recordedPcmChunksRef.current.push(pcm16);
          recordedSampleCountRef.current += pcm16.length;
        }

        // Stream immediately over WebSocket (or queue during initial ~150ms handshake)
        const base64Chunk = int16ToBase64(pcm16);
        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN && wsReadyRef.current) {
          ws.send(JSON.stringify({ type: "audio", data: base64Chunk }));
        } else if (wsPendingChunksRef.current.length < MAX_PENDING_WS_CHUNKS) {
          wsPendingChunksRef.current.push(base64Chunk);
        }
      };

      let workletAttached = false;
      if (audioCtx.audioWorklet && typeof AudioWorkletNode !== "undefined") {
        try {
          await audioCtx.audioWorklet.addModule("/pcm-capture-worklet.js");
          if (!isListeningRef.current || sessionGenerationRef.current !== generation) return;
          const workletNode = new AudioWorkletNode(audioCtx, "pcm-capture-processor");
          workletNode.port.onmessage = (event: MessageEvent<Float32Array>) => {
            if (event.data instanceof Float32Array) {
              handleFloatFrame(event.data);
            }
          };
          source.connect(workletNode);
          workletNode.connect(silentGain);
          workletNodeRef.current = workletNode;
          workletAttached = true;
        } catch {
          workletAttached = false;
        }
      }

      if (!workletAttached && isListeningRef.current && sessionGenerationRef.current === generation) {
        // Low-latency 2048-sample fallback (~42ms at 48kHz / ~46ms at 44.1kHz)
        const scriptNode = audioCtx.createScriptProcessor(2048, 1, 1);
        scriptNode.onaudioprocess = (event: AudioProcessingEvent) => {
          const inputData = event.inputBuffer.getChannelData(0);
          handleFloatFrame(new Float32Array(inputData));
        };
        source.connect(scriptNode);
        scriptNode.connect(silentGain);
        scriptNodeRef.current = scriptNode;
      }
    };

    void beginCapture();
  }, [lang, recordVoiceActivityTimestamp, startBrowserFallback, syncTranscriptViews]);

  const stopListening = useCallback(() => {
    if (!isListeningRef.current) {
      return;
    }

    const generation = sessionGenerationRef.current;
    isListeningRef.current = false;
    setIsListening(false);

    const basePrefix = committedBaseRef.current;
    const pcmSnapshot = recordedPcmChunksRef.current.slice();
    const speechFrames = speechFrameCountRef.current;

    recordedPcmChunksRef.current = [];
    recordedSampleCountRef.current = 0;
    speechFrameCountRef.current = 0;

    const verifyPromise = (async () => {
      const recordedBlob = await teardownAudioAndSocket({ flushSocket: true });
      const liveSnapshot = mergeStreamingTranscript(
        "",
        liveFinalRef.current,
        interimRef.current
      ).full;

      // Immediately commit live text before async verification finishes
      const immediateFull = combineTranscriptSegments(basePrefix, liveSnapshot);
      if (sessionGenerationRef.current === generation && !manuallyEditedRef.current) {
        committedBaseRef.current = immediateFull;
        liveFinalRef.current = "";
        interimRef.current = "";
        fullTranscriptRef.current = immediateFull;
        setConfirmedTranscript(immediateFull);
        setInterimTranscript("");
        setTranscriptState(immediateFull);
      }

      return runFullAudioVerification({
        recordedBlob,
        pcmChunks: pcmSnapshot,
        speechFrames,
        basePrefix,
        liveSnapshot,
        generation,
      });
    })();

    pendingVerificationRef.current = verifyPromise;
    void verifyPromise.finally(() => {
      if (pendingVerificationRef.current === verifyPromise) {
        pendingVerificationRef.current = null;
      }
    });
  }, [runFullAudioVerification, teardownAudioAndSocket]);

  /**
   * Stops active capture (if still listening) and awaits full-audio Gemini 3.5 Transcribe
   * verification so every spoken word is accurately recorded before submission.
   */
  const finalizeTranscript = useCallback(
    async (overrideContextHint?: string): Promise<string> => {
      if (manuallyEditedRef.current) {
        return fullTranscriptRef.current.trim();
      }

      if (isListeningRef.current) {
        const generation = sessionGenerationRef.current;
        isListeningRef.current = false;
        setIsListening(false);

        const basePrefix = committedBaseRef.current;
        const pcmSnapshot = recordedPcmChunksRef.current.slice();
        const speechFrames = speechFrameCountRef.current;

        recordedPcmChunksRef.current = [];
        recordedSampleCountRef.current = 0;
        speechFrameCountRef.current = 0;

        const recordedBlob = await teardownAudioAndSocket({ flushSocket: true });
        const liveSnapshot = mergeStreamingTranscript(
          "",
          liveFinalRef.current,
          interimRef.current
        ).full;

        const finalResult = await runFullAudioVerification({
          recordedBlob,
          pcmChunks: pcmSnapshot,
          speechFrames,
          basePrefix,
          liveSnapshot,
          generation,
          overrideContextHint,
        });
        return finalResult.trim();
      }

      if (pendingVerificationRef.current) {
        try {
          const verified = await pendingVerificationRef.current;
          return verified.trim();
        } catch {
          return fullTranscriptRef.current.trim();
        }
      }

      return fullTranscriptRef.current.trim();
    },
    [runFullAudioVerification, teardownAudioAndSocket]
  );

  const clearTranscript = useCallback(() => {
    const wasListening = isListeningRef.current;
    sessionGenerationRef.current += 1;
    manuallyEditedRef.current = false;
    pendingVerificationRef.current = null;

    committedBaseRef.current = "";
    liveFinalRef.current = "";
    interimRef.current = "";
    fullTranscriptRef.current = "";
    recordedPcmChunksRef.current = [];
    recordedSampleCountRef.current = 0;
    mediaRecorderBlobsRef.current = [];
    speechFrameCountRef.current = 0;

    firstSpeechAtRef.current = null;
    lastSpeechAtRef.current = null;
    longestPauseMsRef.current = 0;

    setConfirmedTranscript("");
    setInterimTranscript("");
    setTranscriptState("");
    setIsFinalizing(false);

    if (wasListening) {
      isListeningRef.current = false;
      setIsListening(false);
      void teardownAudioAndSocket({ flushSocket: false }).then(() => {
        startListening();
      });
    }
  }, [startListening, teardownAudioAndSocket]);

  const getDeliveryMetrics = useCallback((overrideTranscript?: string): DeliveryMetrics => {
    return computeDeliveryMetrics({
      transcript: overrideTranscript ?? fullTranscriptRef.current,
      firstSpeechAt: firstSpeechAtRef.current,
      lastSpeechAt: lastSpeechAtRef.current,
      longestPauseMs: longestPauseMsRef.current,
      fallbackEndTime: Date.now(),
    });
  }, []);

  return {
    transcript,
    confirmedTranscript,
    interimTranscript,
    isListening,
    isFinalizing,
    engineMode,
    isSupported,
    startListening,
    stopListening,
    finalizeTranscript,
    clearTranscript,
    setTranscript,
    getDeliveryMetrics,
  };
};
