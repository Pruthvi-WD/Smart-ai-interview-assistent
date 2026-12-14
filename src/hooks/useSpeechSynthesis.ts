import { useState, useEffect, useCallback, useRef } from "react";

export interface SpeechSynthesisOptions {
  rate?: number;
  pitch?: number;
  volume?: number;
  voiceName?: string;
}

export function useSpeechSynthesis(preferredLang: string = "en-US") {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoice, setSelectedVoice] = useState<SpeechSynthesisVoice | null>(null);

  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const activeCallbackRef = useRef<(() => void) | null>(null);
  const startWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const endWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keepaliveRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const userPausedRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (startWatchdogRef.current) {
      clearTimeout(startWatchdogRef.current);
      startWatchdogRef.current = null;
    }
    if (endWatchdogRef.current) {
      clearTimeout(endWatchdogRef.current);
      endWatchdogRef.current = null;
    }
    if (keepaliveRef.current) {
      clearInterval(keepaliveRef.current);
      keepaliveRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;

    const updateVoices = () => {
      const availableVoices = window.speechSynthesis.getVoices();
      setVoices(availableVoices);
      if (availableVoices.length === 0) return;

      setSelectedVoice((prev) => {
        if (prev && availableVoices.some((v) => v.name === prev.name)) {
          return prev;
        }
        const langPrefix = preferredLang.split("-")[0].toLowerCase();
        const exactMatch = availableVoices.find(
          (v) =>
            v.lang.toLowerCase() === preferredLang.toLowerCase() &&
            (v.name.includes("Google") ||
              v.name.includes("Natural") ||
              v.name.includes("Samantha") ||
              v.name.includes("Daniel"))
        );
        return (
          exactMatch ||
          availableVoices.find((v) => v.lang.toLowerCase() === preferredLang.toLowerCase()) ||
          availableVoices.find((v) => v.lang.toLowerCase().startsWith(langPrefix)) ||
          availableVoices[0] ||
          null
        );
      });
    };

    updateVoices();
    window.speechSynthesis.onvoiceschanged = updateVoices;

    return () => {
      clearTimers();
      if (window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, [preferredLang, clearTimers]);

  const speak = useCallback(
    (text: string, onEnd?: () => void, options?: SpeechSynthesisOptions) => {
      clearTimers();
      userPausedRef.current = false;

      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        onEnd?.();
        return;
      }

      window.speechSynthesis.cancel();

      const cleanText = text
        .replace(/[*_#`~[\]()]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

      if (!cleanText) {
        onEnd?.();
        return;
      }

      let settled = false;
      const finishOnce = () => {
        if (settled) return;
        settled = true;
        clearTimers();
        setIsSpeaking(false);
        setIsPaused(false);
        const cb = activeCallbackRef.current;
        activeCallbackRef.current = null;
        cb?.();
      };

      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.rate = options?.rate ?? 0.95;
      utterance.pitch = options?.pitch ?? 1.0;
      utterance.volume = options?.volume ?? 1.0;
      utterance.lang = preferredLang;

      const voiceToUse = options?.voiceName
        ? voices.find((v) => v.name === options.voiceName) || selectedVoice
        : selectedVoice;
      if (voiceToUse) {
        utterance.voice = voiceToUse;
      }

      utterance.onstart = () => {
        if (startWatchdogRef.current) {
          clearTimeout(startWatchdogRef.current);
          startWatchdogRef.current = null;
        }
        setIsSpeaking(true);
        setIsPaused(false);

        // Chrome long-utterance bug keepalive: pause/resume briefly every 10s so synthesis does not hang
        keepaliveRef.current = setInterval(() => {
          if (
            !settled &&
            !userPausedRef.current &&
            window.speechSynthesis.speaking &&
            !window.speechSynthesis.paused
          ) {
            window.speechSynthesis.pause();
            window.speechSynthesis.resume();
          }
        }, 10_000);
      };

      utterance.onend = () => {
        finishOnce();
      };

      utterance.onerror = () => {
        finishOnce();
      };

      activeCallbackRef.current = onEnd || null;
      utteranceRef.current = utterance;

      // Watchdog 1: if onstart never fires within 2s, cancel and trigger callback so timer always starts
      startWatchdogRef.current = setTimeout(() => {
        if (!settled) {
          try {
            window.speechSynthesis.cancel();
          } catch {
            // Ignore
          }
          finishOnce();
        }
      }, 2000);

      // Watchdog 2: if onend never fires within expected duration (text.length / 12 + 4s), recover
      const maxDurationMs = Math.ceil((cleanText.length / 12 + 4) * 1000);
      endWatchdogRef.current = setTimeout(() => {
        if (!settled) {
          try {
            window.speechSynthesis.cancel();
          } catch {
            // Ignore
          }
          finishOnce();
        }
      }, maxDurationMs);

      try {
        window.speechSynthesis.speak(utterance);
      } catch {
        finishOnce();
      }
    },
    [selectedVoice, voices, preferredLang, clearTimers]
  );

  const stop = useCallback(() => {
    clearTimers();
    activeCallbackRef.current = null;
    userPausedRef.current = false;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      setIsPaused(false);
    }
  }, [clearTimers]);

  const pause = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      userPausedRef.current = true;
      window.speechSynthesis.pause();
      setIsPaused(true);
    }
  }, []);

  const resume = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      userPausedRef.current = false;
      window.speechSynthesis.resume();
      setIsPaused(false);
    }
  }, []);

  return {
    speak,
    stop,
    pause,
    resume,
    isSpeaking,
    isPaused,
    voices,
    selectedVoice,
    setSelectedVoice,
  };
}
