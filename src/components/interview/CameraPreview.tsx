import { useEffect, useRef, useState } from "react";
import {
  CameraOff,
  Eye,
  EyeOff,
  Radio,
  ShieldCheck,
  UserCheck,
  UserX,
  Loader2,
} from "lucide-react";

export interface CameraFrameMetrics {
  facePresent: boolean;
  centeredEstimate: boolean;
  expressionEstimate: string | null;
}

interface CameraPreviewProps {
  onFrameMetrics?: (metrics: CameraFrameMetrics) => void;
  isListening?: boolean;
  analysisEnabled?: boolean;
}

export default function CameraPreview({
  onFrameMetrics,
  isListening = true,
  analysisEnabled = false,
}: CameraPreviewProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onFrameMetricsRef = useRef(onFrameMetrics);
  onFrameMetricsRef.current = onFrameMetrics;

  const [isCameraReady, setIsCameraReady] = useState(false);
  const [modelsReady, setModelsReady] = useState(false);
  const [modelsFailed, setModelsFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentExpression, setCurrentExpression] = useState<string | null>(null);
  const [showExpression, setShowExpression] = useState(false);
  const [faceCount, setFaceCount] = useState<number>(0);

  useEffect(() => {
    let isMounted = true;
    let activeStream: MediaStream | null = null;
    const videoEl = videoRef.current;

    const startVideo = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
        });
        activeStream = stream;
        if (videoRef.current && isMounted) {
          videoRef.current.srcObject = stream;
          setIsCameraReady(true);
        } else {
          stream.getTracks().forEach((track) => track.stop());
        }
      } catch (err) {
        console.error("Error accessing camera:", err);
        if (isMounted) {
          setError(
            "Camera access denied or unavailable. Check device permissions or use text mode."
          );
        }
      }
    };

    void startVideo();

    return () => {
      isMounted = false;
      if (activeStream) {
        activeStream.getTracks().forEach((track) => track.stop());
      }
      if (videoEl?.srcObject) {
        const stream = videoEl.srcObject as MediaStream;
        stream.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  useEffect(() => {
    if (!analysisEnabled) {
      setModelsReady(false);
      setFaceCount(0);
      setCurrentExpression(null);
      return;
    }

    let cancelled = false;
    let intervalId: ReturnType<typeof setInterval> | null = null;
    let faceapiModule: typeof import("face-api.js") | null = null;

    const runDetectionTick = async () => {
      if (cancelled || document.hidden || !faceapiModule || !videoRef.current) return;
      if (videoRef.current.readyState < 2) return;

      try {
        const detections = await faceapiModule
          .detectAllFaces(
            videoRef.current,
            new faceapiModule.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.4 })
          )
          .withFaceExpressions();

        if (cancelled) return;

        if (detections && detections.length > 0) {
          const primary = detections[0];
          const box = primary.detection.box;
          const vw = videoRef.current.videoWidth || 640;
          const vh = videoRef.current.videoHeight || 480;
          const centerX = (box.x + box.width / 2) / vw;
          const centerY = (box.y + box.height / 2) / vh;
          const centeredEstimate =
            centerX >= 0.28 && centerX <= 0.72 && centerY >= 0.2 && centerY <= 0.78;

          const sorted = Object.entries(primary.expressions).sort((a, b) => b[1] - a[1]);
          const topEmotion = sorted[0]?.[0] || null;
          const expressionEstimate = topEmotion
            ? topEmotion.charAt(0).toUpperCase() + topEmotion.slice(1)
            : null;

          setFaceCount(detections.length);
          setCurrentExpression(expressionEstimate);
          onFrameMetricsRef.current?.({
            facePresent: true,
            centeredEstimate,
            expressionEstimate,
          });
        } else {
          setFaceCount(0);
          setCurrentExpression(null);
          onFrameMetricsRef.current?.({
            facePresent: false,
            centeredEstimate: false,
            expressionEstimate: null,
          });
        }
      } catch {
        if (!cancelled) {
          setFaceCount(0);
          setCurrentExpression(null);
        }
      }
    };

    const startAnalysis = async () => {
      try {
        faceapiModule = await import("face-api.js");
        await Promise.all([
          faceapiModule.nets.tinyFaceDetector.loadFromUri("/models"),
          faceapiModule.nets.faceExpressionNet.loadFromUri("/models"),
        ]);
        if (cancelled) return;
        setModelsFailed(false);
        setModelsReady(true);

        intervalId = setInterval(() => {
          void runDetectionTick();
        }, 1000);
      } catch (err) {
        console.warn("Self-hosted face detection models unavailable:", err);
        if (!cancelled) {
          setModelsFailed(true);
        }
      }
    };

    void startAnalysis();

    return () => {
      cancelled = true;
      if (intervalId) clearInterval(intervalId);
    };
  }, [analysisEnabled]);

  return (
    <div className="relative rounded-2xl overflow-hidden border border-[#2E3333] aspect-video bg-[#050606]">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        aria-label="Local camera preview"
        className="w-full h-full object-cover transform scale-x-[-1]"
      />

      {/* Loading Overlay */}
      {!isCameraReady && !error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#050606]/92 text-[#F5F3EF] z-20 space-y-3">
          <Loader2 className="w-7 h-7 animate-spin text-[#C8FF00]" />
          <div className="text-center">
            <p className="text-xs font-mono uppercase tracking-[0.12em] text-[#F5F3EF]">
              Starting Camera Preview
            </p>
            <p className="text-[11px] text-[#9A9891] mt-1">Camera video stays in your browser</p>
          </div>
        </div>
      )}

      {/* Camera Denied / Error Overlay */}
      {error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#050606] text-center p-6 space-y-3 z-20">
          <div className="w-12 h-12 rounded-full bg-[#0E1010] border border-[#2E3333] flex items-center justify-center text-[#F5F3EF]">
            <CameraOff className="w-5 h-5" />
          </div>
          <div className="space-y-1 max-w-sm">
            <p className="text-sm font-medium text-[#F5F3EF]">{error}</p>
            <p className="text-xs text-[#9A9891]">
              You can continue using microphone capture or manual text entry.
            </p>
          </div>
        </div>
      )}

      {/* Top HUD Status Bar */}
      <div className="absolute top-3.5 left-3.5 right-3.5 flex flex-wrap items-center justify-between gap-2 pointer-events-none z-10">
        <div className="flex flex-wrap items-center gap-2">
          <div className="bg-[#050606]/85 backdrop-blur-md px-3 py-1 rounded-full flex items-center gap-2 border border-[#2E3333] text-[#F5F3EF]">
            <span className="w-2 h-2 rounded-full bg-[#FF5A4E] motion-safe:animate-ping" />
            <span className="text-[10px] font-mono font-semibold tracking-[0.1em] uppercase">
              Camera On
            </span>
          </div>

          {analysisEnabled && (
            <div
              className={`bg-[#050606]/85 backdrop-blur-md px-3 py-1 rounded-full flex items-center gap-1.5 border text-[10px] font-mono font-semibold ${
                modelsFailed
                  ? "border-[#2E3333] text-[#CBC8C1]"
                  : faceCount > 0
                  ? "border-[#B5E600] bg-[#C8FF00]/95 text-[#050606]"
                  : "border-[#2E3333] text-[#CBC8C1]"
              }`}
            >
              {modelsFailed ? (
                <span>Face detection unavailable</span>
              ) : !modelsReady ? (
                <span>Loading local detector...</span>
              ) : faceCount > 0 ? (
                <>
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Face in frame</span>
                </>
              ) : (
                <>
                  <UserX className="w-3.5 h-3.5" />
                  <span>Face out of frame</span>
                </>
              )}
            </div>
          )}
        </div>

        <div className="bg-[#050606]/85 backdrop-blur-md px-3 py-1 rounded-full flex items-center gap-1.5 border border-[#2E3333] text-[#F5F3EF] text-[10px] font-mono font-medium">
          <ShieldCheck className="w-3.5 h-3.5 text-[#C8FF00]" />
          <span>Video stays in browser</span>
        </div>
      </div>

      {/* Bottom HUD */}
      <div className="absolute bottom-3.5 left-3.5 right-3.5 flex items-center justify-between gap-2 z-10 pointer-events-none">
        <div className="flex items-center gap-2 pointer-events-auto">
          {analysisEnabled && showExpression && !modelsFailed && (
            <div className="bg-[#050606]/90 backdrop-blur-md px-3.5 py-1.5 rounded-xl flex items-center gap-2 border border-[#2E3333] text-[#F5F3EF]">
              <div
                className={`w-2 h-2 rounded-full ${
                  currentExpression ? "bg-[#C8FF00]" : "bg-[#9A9891]"
                }`}
              />
              <div>
                <div className="text-[9px] uppercase font-mono text-[#9A9891]">
                  Expression (optional, low-confidence)
                </div>
                <div className="text-xs font-semibold text-[#F5F3EF]">
                  {currentExpression || (modelsReady ? "—" : "Loading...")}
                </div>
              </div>
            </div>
          )}

          {analysisEnabled && !modelsFailed && (
            <button
              type="button"
              aria-label={showExpression ? "Hide expression estimate" : "Show expression estimate"}
              onClick={() => setShowExpression((prev) => !prev)}
              className="bg-[#050606]/85 backdrop-blur-md px-3 py-1.5 rounded-full border border-[#2E3333] text-[#F5F3EF] hover:bg-[#151818] text-[10px] font-mono font-medium flex items-center gap-1.5 cursor-pointer"
            >
              {showExpression ? (
                <EyeOff className="w-3.5 h-3.5 text-[#F5F3EF]" />
              ) : (
                <Eye className="w-3.5 h-3.5 text-[#F5F3EF]" />
              )}
              <span>{showExpression ? "Hide Estimate" : "Expression (est.)"}</span>
            </button>
          )}
        </div>

        {isListening ? (
          <div className="bg-[#C8FF00] backdrop-blur-md px-3.5 py-1.5 rounded-full flex items-center gap-2 border border-[#B5E600] text-[#050606]">
            <span className="w-2 h-2 rounded-full bg-[#050606] motion-safe:animate-ping" />
            <span className="text-[10px] font-mono uppercase font-semibold">MIC LIVE</span>
          </div>
        ) : (
          <div className="bg-[#050606]/85 backdrop-blur-md px-3.5 py-1.5 rounded-full flex items-center gap-1.5 border border-[#2E3333] text-[#CBC8C1] text-[10px] font-mono font-medium">
            <Radio className="w-3 h-3" />
            <span>MIC STANDBY</span>
          </div>
        )}
      </div>
    </div>
  );
}
