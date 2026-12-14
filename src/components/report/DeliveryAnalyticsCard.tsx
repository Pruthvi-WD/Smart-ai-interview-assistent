import { Activity, Camera, Clock, Gauge, Mic, TrendingUp } from "lucide-react";
import type { CameraMetrics, DeliveryMetrics } from "@/shared/schemas";

export interface DeliveryTrendPoint {
  dateLabel: string;
  avgWpm: number;
  fillersPer100Words: number;
}

interface DeliveryAnalyticsCardProps {
  deliverySamples: DeliveryMetrics[];
  cameraSamples: CameraMetrics[];
  trendPoints: DeliveryTrendPoint[];
}

export default function DeliveryAnalyticsCard({
  deliverySamples,
  cameraSamples,
  trendPoints,
}: DeliveryAnalyticsCardProps) {
  if (deliverySamples.length === 0 && cameraSamples.length === 0) {
    return null;
  }

  const totalWords = deliverySamples.reduce((acc, d) => acc + d.wordCount, 0);
  const totalSpeakingSec = deliverySamples.reduce((acc, d) => acc + d.speakingTimeSec, 0);
  const totalFillers = deliverySamples.reduce((acc, d) => acc + d.fillerCount, 0);
  const longestPauseSec = deliverySamples.reduce((max, d) => Math.max(max, d.longestPauseSec), 0);

  const avgWpm =
    totalSpeakingSec > 0 && totalWords > 0
      ? Math.round((totalWords / totalSpeakingSec) * 60)
      : deliverySamples.length > 0
      ? Math.round(deliverySamples.reduce((acc, d) => acc + d.wpm, 0) / deliverySamples.length)
      : 0;

  const fillersPer100 =
    totalWords > 0 ? Math.round((totalFillers / totalWords) * 1000) / 10 : 0;

  const wpmStatus =
    avgWpm === 0
      ? {
          label: "Text / No audio pace",
          color: "text-[#CBC8C1] border-[#2E3333] bg-[#0E1010]",
        }
      : avgWpm < 120
      ? {
          label: "Below 120–160 WPM target",
          color: "text-[#F5F3EF] border-[#F5F3EF]/30 bg-[#F5F3EF]/10",
        }
      : avgWpm <= 160
      ? {
          label: "Within 120–160 WPM target",
          color: "text-[#C8FF00] border-[#C8FF00]/40 bg-[#C8FF00]/12 font-semibold",
        }
      : {
          label: "Above 120–160 WPM target",
          color: "text-[#F5F3EF] border-[#F5F3EF]/30 bg-[#F5F3EF]/10",
        };

  const totalCameraSamples = cameraSamples.reduce((acc, c) => acc + c.sampleCount, 0);
  const avgFaceInFramePct =
    cameraSamples.length > 0
      ? Math.round(
          cameraSamples.reduce((acc, c) => acc + c.faceInFramePct, 0) / cameraSamples.length
        )
      : null;
  const totalLeftFrameCount = cameraSamples.reduce((acc, c) => acc + c.leftFrameCount, 0);
  const avgEyeContactPct =
    cameraSamples.length > 0
      ? Math.round(
          cameraSamples.reduce((acc, c) => acc + c.estimatedEyeContactPct, 0) /
            cameraSamples.length
        )
      : null;

  return (
    <section className="p-8 sm:p-11 border-b border-[#1F2222] space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="index-label">N° 06 — SPEECH DELIVERY</div>
          <h3 className="text-2xl sm:text-3xl font-editorial text-[#F5F3EF]">
            Speech Delivery Analytics
          </h3>
          <p className="text-xs text-[#CBC8C1]">
            Computed locally in your browser from speaking timestamps and transcript filler checks.
          </p>
        </div>

        <span
          className={`px-3 py-1 rounded-full border text-[11px] font-mono font-medium ${wpmStatus.color}`}
        >
          {wpmStatus.label}
        </span>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 sm:p-6 rounded-2xl editorial-card space-y-2.5">
          <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#9A9891] flex items-center gap-1.5">
            <Gauge className="w-3.5 h-3.5 text-[#C8FF00]" />
            Speaking Pace
          </div>
          <div className="text-4xl display-numeral text-[#F5F3EF]">
            {avgWpm > 0 ? `${avgWpm} WPM` : "N/A"}
          </div>
          <div className="text-[11px] font-mono text-[#9A9891]">Target: 120–160 WPM</div>
        </div>

        <div className="p-5 sm:p-6 rounded-2xl editorial-card space-y-2.5">
          <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#9A9891] flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[#C8FF00]" />
            Speaking Time
          </div>
          <div className="text-4xl display-numeral text-[#F5F3EF]">
            {totalSpeakingSec > 0 ? `${totalSpeakingSec}s` : "N/A"}
          </div>
          <div className="text-[11px] font-mono text-[#9A9891]">{totalWords} words total</div>
        </div>

        <div className="p-5 sm:p-6 rounded-2xl editorial-card space-y-2.5">
          <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#9A9891] flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-[#C8FF00]" />
            Longest Pause
          </div>
          <div className="text-4xl display-numeral text-[#F5F3EF]">
            {longestPauseSec > 0 ? `${longestPauseSec}s` : "0s"}
          </div>
          <div className="text-[11px] font-mono text-[#9A9891]">Between speech bursts</div>
        </div>

        <div className="p-5 sm:p-6 rounded-2xl editorial-card space-y-2.5">
          <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#9A9891] flex items-center gap-1.5">
            <Mic className="w-3.5 h-3.5 text-[#C8FF00]" />
            Filler Rate
          </div>
          <div className="text-4xl display-numeral text-[#F5F3EF]">
            {fillersPer100}/100w
          </div>
          <div className="text-[11px] font-mono text-[#9A9891]">
            {totalFillers} filler words total
          </div>
        </div>
      </div>

      {avgFaceInFramePct !== null && (
        <div className="p-5 rounded-2xl bg-[#C8FF00]/10 border border-[#C8FF00]/40 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-2 text-[#C8FF00] font-semibold">
            <Camera className="w-4 h-4" />
            Optional Local Camera Summary ({totalCameraSamples} samples)
          </div>
          <div className="flex flex-wrap gap-4 font-mono text-[#CBC8C1] tabular-nums">
            <span>
              Face in frame: <strong className="text-[#F5F3EF]">{avgFaceInFramePct}%</strong>
            </span>
            <span>
              Left frame: <strong className="text-[#F5F3EF]">{totalLeftFrameCount}×</strong>
            </span>
            <span>
              Est. centered framing: <strong className="text-[#F5F3EF]">{avgEyeContactPct}%</strong>
            </span>
          </div>
        </div>
      )}

      {trendPoints.length > 1 && (
        <div className="space-y-3 pt-1">
          <div className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.1em] text-[#CBC8C1]">
            <TrendingUp className="w-3.5 h-3.5 text-[#C8FF00]" />
            Recent Sessions Delivery Trend (WPM &amp; Fillers/100w)
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {trendPoints.map((pt, idx) => (
              <div
                key={`${pt.dateLabel}-${idx}`}
                className="p-4 rounded-xl bg-[#0E1010] border border-[#1F2222] text-xs font-mono tabular-nums space-y-1"
              >
                <div className="text-[10px] text-[#9A9891]">{pt.dateLabel}</div>
                <div className="text-[#F5F3EF] font-semibold">
                  {pt.avgWpm > 0 ? `${pt.avgWpm} WPM` : "Text"}
                </div>
                <div className="text-[11px] text-[#CBC8C1]">
                  {pt.fillersPer100Words} fillers/100w
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
