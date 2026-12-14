import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  AlertTriangle,
  Camera,
  Keyboard,
  Mic,
  Volume2,
  CheckCircle2,
  SlidersHorizontal,
} from "lucide-react";

interface DeviceCheckPanelProps {
  speechSupported: boolean;
  cameraAnalysisEnabled: boolean;
  onToggleCameraAnalysis: (enabled: boolean) => void;
  textOnlyMode: boolean;
  onToggleTextOnlyMode: (enabled: boolean) => void;
  voices: SpeechSynthesisVoice[];
  selectedVoice: SpeechSynthesisVoice | null;
  onSelectVoice: (voice: SpeechSynthesisVoice | null) => void;
  onTestSpeaker: () => void;
  isTestingSpeaker: boolean;
}

export default function DeviceCheckPanel({
  speechSupported,
  cameraAnalysisEnabled,
  onToggleCameraAnalysis,
  textOnlyMode,
  onToggleTextOnlyMode,
  voices,
  selectedVoice,
  onSelectVoice,
  onTestSpeaker,
  isTestingSpeaker,
}: DeviceCheckPanelProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [micReady, setMicReady] = useState(false);
  const [cameraOk, setCameraOk] = useState(false);
  const [showVoicePicker, setShowVoicePicker] = useState(false);

  useEffect(() => {
    if (textOnlyMode) {
      setMicLevel(0);
      setMicReady(false);
      setCameraOk(false);
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    let rafId = 0;

    const startCheck = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: { width: { ideal: 640 }, height: { ideal: 360 }, facingMode: "user" },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        if (videoRef.current && stream.getVideoTracks().length > 0) {
          videoRef.current.srcObject = stream;
          setCameraOk(true);
        }

        if (stream.getAudioTracks().length > 0 && typeof AudioContext !== "undefined") {
          setMicReady(true);
          audioCtx = new AudioContext();
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const buffer = new Uint8Array(analyser.frequencyBinCount);

          const poll = () => {
            if (cancelled) return;
            analyser.getByteFrequencyData(buffer);
            let sum = 0;
            for (let i = 0; i < buffer.length; i++) sum += buffer[i];
            const avg = sum / buffer.length;
            setMicLevel(Math.min(100, Math.round((avg / 90) * 100)));
            rafId = requestAnimationFrame(poll);
          };
          poll();
        }
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          if (!cancelled) setMicReady(true);
        } catch {
          if (!cancelled) setMicReady(false);
        }
      }
    };

    void startCheck();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (audioCtx) void audioCtx.close().catch(() => {});
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [textOnlyMode]);

  return (
    <div className="space-y-4 text-left">
      {!speechSupported && !textOnlyMode && (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-[#F5F3EF]/8 border border-[#F5F3EF]/25 text-[#CBC8C1] text-xs flex items-start gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#C8FF00]" />
          <div className="space-y-1">
            <p className="font-semibold text-[#F5F3EF]">
              Microphone capture is unavailable in this browser
            </p>
            <p className="leading-relaxed">
              Your current browser environment does not expose microphone input. Enable{" "}
              <strong className="text-[#F5F3EF]">Text-only mode</strong> below or allow microphone
              access to use live voice capture.
            </p>
          </div>
        </div>
      )}

      {/* Mode & Analysis Toggles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <label className="p-4 rounded-2xl editorial-card flex items-center justify-between gap-3 cursor-pointer hover:border-[#C8FF00]/60 transition-colors">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-[#050606] border border-[#2E3333] flex items-center justify-center text-[#F5F3EF] shrink-0">
              <Keyboard className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-semibold text-[#F5F3EF]">Text-only mode</div>
              <div className="text-[11px] text-[#9A9891]">No camera or mic; type answers</div>
            </div>
          </div>
          <input
            type="checkbox"
            checked={textOnlyMode}
            onChange={(e) => onToggleTextOnlyMode(e.target.checked)}
            className="h-4 w-4 accent-[#C8FF00] rounded"
          />
        </label>

        <label
          className={`p-4 rounded-2xl editorial-card flex items-center justify-between gap-3 transition-colors ${
            textOnlyMode ? "opacity-50 cursor-not-allowed" : "cursor-pointer hover:border-[#C8FF00]/60"
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-[#050606] border border-[#2E3333] flex items-center justify-center text-[#F5F3EF] shrink-0">
              <Camera className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-semibold text-[#F5F3EF]">
                Camera analysis (optional)
              </div>
              <div className="text-[11px] text-[#9A9891]">Local face-in-frame summary only</div>
            </div>
          </div>
          <input
            type="checkbox"
            disabled={textOnlyMode}
            checked={!textOnlyMode && cameraAnalysisEnabled}
            onChange={(e) => onToggleCameraAnalysis(e.target.checked)}
            className="h-4 w-4 accent-[#C8FF00] rounded"
          />
        </label>
      </div>

      {/* Live Device Check Card */}
      {!textOnlyMode && (
        <div className="p-5 rounded-2xl editorial-card grid grid-cols-1 sm:grid-cols-12 gap-5 items-center">
          <div className="sm:col-span-5 aspect-video rounded-xl overflow-hidden bg-[#050606] border border-[#2E3333] relative flex items-center justify-center">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              aria-label="Pre-interview camera check"
              className="w-full h-full object-cover transform scale-x-[-1]"
            />
            {!cameraOk && (
              <span className="absolute text-[11px] font-mono text-[#9A9891] px-2 text-center">
                Camera preview unavailable
              </span>
            )}
          </div>

          <div className="sm:col-span-7 space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#CBC8C1] flex items-center gap-1.5">
                  <Mic className="w-3.5 h-3.5 text-[#F5F3EF]" />
                  Microphone Level
                </span>
                <span className="text-[11px] font-mono text-[#C8FF00] font-semibold flex items-center gap-1">
                  {micReady ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" /> Ready
                    </>
                  ) : (
                    <span className="text-[#9A9891] font-normal">Check permissions</span>
                  )}
                </span>
              </div>
              <div
                className="w-full h-3 rounded-full bg-[#050606] border border-[#2E3333] p-0.5 overflow-hidden"
                role="meter"
                aria-label="Microphone input level"
                aria-valuenow={micLevel}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="h-full rounded-full iridescent-bar transition-all duration-100"
                  style={{ width: `${micLevel}%` }}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onTestSpeaker}
                className="editorial-btn-subtle rounded-full text-xs font-medium h-8 px-3.5 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5 mr-1.5" />
                {isTestingSpeaker ? "Stop Speaker Test" : "Test Speaker"}
              </Button>

              <div className="relative">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setShowVoicePicker((v) => !v)}
                  className="rounded-full text-xs font-medium text-[#CBC8C1] hover:text-[#F5F3EF] hover:bg-[#151818] h-8 px-3 cursor-pointer"
                  aria-expanded={showVoicePicker}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 mr-1.5" />
                  Voice: {selectedVoice ? selectedVoice.name.slice(0, 18) : "Default"}
                </Button>

                {showVoicePicker && voices.length > 0 && (
                  <div className="absolute left-0 mt-1.5 w-64 max-h-48 overflow-y-auto rounded-xl editorial-card shadow-xl p-1.5 z-30">
                    {voices.slice(0, 25).map((voice) => (
                      <button
                        key={`${voice.name}-${voice.lang}`}
                        type="button"
                        onClick={() => {
                          onSelectVoice(voice);
                          setShowVoicePicker(false);
                        }}
                        className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                          selectedVoice?.name === voice.name
                            ? "bg-[#C8FF00] text-[#050606] font-semibold"
                            : "text-[#F5F3EF] hover:bg-[#151818]"
                        }`}
                      >
                        <div className="truncate">{voice.name}</div>
                        <div
                          className={`text-[10px] font-mono ${
                            selectedVoice?.name === voice.name
                              ? "text-[#050606]/75"
                              : "text-[#9A9891]"
                          }`}
                        >
                          {voice.lang}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
