import { useEffect, useRef, useState } from "react";
import * as faceapi from "face-api.js";
import { CameraOff, Eye, EyeOff, Radio, ShieldCheck, Sparkles, UserCheck, UserX } from "lucide-react";

interface CameraPreviewProps {
  onEmotionDetect?: (emotion: string, score: number) => void;
  isListening?: boolean;
}

export default function CameraPreview({
  onEmotionDetect,
  isListening = true,
}: CameraPreviewProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isCameraReady, setIsCameraReady] = useState(false);
  const [modelsReady, setModelsReady] = useState(false);
  const [modelsFailed, setModelsFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentEmotion, setCurrentEmotion] = useState<string | null>(null);
  const [showExpression, setShowExpression] = useState(true);
  const [faceCount, setFaceCount] = useState<number>(0);

  useEffect(() => {
    let isMounted = true;
    let activeStream: MediaStream | null = null;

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
          setError("Camera access denied or unavailable. Please check device permissions.");
        }
      }
    };

    const loadModels = async () => {
      try {
        await Promise.all([
          faceapi.nets.tinyFaceDetector.loadFromUri("/models"),
          faceapi.nets.faceExpressionNet.loadFromUri("/models"),
        ]);
        if (isMounted) {
          setModelsReady(true);
        }
      } catch (err) {
        console.warn("Self-hosted face-api models unavailable:", err);
        if (isMounted) {
          setModelsFailed(true);
        }
      }
    };

    void startVideo();
    void loadModels();

    return () => {
      isMounted = false;
      if (activeStream) {
        activeStream.getTracks().forEach((track) => track.stop());
      }
      if (videoRef.current?.srcObject) {
        const stream = videoRef.current.srcObject as MediaStream;
        stream.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  // Local browser face and expression detection loop
  useEffect(() => {
    if (!modelsReady || modelsFailed || !videoRef.current) return;

    const interval = setInterval(async () => {
      if (videoRef.current && videoRef.current.readyState >= 2) {
        try {
          const detections = await faceapi
            .detectAllFaces(
              videoRef.current,
              new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.4 })
            )
            .withFaceExpressions();

          if (detections && detections.length > 0) {
            setFaceCount(detections.length);
            const expressions = detections[0].expressions;
            const sorted = Object.entries(expressions).sort((a, b) => b[1] - a[1]);
            const [emotion, score] = sorted[0];
            const capitalizedEmotion = emotion.charAt(0).toUpperCase() + emotion.slice(1);
            setCurrentEmotion(capitalizedEmotion);
            onEmotionDetect?.(capitalizedEmotion, score);
          } else {
            setFaceCount(0);
            setCurrentEmotion(null);
          }
        } catch {
          setFaceCount(0);
          setCurrentEmotion(null);
        }
      }
    }, 500);

    return () => clearInterval(interval);
  }, [modelsReady, modelsFailed, onEmotionDetect]);

  return (
    <div className="relative rounded-3xl overflow-hidden glass-panel border border-white/10 shadow-[0_20px_50px_rgba(0,0,0,0.6)] aspect-video bg-black/80">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className="w-full h-full object-cover transform scale-x-[-1] opacity-95"
      />
      <canvas ref={canvasRef} className="absolute inset-0 pointer-events-none" />

      {/* Frame Corner Guides */}
      <div className="absolute inset-0 pointer-events-none p-4 flex flex-col justify-between">
        <div className="flex justify-between items-start">
          <div className="w-8 h-8 border-t-2 border-l-2 border-emerald-400/80 rounded-tl-xl shadow-[0_0_10px_rgba(16,185,129,0.4)]" />
          <div className="w-8 h-8 border-t-2 border-r-2 border-emerald-400/80 rounded-tr-xl shadow-[0_0_10px_rgba(16,185,129,0.4)]" />
        </div>
        <div className="flex justify-between items-end">
          <div className="w-8 h-8 border-b-2 border-l-2 border-emerald-400/80 rounded-bl-xl shadow-[0_0_10px_rgba(16,185,129,0.4)]" />
          <div className="w-8 h-8 border-b-2 border-r-2 border-emerald-400/80 rounded-br-xl shadow-[0_0_10px_rgba(16,185,129,0.4)]" />
        </div>
      </div>

      {/* Loading Overlay */}
      {!isCameraReady && !error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/90 backdrop-blur-md text-white z-20 space-y-4">
          <div className="relative">
            <div className="w-14 h-14 rounded-full border-4 border-emerald-400/20 border-t-emerald-400 animate-spin" />
            <Sparkles className="w-6 h-6 text-emerald-400 absolute inset-0 m-auto animate-pulse" />
          </div>
          <div className="text-center">
            <p className="text-sm font-bold text-white tracking-wide">STARTING CAMERA PREVIEW</p>
            <p className="text-xs text-muted-foreground mt-1">
              Camera video stays in your browser; loading local face detection models
            </p>
          </div>
        </div>
      )}

      {/* Camera Denied / Error Overlay */}
      {error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/95 text-center p-6 space-y-4 z-20">
          <div className="w-16 h-16 rounded-3xl bg-destructive/15 border border-destructive/30 flex items-center justify-center text-destructive">
            <CameraOff className="w-8 h-8" />
          </div>
          <div className="space-y-1 max-w-sm">
            <p className="text-base font-bold text-white">{error}</p>
            <p className="text-xs text-muted-foreground">
              You can continue the interview using microphone speech capture or manual text entry.
            </p>
          </div>
        </div>
      )}

      {/* Top HUD Status Bar */}
      <div className="absolute top-4 left-4 right-4 flex flex-wrap items-center justify-between gap-2 pointer-events-none z-10">
        <div className="flex flex-wrap items-center gap-2">
          <div className="glass-panel px-3 py-1.5 rounded-full flex items-center gap-2 border border-white/10 text-white shadow-lg">
            <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
            <span className="text-[11px] font-black tracking-wider uppercase font-mono">
              CAMERA ON
            </span>
          </div>

          <div
            className={`glass-panel px-3 py-1.5 rounded-full flex items-center gap-2 border text-xs font-bold transition-all ${
              modelsFailed
                ? "border-amber-500/40 bg-amber-950/40 text-amber-300"
                : faceCount > 0
                ? "border-emerald-500/50 bg-emerald-950/40 text-emerald-400"
                : "border-white/10 text-slate-300"
            }`}
          >
            {modelsFailed ? (
              <span className="text-[11px] font-mono">Face detection unavailable</span>
            ) : !modelsReady ? (
              <span className="text-[11px] font-mono">Loading face detector...</span>
            ) : faceCount > 0 ? (
              <>
                <UserCheck className="w-3.5 h-3.5" />
                <span className="text-[11px] font-mono">Face detected</span>
              </>
            ) : (
              <>
                <UserX className="w-3.5 h-3.5" />
                <span className="text-[11px] font-mono">No face detected</span>
              </>
            )}
          </div>
        </div>

        <div className="glass-panel px-3 py-1.5 rounded-full flex items-center gap-1.5 border border-emerald-500/30 text-emerald-300 text-[11px] font-mono font-bold shadow-md">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
          <span>Video stays in browser</span>
        </div>
      </div>

      {/* Bottom HUD: Expression Estimate (with toggle) & Mic Status */}
      <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between gap-2 z-10 pointer-events-none">
        <div className="flex items-center gap-2 pointer-events-auto">
          {showExpression && !modelsFailed && (
            <div className="glass-panel px-4 py-2 rounded-2xl flex items-center gap-2.5 border border-white/10 text-white shadow-xl">
              <div
                className={`w-2 h-2 rounded-full ${
                  currentEmotion ? "bg-emerald-400" : "bg-slate-500"
                }`}
              />
              <div>
                <div className="text-[9px] uppercase font-mono text-muted-foreground tracking-wider">
                  Expression (estimate)
                </div>
                <div className="text-xs font-black text-white">
                  {currentEmotion || (modelsReady ? "—" : "Loading...")}
                </div>
              </div>
            </div>
          )}

          {!modelsFailed && (
            <button
              type="button"
              onClick={() => setShowExpression((prev) => !prev)}
              className="glass-panel px-2.5 py-2 rounded-xl border border-white/10 text-slate-300 hover:text-white hover:border-purple-400/40 text-[10px] font-mono font-bold flex items-center gap-1 transition-all"
              title={showExpression ? "Hide expression estimate" : "Show expression estimate"}
            >
              {showExpression ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showExpression ? "Hide" : "Expression"}</span>
            </button>
          )}
        </div>

        {isListening ? (
          <div className="glass-panel px-4 py-2 rounded-2xl flex items-center gap-1.5 border border-emerald-500/30 shadow-xl">
            <span className="text-[9px] font-mono uppercase text-emerald-400 font-bold mr-1">
              MIC
            </span>
            <div className="flex items-center gap-1 h-5">
              <span className="soundwave-bar" style={{ animationDelay: "0.1s" }} />
              <span className="soundwave-bar" style={{ animationDelay: "0.4s" }} />
              <span className="soundwave-bar" style={{ animationDelay: "0.2s" }} />
              <span className="soundwave-bar" style={{ animationDelay: "0.5s" }} />
              <span className="soundwave-bar" style={{ animationDelay: "0.3s" }} />
            </div>
          </div>
        ) : (
          <div className="glass-panel px-3 py-1.5 rounded-2xl flex items-center gap-1.5 border border-white/10 text-muted-foreground text-[10px] font-mono">
            <Radio className="w-3 h-3 text-muted-foreground/60" />
            MIC STANDBY
          </div>
        )}
      </div>
    </div>
  );
}
