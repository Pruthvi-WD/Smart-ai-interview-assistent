import { describe, expect, it } from "vitest";
import {
  combineTranscriptSegments,
  computeDeliveryMetrics,
  extractSessionTranscript,
} from "../src/hooks/useSpeechRecognition";
import {
  appendLiveFinalChunk,
  computeRmsLevel,
  downsampleTo16kHz,
  encodeWavFromPcm16,
  int16ToBase64,
  mergeStreamingTranscript,
} from "../src/lib/audioUtils";

describe("Speech transcript accumulation across recognition restarts", () => {
  it("preserves prior speech across 3 simulated Chrome recognition restarts and manual edits", () => {
    let committed = "";

    // Session 1 (0–30s)
    const session1 = extractSessionTranscript([
      { isFinal: true, 0: { transcript: "First we identified the database bottleneck" } },
      { isFinal: true, 0: { transcript: "using slow query logs." } },
    ]);
    let full = combineTranscriptSegments(committed, session1);
    expect(full).toBe("First we identified the database bottleneck using slow query logs.");

    // Restart 1 -> commit previous full transcript
    committed = full;
    const session2 = extractSessionTranscript([
      { isFinal: true, 0: { transcript: "Next we added a composite index" } },
    ]);
    full = combineTranscriptSegments(committed, session2);
    expect(full).toBe(
      "First we identified the database bottleneck using slow query logs. Next we added a composite index"
    );

    // Restart 2 -> commit again
    committed = full;
    const session3 = extractSessionTranscript([
      { isFinal: false, 0: { transcript: "which cut p99 latency by 65 percent." } },
    ]);
    full = combineTranscriptSegments(committed, session3);
    expect(full).toContain("First we identified the database bottleneck");
    expect(full).toContain("Next we added a composite index");
    expect(full).toContain("which cut p99 latency by 65 percent.");

    // Manual edit replaces committed cleanly and resuming appends without overwriting
    committed = `${full} We also documented the rollout.`;
    const resumedSession = extractSessionTranscript([
      { isFinal: true, 0: { transcript: "Finally we set up alerts." } },
    ]);
    const finalTranscript = combineTranscriptSegments(committed, resumedSession);
    expect(finalTranscript).toContain("We also documented the rollout.");
    expect(finalTranscript).toContain("Finally we set up alerts.");
  });

  it("computes WPM, speaking time, pause, and filler rate accurately", () => {
    const metrics = computeDeliveryMetrics({
      transcript:
        "Um we migrated the billing service to PostgreSQL and reduced checkout latency by forty percent.",
      firstSpeechAt: 10_000,
      lastSpeechAt: 17_500, // 7.5s -> 8s rounded
      longestPauseMs: 2_400,
    });

    expect(metrics.wordCount).toBe(15);
    expect(metrics.speakingTimeSec).toBe(8);
    expect(metrics.wpm).toBe(113);
    expect(metrics.longestPauseSec).toBe(2.4);
    expect(metrics.fillerCount).toBe(1);
    expect(metrics.fillersPer100Words).toBe(6.7);
  });
});

describe("Low-latency PCM audio & Gemini Live transcript stitching", () => {
  it("downsamples 48kHz Float32 audio to 16kHz Int16 PCM and produces valid RIFF/WAVE bytes", () => {
    const input = new Float32Array(4800); // 100ms at 48kHz
    for (let i = 0; i < input.length; i++) {
      input[i] = Math.sin((2 * Math.PI * 440 * i) / 48000) * 0.5;
    }

    expect(computeRmsLevel(input)).toBeGreaterThan(0.3);

    const pcm16 = downsampleTo16kHz(input, 48_000, 16_000);
    expect(pcm16.length).toBe(1600); // exact 100ms at 16kHz
    expect(int16ToBase64(pcm16).length).toBeGreaterThan(100);

    const wav = encodeWavFromPcm16([pcm16], 16_000);
    expect(wav.byteLength).toBe(44 + 1600 * 2);
    expect(String.fromCharCode(wav[0], wav[1], wav[2], wav[3])).toBe("RIFF");
    expect(String.fromCharCode(wav[8], wav[9], wav[10], wav[11])).toBe("WAVE");
  });

  it("stitches incremental, punctuated, and cumulative live transcription chunks without duplicates", () => {
    let text = "";
    text = appendLiveFinalChunk(text, "We deployed");
    text = appendLiveFinalChunk(text, "Redis caching");
    text = appendLiveFinalChunk(text, ",");
    text = appendLiveFinalChunk(text, "cutting latency by 60%");
    text = appendLiveFinalChunk(text, ".");
    expect(text).toBe("We deployed Redis caching, cutting latency by 60%.");

    // Cumulative chunk containing existing prefix should not duplicate
    const cumulative = appendLiveFinalChunk(
      text,
      "We deployed Redis caching, cutting latency by 60%. Then we added failover."
    );
    expect(cumulative).toBe(
      "We deployed Redis caching, cutting latency by 60%. Then we added failover."
    );

    const merged = mergeStreamingTranscript("Intro sentence.", "Core architecture.", "and metrics");
    expect(merged.confirmed).toBe("Intro sentence. Core architecture.");
    expect(merged.interim).toBe("and metrics");
    expect(merged.full).toBe("Intro sentence. Core architecture. and metrics");
  });
});
