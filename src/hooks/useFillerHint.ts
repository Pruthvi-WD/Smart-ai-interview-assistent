import { useEffect, useRef, useState } from "react";
import { extractRealtimeFillers } from "@/shared/tracks";

export interface FillerHintState {
  lastAnalyzedLength: number;
  lastHintAt: number;
  lastSignature: string;
}

export interface FillerHintEvaluation {
  hint: string | null;
  nextState: FillerHintState;
}

const COOLDOWN_MS = 8000;

export function evaluateIncrementalFillerHint(
  transcript: string,
  state: FillerHintState,
  now: number
): FillerHintEvaluation {
  if (!transcript || transcript.length < state.lastAnalyzedLength) {
    return {
      hint: null,
      nextState: {
        lastAnalyzedLength: transcript.length,
        lastHintAt: state.lastHintAt,
        lastSignature: transcript.length === 0 ? "" : state.lastSignature,
      },
    };
  }

  const newlyAdded = transcript.slice(state.lastAnalyzedLength);
  if (!newlyAdded.trim()) {
    return {
      hint: null,
      nextState: { ...state, lastAnalyzedLength: transcript.length },
    };
  }

  const matches = extractRealtimeFillers(newlyAdded);
  if (matches.length < 2) {
    return {
      hint: null,
      nextState: { ...state, lastAnalyzedLength: transcript.length },
    };
  }

  if (now - state.lastHintAt < COOLDOWN_MS) {
    return {
      hint: null,
      nextState: { ...state, lastAnalyzedLength: transcript.length },
    };
  }

  const unique = Array.from(new Set(matches)).sort();
  const signature = unique.join(",");
  if (signature === state.lastSignature) {
    return {
      hint: null,
      nextState: { ...state, lastAnalyzedLength: transcript.length },
    };
  }

  return {
    hint: `Try a brief pause instead of repeating: ${unique.join(", ")}`,
    nextState: {
      lastAnalyzedLength: transcript.length,
      lastHintAt: now,
      lastSignature: signature,
    },
  };
}

export function useFillerHint(transcript: string, isListening: boolean): string | null {
  const [hint, setHint] = useState<string | null>(null);
  const stateRef = useRef<FillerHintState>({
    lastAnalyzedLength: 0,
    lastHintAt: 0,
    lastSignature: "",
  });
  const clearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!transcript) {
      stateRef.current = { lastAnalyzedLength: 0, lastHintAt: 0, lastSignature: "" };
      setHint(null);
      return;
    }
    if (!isListening) return;

    const result = evaluateIncrementalFillerHint(transcript, stateRef.current, Date.now());
    stateRef.current = result.nextState;

    if (result.hint) {
      setHint(result.hint);
      if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
      clearTimerRef.current = setTimeout(() => setHint(null), 4000);
    }
  }, [transcript, isListening]);

  useEffect(() => {
    return () => {
      if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
    };
  }, []);

  return hint;
}
