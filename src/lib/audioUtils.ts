/**
 * Pure audio & streaming transcript utilities for low-latency 16kHz PCM capture,
 * lossless WAV fallback encoding, and gapless live transcript stitching.
 */

export const TARGET_SAMPLE_RATE = 16_000;

/**
 * Downsamples Float32 mono audio from any hardware rate (e.g., 48kHz, 44.1kHz, 16kHz)
 * into 16kHz signed 16-bit little-endian PCM using linear interpolation.
 */
export function downsampleTo16kHz(
  input: Float32Array,
  inputSampleRate: number,
  targetSampleRate = TARGET_SAMPLE_RATE
): Int16Array {
  if (input.length === 0) return new Int16Array(0);

  if (!Number.isFinite(inputSampleRate) || inputSampleRate <= 0 || inputSampleRate === targetSampleRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
    }
    return out;
  }

  const ratio = inputSampleRate / targetSampleRate;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(outputLength);

  for (let i = 0; i < outputLength; i++) {
    const exactIndex = i * ratio;
    const low = Math.floor(exactIndex);
    const high = Math.min(low + 1, input.length - 1);
    const frac = exactIndex - low;
    const sample = input[low] * (1 - frac) + input[high] * frac;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
  }

  return out;
}

/**
 * Computes root-mean-square amplitude in [0, 1] for voice activity detection.
 */
export function computeRmsLevel(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    sumSq += v * v;
  }
  return Math.sqrt(sumSq / samples.length);
}

/**
 * Converts raw bytes into base64 safely in chunks (avoids call-stack overflow on large buffers).
 */
export function uint8ToBase64(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  if (typeof Buffer !== "undefined" && typeof btoa === "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    let binary = "";
    for (let j = 0; j < sub.length; j++) {
      binary += String.fromCharCode(sub[j]);
    }
    parts.push(binary);
  }
  return btoa(parts.join(""));
}

/**
 * Encodes an Int16Array (little-endian PCM16) directly to base64.
 */
export function int16ToBase64(pcm: Int16Array): string {
  if (pcm.length === 0) return "";
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  return uint8ToBase64(bytes);
}

/**
 * Encodes a sequence of mono 16-bit PCM chunks into a standard RIFF/WAVE file.
 */
export function encodeWavFromPcm16(
  chunks: Int16Array[],
  sampleRate = TARGET_SAMPLE_RATE
): Uint8Array {
  let totalSamples = 0;
  for (const chunk of chunks) {
    totalSamples += chunk.length;
  }

  const dataByteLength = totalSamples * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM fmt chunk length
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(36, "data");
  view.setUint32(40, dataByteLength, true);

  let byteOffset = 44;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      view.setInt16(byteOffset, chunk[i], true);
      byteOffset += 2;
    }
  }

  return new Uint8Array(buffer);
}

/**
 * Normalizes spacing when appending an incremental or cumulative final transcription chunk.
 */
export function appendLiveFinalChunk(existing: string, incoming: string): string {
  if (!incoming) return existing;
  const trimmedIncoming = incoming.trim();
  if (!trimmedIncoming) return existing;

  const trimmedExisting = existing.trim();
  if (!trimmedExisting) return trimmedIncoming;

  // Handle cumulative payload safely without duplicating the prefix
  if (
    trimmedIncoming.length >= trimmedExisting.length &&
    trimmedIncoming.toLowerCase().startsWith(trimmedExisting.toLowerCase())
  ) {
    return trimmedIncoming;
  }

  // Handle exact duplicate repeat of the last phrase
  if (trimmedExisting.toLowerCase().endsWith(trimmedIncoming.toLowerCase()) && trimmedIncoming.length >= 6) {
    return trimmedExisting;
  }

  // Avoid inserting a space before punctuation or apostrophe contractions
  if (/^[.,!?;:'")\]}]/.test(trimmedIncoming)) {
    return `${trimmedExisting}${trimmedIncoming}`;
  }

  // Avoid double spaces when upstream includes leading/trailing whitespace
  if (/\s$/.test(existing) || /^\s/.test(incoming)) {
    return `${trimmedExisting} ${trimmedIncoming}`;
  }

  return `${trimmedExisting} ${trimmedIncoming}`;
}

/**
 * Combines committed base text, live finalized segments, and the active interim hypothesis.
 */
export function mergeStreamingTranscript(
  committed: string,
  liveFinal: string,
  interim: string
): { confirmed: string; interim: string; full: string } {
  const confirmed = appendLiveFinalChunk(committed, liveFinal);
  const cleanInterim = interim.trim();
  const full = cleanInterim ? appendLiveFinalChunk(confirmed, cleanInterim) : confirmed;
  return {
    confirmed,
    interim: cleanInterim,
    full,
  };
}
