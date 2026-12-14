import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Play,
  Code2,
  BrainCircuit,
  LineChart as LineChartIcon,
  Server,
  ShieldCheck,
  Coins,
  Users,
  Check,
  Volume2,
  Loader2,
  Upload,
  X,
  SlidersHorizontal,
  ArrowUpRight,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { collection, limit, onSnapshot, query, where } from "firebase/firestore";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
} from "recharts";
import { useAuth } from "@/context/AuthContext";
import { db, handleFirestoreError, OperationType, signInWithGoogle } from "@/lib/firebase";
import { parseResumeFile } from "@/lib/gemini";
import { useSpeechSynthesis } from "@/hooks/useSpeechSynthesis";
import {
  DEFAULT_QUESTION_COUNTS,
  DIFFICULTY_TIME_LIMITS,
  INTERVIEW_TRACKS as SHARED_TRACKS,
  SPEECH_LANGUAGES,
  type DifficultyLevel,
  type InterviewTrackDefinition,
  type SpeechLanguageCode,
} from "@/shared/tracks";
import type { InterviewRecord, ResumeSummary } from "@/shared/schemas";
import { toast } from "sonner";

export interface InterviewTrack extends InterviewTrackDefinition {
  icon: typeof Code2;
}

const TRACK_ICON_MAP: Record<string, typeof Code2> = {
  swe: Code2,
  ai_ml: BrainCircuit,
  pm: LineChartIcon,
  cloud_devops: Server,
  security: ShieldCheck,
  finance: Coins,
  leadership: Users,
};

export const INTERVIEW_TRACKS: InterviewTrack[] = SHARED_TRACKS.map((track) => ({
  ...track,
  icon: TRACK_ICON_MAP[track.id] || Code2,
}));

export type { DifficultyLevel };

type DashboardInterviewRow = InterviewRecord & { id: string };

const MAX_RESUME_BYTES = 2 * 1024 * 1024;
const WEEKDAY_LABELS = ["M", "T", "W", "T", "F", "S", "S"] as const;

function computePracticeStreak(interviews: DashboardInterviewRow[]): number {
  const uniqueDays = Array.from(
    new Set(
      interviews
        .map((item) => (item.createdAt ? new Date(item.createdAt).toISOString().slice(0, 10) : ""))
        .filter(Boolean)
    )
  ).sort((a, b) => (a < b ? 1 : -1));

  if (uniqueDays.length === 0) return 0;

  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  if (uniqueDays[0] !== today && uniqueDays[0] !== yesterday) return 0;

  let streak = 1;
  for (let i = 1; i < uniqueDays.length; i++) {
    const prevMs = new Date(`${uniqueDays[i - 1]}T00:00:00Z`).getTime();
    const curMs = new Date(`${uniqueDays[i]}T00:00:00Z`).getTime();
    if (prevMs - curMs === 86_400_000) {
      streak++;
    } else {
      break;
    }
  }
  return streak;
}

/** Build a 7-row (Mon-Sun) × 14-week dot matrix of real practice activity */
function buildPracticeMatrix(interviews: DashboardInterviewRow[]) {
  const countsByDay = new Map<string, number>();
  for (const row of interviews) {
    if (!row.createdAt) continue;
    const key = new Date(row.createdAt).toISOString().slice(0, 10);
    countsByDay.set(key, (countsByDay.get(key) || 0) + 1);
  }

  const weeks = 14;
  const totalDays = weeks * 7;
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  const flat: { key: string; count: number; dow: number }[] = [];
  for (let i = totalDays - 1; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 86_400_000);
    const key = d.toISOString().slice(0, 10);
    const jsDay = d.getUTCDay(); // 0=Sun..6=Sat
    const dow = jsDay === 0 ? 6 : jsDay - 1; // 0=Mon..6=Sun
    flat.push({ key, count: countsByDay.get(key) || 0, dow });
  }

  // Group into 7 rows (Mon..Sun), each row having 14 week dots
  const rows: { key: string; count: number }[][] = Array.from({ length: 7 }, () => []);
  for (const item of flat) {
    rows[item.dow].push({ key: item.key, count: item.count });
  }

  const maxCount = flat.reduce((max, c) => Math.max(max, c.count), 0);
  return { rows, maxCount };
}

export default function Dashboard() {
  const navigate = useNavigate();
  const { user, profile, loading: authLoading, updateProfilePreferences } = useAuth();

  const [selectedTrack, setSelectedTrack] = useState<InterviewTrack>(INTERVIEW_TRACKS[0]);
  const [useCustomTrack, setUseCustomTrack] = useState(false);
  const [customTrackName, setCustomTrackName] = useState("");
  const [difficulty, setDifficulty] = useState<DifficultyLevel>("medium");
  const [jobTitle, setJobTitle] = useState(INTERVIEW_TRACKS[0].defaultTitle);
  const [jobDescription, setJobDescription] = useState("");
  const [trendRange, setTrendRange] = useState<"5" | "10" | "all">("all");

  // Session flexibility controls
  const [questionCount, setQuestionCount] = useState<number>(DEFAULT_QUESTION_COUNTS.medium);
  const [timedMode, setTimedMode] = useState(true);
  const [followUpsEnabled, setFollowUpsEnabled] = useState(true);
  const [speechLang, setSpeechLang] = useState<SpeechLanguageCode>("en-US");

  // Resume upload & parsing
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [resumeSummary, setResumeSummary] = useState<ResumeSummary | null>(null);
  const [parsingResume, setParsingResume] = useState(false);
  const [saveResumeToProfile, setSaveResumeToProfile] = useState(false);

  // Goal score
  const [goalScoreInput, setGoalScoreInput] = useState<number>(80);

  const { speak, isSpeaking, stop, voices, selectedVoice, setSelectedVoice } =
    useSpeechSynthesis(speechLang);

  const [interviews, setInterviews] = useState<DashboardInterviewRow[]>([]);
  const [statsLoading, setStatsLoading] = useState(true);

  useEffect(() => {
    if (typeof profile?.goalScore === "number") {
      setGoalScoreInput(profile.goalScore);
    }
    if (profile?.savedResumeSummary && !resumeSummary) {
      setResumeSummary(profile.savedResumeSummary);
      setSaveResumeToProfile(true);
    }
  }, [profile?.goalScore, profile?.savedResumeSummary]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (authLoading) return;

    if (!user) {
      setInterviews([]);
      setStatsLoading(false);
      return;
    }

    setStatsLoading(true);
    const q = query(collection(db, "interviews"), where("userId", "==", user.uid), limit(100));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const rows: DashboardInterviewRow[] = snapshot.docs.map((docSnap) => ({
          ...(docSnap.data() as InterviewRecord),
          id: docSnap.id,
        }));
        setInterviews(rows);
        setStatsLoading(false);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, "interviews");
        } catch {
          // Already logged
        }
        setInterviews([]);
        setStatsLoading(false);
      }
    );

    return unsubscribe;
  }, [user, authLoading]);

  const stats = useMemo(() => {
    const total = interviews.length;
    const completedList = interviews
      .filter((item) => item.status === "completed")
      .sort(
        (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
      );
    const scoredCompleted = completedList.filter(
      (item): item is DashboardInterviewRow & { overallScore: number } =>
        typeof item.overallScore === "number" && Number.isFinite(item.overallScore)
    );

    const averageScore =
      scoredCompleted.length > 0
        ? Math.round(
            scoredCompleted.reduce((acc, cur) => acc + cur.overallScore, 0) /
              scoredCompleted.length
          )
        : null;

    const bestScore =
      scoredCompleted.length > 0
        ? Math.max(...scoredCompleted.map((item) => item.overallScore))
        : null;

    const trendData = scoredCompleted.map((item, idx) => ({
      label: item.createdAt
        ? new Date(item.createdAt).toLocaleDateString(undefined, {
            month: "short",
            day: "numeric",
          })
        : `#${idx + 1}`,
      score: item.overallScore,
      role: item.jobTitle || "Interview",
    }));

    const latestScore =
      scoredCompleted.length > 0 ? scoredCompleted[scoredCompleted.length - 1].overallScore : null;
    const previousScore =
      scoredCompleted.length > 1 ? scoredCompleted[scoredCompleted.length - 2].overallScore : null;
    const delta =
      latestScore !== null && previousScore !== null ? latestScore - previousScore : null;

    const trackBuckets = new Map<string, number[]>();
    for (const row of scoredCompleted) {
      const key = row.subject || "General";
      const list = trackBuckets.get(key) || [];
      list.push(row.overallScore);
      trackBuckets.set(key, list);
    }
    const perTrackAverages = Array.from(trackBuckets.entries())
      .map(([track, scores]) => ({
        track,
        average: Math.round(scores.reduce((a, b) => a + b, 0) / scores.length),
        sessions: scores.length,
      }))
      .sort((a, b) => b.average - a.average);

    const typeScores = new Map<string, number[]>();
    const skillScores = new Map<string, number[]>();
    for (const row of completedList) {
      const qs = Array.isArray(row.questions) ? row.questions : [];
      for (const q of qs) {
        const s = q.evaluation?.score;
        if (typeof s !== "number" || !Number.isFinite(s)) continue;
        const typeKey = q.type || "Technical";
        typeScores.set(typeKey, [...(typeScores.get(typeKey) || []), s]);
        if (q.skill) {
          skillScores.set(q.skill, [...(skillScores.get(q.skill) || []), s]);
        }
      }
    }

    const weakestType =
      Array.from(typeScores.entries())
        .map(([type, list]) => ({
          type,
          average: Math.round(list.reduce((a, b) => a + b, 0) / list.length),
        }))
        .sort((a, b) => a.average - b.average)[0] || null;

    const weakestSkills = Array.from(skillScores.entries())
      .map(([skill, list]) => ({
        skill,
        average: Math.round(list.reduce((a, b) => a + b, 0) / list.length),
      }))
      .sort((a, b) => a.average - b.average)
      .slice(0, 3);

    const streak = computePracticeStreak(interviews);
    const pulse = buildPracticeMatrix(interviews);

    return {
      total,
      completed: completedList.length,
      inProgress: total - completedList.length,
      averageScore,
      bestScore,
      latestScore,
      delta,
      scoredCount: scoredCompleted.length,
      trendData,
      perTrackAverages,
      weakestType,
      weakestSkills,
      streak,
      pulse,
    };
  }, [interviews]);

  const visibleTrendData = useMemo(() => {
    if (trendRange === "5") return stats.trendData.slice(-5);
    if (trendRange === "10") return stats.trendData.slice(-10);
    return stats.trendData;
  }, [stats.trendData, trendRange]);

  const handleTrackSelect = (track: InterviewTrack) => {
    setUseCustomTrack(false);
    setSelectedTrack(track);
    setJobTitle(track.defaultTitle);
  };

  const handleDifficultyChange = (next: DifficultyLevel) => {
    setDifficulty(next);
    setQuestionCount(DEFAULT_QUESTION_COUNTS[next]);
  };

  const testVoiceSynthesis = () => {
    if (isSpeaking) {
      stop();
    } else {
      speak(
        "Welcome to the AI Smart Interview Assistant. Your browser speech synthesis is ready.",
        () => {
          toast.success("Voice test complete.");
        }
      );
    }
  };

  const handleResumeUpload = async (file: File | undefined) => {
    if (!file) return;
    if (!user) {
      toast.info("Please sign in before uploading a resume.");
      return;
    }
    if (file.size > MAX_RESUME_BYTES) {
      toast.error("Resume must be 2 MB or smaller.");
      return;
    }

    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    const isText =
      file.type === "text/plain" ||
      file.type === "text/markdown" ||
      file.name.toLowerCase().endsWith(".txt") ||
      file.name.toLowerCase().endsWith(".md");

    if (!isPdf && !isText) {
      toast.error("Upload a PDF (.pdf) or plain text (.txt / .md) resume.");
      return;
    }

    setParsingResume(true);
    try {
      let summary: ResumeSummary;
      if (isPdf) {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        let binary = "";
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        const contentBase64 = btoa(binary);
        summary = await parseResumeFile({
          fileName: file.name,
          mimeType: "application/pdf",
          contentBase64,
        });
      } else {
        const textContent = await file.text();
        summary = await parseResumeFile({
          fileName: file.name,
          mimeType: file.name.toLowerCase().endsWith(".md") ? "text/markdown" : "text/plain",
          textContent,
        });
      }

      setResumeSummary(summary);
      toast.success("Resume parsed! Questions will probe your projects and role gaps.");
      if (saveResumeToProfile) {
        await updateProfilePreferences({ savedResumeSummary: summary });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not parse resume.");
    } finally {
      setParsingResume(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleToggleSaveResume = async (checked: boolean) => {
    setSaveResumeToProfile(checked);
    if (!user) return;
    try {
      await updateProfilePreferences({
        savedResumeSummary: checked ? resumeSummary : null,
      });
      toast.success(
        checked ? "Resume summary saved to your profile." : "Resume summary removed from profile."
      );
    } catch {
      toast.error("Could not update profile preference.");
    }
  };

  const handleGoalScoreBlur = async () => {
    const clamped = Math.max(50, Math.min(100, Math.round(goalScoreInput || 80)));
    setGoalScoreInput(clamped);
    if (!user) return;
    try {
      await updateProfilePreferences({ goalScore: clamped });
    } catch {
      // Non-fatal
    }
  };

  const navigateToNewInterview = () => {
    const trimmedTitle = jobTitle.trim();
    if (!trimmedTitle) {
      toast.error("Please enter a target role title.");
      return;
    }

    const effectiveSubject = useCustomTrack ? customTrackName.trim() : selectedTrack.name;
    if (useCustomTrack && effectiveSubject.length < 2) {
      toast.error("Please enter a custom track or domain (at least 2 characters).");
      return;
    }

    const interviewId = crypto.randomUUID();
    const params = new URLSearchParams({
      title: trimmedTitle.slice(0, 100),
      desc: jobDescription.slice(0, 3000),
      subject: effectiveSubject.slice(0, 100),
      difficulty,
      count: String(questionCount),
      timed: timedMode ? "1" : "0",
      followups: followUpsEnabled ? "1" : "0",
      lang: speechLang,
      ...(useCustomTrack ? { customTrack: "1" } : {}),
    });

    navigate(`/interview/${interviewId}?${params.toString()}`, {
      state: resumeSummary ? { resumeSummary } : undefined,
    });
  };

  const startInterview = async () => {
    if (!user) {
      toast.info("Please sign in to start");
      try {
        const signedInUser = await signInWithGoogle();
        if (signedInUser) {
          navigateToNewInterview();
        }
      } catch {
        toast.error("Sign-in is required to start an interview session.");
      }
      return;
    }

    navigateToNewInterview();
  };

  const activeTrackLabel = useCustomTrack
    ? customTrackName.trim() || "Custom Track"
    : selectedTrack.name;

  const goalProgressPct =
    stats.averageScore !== null
      ? Math.max(
          8,
          Math.min(100, Math.round((stats.averageScore / Math.max(1, goalScoreInput)) * 100))
        )
      : 0;

  return (
    <div className="bg-[#050606] text-[#F5F3EF]">
      <h1 className="sr-only">Interview Studio Cockpit</h1>

      {/* ROW 1 — 3-Column Editorial Telemetry Band (N° 01, N° 02, N° 03) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 border-b border-[#1F2222]">
        {/* N° 01 — READINESS */}
        <div className="lg:col-span-4 p-8 sm:p-10 lg:border-r border-b lg:border-b-0 border-[#1F2222] flex flex-col justify-between gap-8">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="index-label">N° 01 — READINESS</span>
              <button
                type="button"
                onClick={testVoiceSynthesis}
                className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#CBC8C1] hover:text-[#C8FF00] inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <Volume2 className="w-3 h-3" />
                {isSpeaking ? "Stop" : "Test Voice"}
              </button>
            </div>

            <div className="space-y-2.5">
              <div className="font-editorial italic text-[28px] sm:text-[32px] text-[#F5F3EF] leading-tight">
                {activeTrackLabel}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-[0.08em] text-[#CBC8C1]">
                <span className="px-2.5 py-0.5 rounded-full border border-[#2E3333] bg-[#0E1010]">
                  {difficulty}
                </span>
                <span className="px-2.5 py-0.5 rounded-full border border-[#2E3333] bg-[#0E1010]">
                  {questionCount} QUESTIONS
                </span>
                <span className="px-2.5 py-0.5 rounded-full border border-[#B5E600] bg-[#C8FF00] text-[#050606] font-semibold">
                  {timedMode ? `${DIFFICULTY_TIME_LIMITS[difficulty]}S` : "UNTIMED"}
                </span>
              </div>
            </div>

            <div className="pt-2">
              <div className="display-numeral text-7xl sm:text-[78px] text-[#F5F3EF]">
                {statsLoading
                  ? "…"
                  : stats.averageScore !== null
                  ? `${stats.averageScore}%`
                  : "—"}
              </div>
              <div className="mt-3 text-[11px] font-mono tabular-nums flex items-center gap-2">
                {stats.delta !== null ? (
                  <span
                    className={
                      stats.delta >= 0
                        ? "text-[#C8FF00] font-semibold"
                        : "text-[#FF7B72] font-semibold"
                    }
                  >
                    {stats.delta >= 0 ? "▲" : "▼"} {Math.abs(stats.delta)} pts vs previous · live
                  </span>
                ) : stats.averageScore !== null ? (
                  <span className="text-[#C8FF00] font-semibold">
                    {stats.averageScore >= goalScoreInput
                      ? `Meeting goal (${goalScoreInput}%)`
                      : `${goalScoreInput - stats.averageScore} pts to goal`}
                  </span>
                ) : (
                  <span className="text-[#9A9891]">
                    {user ? "complete a session to compute average" : "sign in to track scores"}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4 pt-6 border-t border-[#1F2222]">
            <div>
              <div className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#9A9891]">
                SESSIONS
              </div>
              <div className="display-numeral text-2xl sm:text-[28px] text-[#F5F3EF] mt-1">
                {statsLoading ? "…" : stats.total}
              </div>
              <div className="font-mono text-[10px] text-[#CBC8C1] mt-0.5">
                {stats.inProgress > 0 ? `${stats.inProgress} open` : "recorded"}
              </div>
            </div>

            <div>
              <div className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#9A9891]">
                COMPLETED
              </div>
              <div className="display-numeral text-2xl sm:text-[28px] text-[#F5F3EF] mt-1">
                {statsLoading ? "…" : stats.completed}
              </div>
              <div className="font-mono text-[10px] text-[#CBC8C1] mt-0.5">since start</div>
            </div>

            <div>
              <div className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#9A9891]">
                STREAK
              </div>
              <div className="display-numeral text-2xl sm:text-[28px] text-[#C8FF00] mt-1">
                {stats.streak}d
              </div>
              <div className="font-mono text-[10px] text-[#CBC8C1] mt-0.5">active days</div>
            </div>
          </div>
        </div>

        {/* N° 02 — SKILL ORBIT (matching reference Holder Orbit diagram) */}
        <div className="lg:col-span-4 p-8 sm:p-10 lg:border-r border-b lg:border-b-0 border-[#1F2222] flex flex-col justify-between items-center">
          <div className="w-full flex items-center justify-between">
            <span className="index-label">N° 02 — SKILL ORBIT</span>
            <span className="font-mono text-[10px] uppercase tracking-[0.1em] px-2 py-0.5 rounded-full bg-[#C8FF00] text-[#050606] font-semibold">
              {stats.perTrackAverages.length > 0
                ? `${stats.perTrackAverages.length} ACTIVE`
                : "7 TRACKS"}
            </span>
          </div>

          <div className="my-4 flex items-center justify-center">
            <svg
              viewBox="0 0 264 264"
              className="w-60 h-60 sm:w-64 sm:h-64 overflow-visible"
              aria-hidden="true"
            >
              <defs>
                <radialGradient id="dashOrbitCenter" cx="34%" cy="30%" r="70%">
                  <stop offset="0%" stopColor="#C8FF00" />
                  <stop offset="56%" stopColor="#DEFE68" />
                  <stop offset="100%" stopColor="#F5F3EF" />
                </radialGradient>
              </defs>

              <circle
                cx="132"
                cy="132"
                r="110"
                fill="none"
                stroke="#3A3D3B"
                strokeWidth="1"
                strokeDasharray="2 4"
              />
              <circle cx="132" cy="132" r="80" fill="none" stroke="#4D504D" strokeWidth="1" />
              <circle cx="132" cy="132" r="52" fill="none" stroke="#666965" strokeWidth="1" />

              {/* Center Iridescent Orb */}
              <circle cx="132" cy="132" r="35" fill="url(#dashOrbitCenter)" />
              <circle
                cx="132"
                cy="132"
                r="35"
                fill="none"
                stroke="#F5F3EF"
                strokeOpacity="0.35"
                strokeWidth="1.4"
              />
              <text
                x="132"
                y="138"
                textAnchor="middle"
                fill="#050606"
                fontFamily="Cormorant Garamond, Georgia, serif"
                fontStyle="italic"
                fontWeight="600"
                fontSize="19"
              >
                {stats.averageScore !== null ? `${stats.averageScore}%` : "AVG"}
              </text>

              {[8, 56, 108, 158, 206, 258, 312].map((deg, idx) => {
                const rad = (deg * Math.PI) / 180;
                return (
                  <circle
                    key={`o-${idx}`}
                    cx={132 + 110 * Math.cos(rad)}
                    cy={132 + 110 * Math.sin(rad)}
                    r={2.1}
                    fill="#666965"
                  />
                );
              })}

              {[28, 122, 214, 308].map((deg, idx) => {
                const rad = (deg * Math.PI) / 180;
                const active = idx < Math.max(1, stats.perTrackAverages.length);
                return (
                  <circle
                    key={`m-${idx}`}
                    cx={132 + 80 * Math.cos(rad)}
                    cy={132 + 80 * Math.sin(rad)}
                    r={active ? 3.8 : 2.6}
                    fill={active ? "#F5F3EF" : "#4D504D"}
                  />
                );
              })}

              {[16, 108, 198, 288].map((deg, idx) => {
                const rad = (deg * Math.PI) / 180;
                return (
                  <circle
                    key={`i-${idx}`}
                    cx={132 + 52 * Math.cos(rad)}
                    cy={132 + 52 * Math.sin(rad)}
                    r={4.6}
                    fill="#C8FF00"
                    stroke="#050606"
                    strokeWidth="1.2"
                  />
                );
              })}

              <text
                x="214"
                y="62"
                fill="#9A9891"
                fontFamily="JetBrains Mono, monospace"
                fontSize="8"
                letterSpacing="0.08em"
              >
                TRACKS
              </text>
              <text
                x="196"
                y="88"
                fill="#F5F3EF"
                fontFamily="JetBrains Mono, monospace"
                fontSize="8"
                letterSpacing="0.08em"
              >
                RUBRIC
              </text>
              <text
                x="180"
                y="112"
                fill="#C8FF00"
                fontFamily="JetBrains Mono, monospace"
                fontSize="8"
                fontWeight="600"
                letterSpacing="0.08em"
              >
                CORE
              </text>
            </svg>
          </div>

          <div className="text-center font-mono text-[10.5px] text-[#9A9891]">
            {stats.perTrackAverages[0]
              ? `Top track: ${stats.perTrackAverages[0].track} (${stats.perTrackAverages[0].average}%)`
              : "dot tier = track performance · populates after first session"}
          </div>
        </div>

        {/* N° 03 — PERFORMANCE LEDGER */}
        <div className="lg:col-span-4 p-8 sm:p-10 flex flex-col justify-between gap-6">
          <div className="space-y-2">
            <div className="index-label">N° 03 — PERFORMANCE LEDGER</div>
            <div className="text-xs text-[#CBC8C1]">Personal highest composite score</div>
            <div className="display-numeral text-6xl sm:text-[62px] text-[#F5F3EF] pt-1">
              {statsLoading ? "…" : stats.bestScore !== null ? `${stats.bestScore}%` : "—"}
            </div>
            <div className="font-mono text-[10px] text-[#9A9891] pt-1">
              server-verified · 5-dimension weighted rubric
            </div>
          </div>

          <div className="divide-y divide-[#1F2222] border-t border-[#1F2222] text-xs">
            <div className="py-3.5 flex items-center justify-between gap-3">
              <label htmlFor="goal-score-input" className="text-[#CBC8C1]">
                Target Goal Score
              </label>
              <div className="flex items-center gap-1">
                <input
                  id="goal-score-input"
                  type="number"
                  min={50}
                  max={100}
                  value={goalScoreInput}
                  onChange={(e) => setGoalScoreInput(Number(e.target.value))}
                  onBlur={() => void handleGoalScoreBlur()}
                  className="w-14 bg-[#0E1010] border border-[#2E3333] rounded-lg px-2 py-0.5 text-xs font-mono font-semibold text-[#F5F3EF] text-right tabular-nums"
                />
                <span className="font-mono text-xs text-[#CBC8C1]">%</span>
              </div>
            </div>

            <div className="py-3.5 flex items-center justify-between gap-3">
              <span className="text-[#CBC8C1]">Focus Question Type</span>
              <span className="font-mono font-medium text-[#F5F3EF] tabular-nums">
                {stats.weakestType
                  ? `${stats.weakestType.type} (${stats.weakestType.average}%)`
                  : "—"}
              </span>
            </div>

            <div className="py-3.5 flex items-center justify-between gap-3">
              <span className="text-[#CBC8C1]">Top Track Average</span>
              <span className="font-mono font-medium text-[#F5F3EF] tabular-nums truncate max-w-[180px]">
                {stats.perTrackAverages[0]
                  ? `${stats.perTrackAverages[0].average}% · ${stats.perTrackAverages[0].track}`
                  : "—"}
              </span>
            </div>

            <div className="py-3.5 flex items-center justify-between gap-3">
              <span className="text-[#CBC8C1]">Session Archive</span>
              <button
                type="button"
                onClick={() => navigate("/history")}
                className="font-editorial text-lg font-semibold text-[#C8FF00] hover:text-[#F5F3EF] transition-colors inline-flex items-center gap-1 cursor-pointer"
              >
                <span>records</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ROW 2 — FULL-WIDTH SCORE TRAJECTORY (N° 04) */}
      <section className="p-8 sm:p-10 border-b border-[#1F2222] space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="index-label">
            N° 04 — SCORE TRAJECTORY
            {stats.scoredCount > 0 ? `, ${stats.scoredCount} SESSIONS` : ""}
          </div>

          <div className="flex items-center gap-4 font-mono text-[10.5px] uppercase tracking-[0.1em]">
            {(
              [
                { id: "5" as const, label: "5S" },
                { id: "10" as const, label: "10S" },
                { id: "all" as const, label: "ALL" },
              ]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTrendRange(opt.id)}
                className={`pb-0.5 transition-colors cursor-pointer ${
                  trendRange === opt.id
                    ? "text-[#F5F3EF] font-semibold border-b-2 border-[#C8FF00]"
                    : "text-[#9A9891] hover:text-[#F5F3EF]"
                }`}
              >
                {opt.label}
              </button>
            ))}

            {stats.latestScore !== null && (
              <span className="ml-2 px-3 py-1 rounded-full bg-[#C8FF00] text-[#050606] font-semibold tabular-nums">
                {stats.latestScore}%
              </span>
            )}
          </div>
        </div>

        <div className="h-56 w-full">
          {statsLoading ? (
            <div className="h-full flex items-center justify-center text-[#9A9891] gap-2 text-xs font-mono">
              <Loader2 className="w-4 h-4 animate-spin text-[#C8FF00]" />
              Loading interview history...
            </div>
          ) : visibleTrendData.length < 2 ? (
            <div className="h-full flex flex-col items-center justify-center text-center rounded-2xl border border-dashed border-[#2E3333] bg-[#0A0B0B] px-6">
              <p className="font-editorial italic text-2xl text-[#F5F3EF]">
                Complete 2 interviews to plot your score trajectory
              </p>
              <p className="text-xs text-[#CBC8C1] mt-1.5 max-w-md">
                {stats.scoredCount === 1
                  ? "You have 1 scored interview so far. Complete 1 more session to visualize your progression."
                  : "Your verified composite scores will appear along this curve once you complete sessions."}
              </p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={visibleTrendData}
                margin={{ top: 12, right: 8, left: 8, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="editorialTrajectoryFill" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#C8FF00" stopOpacity={0.42} />
                    <stop offset="60%" stopColor="#C8FF00" stopOpacity={0.14} />
                    <stop offset="100%" stopColor="#F5F3EF" stopOpacity={0.03} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1F2222" vertical={false} />
                <XAxis
                  dataKey="label"
                  stroke="#9A9891"
                  tickLine={false}
                  axisLine={{ stroke: "#2E3333" }}
                  tick={{ fontSize: 10, fontFamily: "JetBrains Mono, monospace" }}
                />
                <YAxis
                  orientation="right"
                  domain={[0, 100]}
                  stroke="#9A9891"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 10, fontFamily: "JetBrains Mono, monospace" }}
                />
                <ReferenceLine
                  y={goalScoreInput}
                  stroke="#F5F3EF"
                  strokeDasharray="4 4"
                  label={{
                    value: `GOAL ${goalScoreInput}%`,
                    fill: "#F5F3EF",
                    fontSize: 9.5,
                    fontFamily: "JetBrains Mono, monospace",
                    position: "insideTopLeft",
                  }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0E1010",
                    borderColor: "#2E3333",
                    borderRadius: "0.75rem",
                    fontSize: "12px",
                    color: "#F5F3EF",
                    boxShadow: "0 12px 32px -12px rgba(0,0,0,0.8)",
                  }}
                  formatter={(value: unknown) => [`${value}%`, "Overall Score"]}
                />
                <Area
                  type="monotone"
                  dataKey="score"
                  stroke="#C8FF00"
                  strokeWidth={2}
                  fill="url(#editorialTrajectoryFill)"
                  dot={{ r: 4, fill: "#C8FF00", stroke: "#050606", strokeWidth: 1.6 }}
                  activeDot={{ r: 5.5, fill: "#F5F3EF", stroke: "#C8FF00", strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

      {/* ROW 3 — 3-Column Bottom Telemetry Band (N° 05, N° 06, N° 07) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 border-b border-[#1F2222]">
        {/* N° 05 — GOAL PROGRESS */}
        <div className="lg:col-span-4 p-8 sm:p-10 lg:border-r border-b lg:border-b-0 border-[#1F2222] flex flex-col justify-between gap-6">
          <div className="space-y-2.5">
            <div className="index-label">N° 05 — GOAL PROGRESS</div>
            <div className="flex items-baseline gap-2.5">
              <span className="display-numeral text-5xl text-[#F5F3EF]">
                {stats.averageScore !== null ? `${stats.averageScore}%` : "0%"}
              </span>
              <span className="font-mono text-[11px] text-[#CBC8C1]">
                target {goalScoreInput}%
              </span>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="h-10 w-full rounded-full border border-[#2E3333] bg-[#0E1010] p-1 flex items-center">
              <div
                className="h-full rounded-full iridescent-bar transition-all duration-500"
                style={{ width: `${goalProgressPct}%` }}
              />
            </div>
            <div className="flex justify-between font-mono text-[10px] text-[#9A9891] tabular-nums">
              <span>0%</span>
              <span>MAX {goalScoreInput}%</span>
            </div>
          </div>

          <p className="text-xs text-[#CBC8C1] leading-relaxed">
            {stats.weakestSkills.length > 0
              ? `Focus areas: ${stats.weakestSkills
                  .map((s) => `${s.skill} (${s.average}%)`)
                  .join(" · ")}`
              : "Per-skill focus recommendations appear once you finish a session."}
          </p>
        </div>

        {/* N° 06 — PRACTICE PULSE (weekday-labeled 7×14 real dot matrix matching reference) */}
        <div className="lg:col-span-4 p-8 sm:p-10 lg:border-r border-b lg:border-b-0 border-[#1F2222] flex flex-col justify-between gap-5">
          <div className="flex items-center justify-between">
            <span className="index-label">N° 06 — PRACTICE PULSE</span>
            <span className="font-mono text-[10px] text-[#CBC8C1] inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#C8FF00] border border-[#050606] inline-block" />
              peak day
            </span>
          </div>

          <div className="space-y-1.5" aria-label="14-week practice activity matrix">
            {stats.pulse.rows.map((row, rowIdx) => (
              <div key={rowIdx} className="flex items-center gap-2.5">
                <span className="w-3 font-mono text-[9px] text-[#9A9891]">
                  {WEEKDAY_LABELS[rowIdx]}
                </span>
                <div className="grid grid-cols-14 gap-1.5 flex-1">
                  {row.map((cell) => {
                    const isPeak =
                      cell.count > 0 && cell.count === stats.pulse.maxCount && cell.count >= 2;
                    const isActive = cell.count > 0;
                    return (
                      <div
                        key={cell.key}
                        title={`${cell.key}: ${cell.count} session(s)`}
                        className={`w-2 h-2 rounded-full mx-auto transition-colors ${
                          isPeak
                            ? "bg-[#C8FF00] ring-1 ring-[#C8FF00]/50"
                            : isActive
                            ? "bg-[#F5F3EF]"
                            : "bg-[#1F2222]"
                        }`}
                      />
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-baseline justify-between pt-2 border-t border-[#1F2222]">
            <div className="flex items-baseline gap-2">
              <span className="display-numeral text-3xl text-[#F5F3EF]">{stats.total}</span>
              <span className="font-mono text-[10.5px] text-[#CBC8C1]">sessions since start</span>
            </div>
            <span className="font-mono text-[9.5px] text-[#9A9891]">14 WEEKS</span>
          </div>
        </div>

        {/* N° 07 — RUBRIC CERTIFICATE */}
        <div className="lg:col-span-4 p-8 sm:p-10 flex items-center">
          <div className="certificate-surface border border-[#2E3333] rounded-2xl p-6 w-full space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="index-label">N° 07 — SCORING CERTIFICATE</div>
                <div className="font-editorial italic text-2xl sm:text-[26px] text-[#F5F3EF] leading-tight">
                  Rubric v2 verified
                </div>
                <div className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#C8FF00] font-semibold">
                  EXACT MATCH · HMAC-SIGNED
                </div>
              </div>

              <div className="w-13 h-13 rounded-full border border-dashed border-[#F5F3EF]/35 p-1.5 shrink-0 flex items-center justify-center bg-[#050606]">
                <div className="w-full h-full rounded-full iridescent-orb flex items-center justify-center">
                  <Check className="w-4 h-4 text-[#050606]" strokeWidth={2.4} />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 pt-3 border-t border-[#1F2222] text-xs">
              <div>
                <div className="font-mono text-[9px] uppercase tracking-[0.12em] text-[#9A9891]">
                  TRACK
                </div>
                <div className="font-mono text-[11px] text-[#F5F3EF] font-medium truncate mt-0.5">
                  {activeTrackLabel}
                </div>
              </div>
              <div>
                <div className="font-mono text-[9px] uppercase tracking-[0.12em] text-[#9A9891]">
                  DELIVERY
                </div>
                <div className="font-mono text-[11px] text-[#F5F3EF] font-medium mt-0.5">
                  WPM · Fillers · STAR
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-[#1F2222] flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.1em]">
              <span className="text-[#9A9891]">5-DIMENSION RUBRIC</span>
              <button
                type="button"
                onClick={() => navigate("/history")}
                className="text-[#C8FF00] font-semibold hover:text-[#F5F3EF] transition-colors cursor-pointer"
              >
                VIEW REPORTS
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ROW 4 — SPACIOUS SESSION CONFIGURATOR: DOMAIN TRACKS (N° 08) */}
      <section className="p-8 sm:p-11 border-b border-[#1F2222] space-y-7">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1.5">
            <div className="index-label">N° 08 — DOMAIN TRACK</div>
            <h2 className="font-editorial text-3xl sm:text-4xl text-[#F5F3EF]">
              Select Interview <span className="italic">Discipline</span>
            </h2>
            <p className="text-xs text-[#CBC8C1]">
              Choose one of 7 preset role tracks or enable a custom domain.
            </p>
          </div>

          <label className="inline-flex items-center gap-2.5 text-xs font-medium text-[#F5F3EF] cursor-pointer px-4 py-2 rounded-full border border-[#2E3333] bg-[#0E1010] hover:border-[#C8FF00] transition-colors">
            <input
              type="checkbox"
              checked={useCustomTrack}
              onChange={(e) => setUseCustomTrack(e.target.checked)}
              className="accent-[#C8FF00]"
            />
            <span>Custom Track</span>
          </label>
        </div>

        {useCustomTrack ? (
          <div className="space-y-2 max-w-xl pt-2">
            <Label
              htmlFor="custom-track-input"
              className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#CBC8C1]"
            >
              Custom Role Domain / Track
            </Label>
            <Input
              id="custom-track-input"
              value={customTrackName}
              maxLength={100}
              onChange={(e) => setCustomTrackName(e.target.value)}
              placeholder="e.g. Embedded Firmware Engineering, Healthcare Data Analytics, Legal Ops..."
              className="bg-[#0E1010] border-[#2E3333] h-12 text-sm rounded-xl text-[#F5F3EF] font-medium placeholder:text-[#6E6D68]"
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {INTERVIEW_TRACKS.map((track) => {
              const Icon = track.icon;
              const isSelected = selectedTrack.id === track.id;
              return (
                <button
                  type="button"
                  key={track.id}
                  onClick={() => handleTrackSelect(track)}
                  className={`text-left p-6 rounded-2xl border transition-all cursor-pointer space-y-4 ${
                    isSelected
                      ? "bg-[#C8FF00]/10 border-[#C8FF00] ring-1 ring-[#C8FF00]/60"
                      : "bg-[#0E1010] border-[#232727] hover:bg-[#151818] hover:border-[#C8FF00]/60"
                  }`}
                >
                  <div className="flex items-start justify-between">
                    <div
                      className={`w-10 h-10 rounded-full flex items-center justify-center border ${
                        isSelected
                          ? "bg-[#C8FF00] text-[#050606] border-[#B5E600]"
                          : "bg-[#050606] text-[#F5F3EF] border-[#2E3333]"
                      }`}
                    >
                      <Icon className="w-4 h-4" strokeWidth={1.65} />
                    </div>
                    {isSelected && (
                      <span className="inline-flex items-center gap-1 font-mono text-[9.5px] uppercase tracking-[0.1em] px-2.5 py-0.5 rounded-full bg-[#C8FF00] text-[#050606] font-semibold">
                        <Check className="w-3 h-3" /> Selected
                      </span>
                    )}
                  </div>

                  <div>
                    <h3 className="font-editorial text-2xl text-[#F5F3EF] leading-snug">
                      {track.name}
                    </h3>
                    <p className="text-xs text-[#CBC8C1] mt-1.5 line-clamp-2 leading-relaxed">
                      {track.description}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {track.skills.slice(0, 3).map((skill, idx) => (
                      <span
                        key={idx}
                        className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-[#050606] border border-[#232727] text-[#CBC8C1]"
                      >
                        {skill}
                      </span>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* ROW 5 — DIFFICULTY, SETTINGS & LAUNCH (N° 09 & N° 10) */}
      <section className="grid grid-cols-1 lg:grid-cols-12">
        {/* Left: Difficulty & Session Calibration */}
        <div className="lg:col-span-5 p-8 sm:p-11 lg:border-r border-b lg:border-b-0 border-[#1F2222] space-y-6">
          <div className="space-y-1">
            <div className="index-label">N° 09 — CALIBRATION</div>
            <h2 className="font-editorial text-3xl text-[#F5F3EF]">
              Difficulty &amp; <span className="italic">Pacing</span>
            </h2>
          </div>

          <div className="space-y-3">
            {(
              [
                {
                  id: "easy" as const,
                  name: "Easy / Entry",
                  time: `${DIFFICULTY_TIME_LIMITS.easy}s limit`,
                  desc: "Core foundational concepts & basic workflows",
                },
                {
                  id: "medium" as const,
                  name: "Medium / Pro",
                  time: `${DIFFICULTY_TIME_LIMITS.medium}s limit`,
                  desc: "Scenario-based trade-offs & STAR behavioral depth",
                },
                {
                  id: "hard" as const,
                  name: "Hard / Senior",
                  time: `${DIFFICULTY_TIME_LIMITS.hard}s limit`,
                  desc: "Deep-dive architecture, scaling & edge cases",
                },
              ]
            ).map((mode) => {
              const active = difficulty === mode.id;
              return (
                <button
                  type="button"
                  key={mode.id}
                  onClick={() => handleDifficultyChange(mode.id)}
                  className={`w-full text-left p-4 rounded-xl border transition-all cursor-pointer flex justify-between items-center gap-3 ${
                    active
                      ? "bg-[#C8FF00]/10 border-[#C8FF00] ring-1 ring-[#C8FF00]/60"
                      : "bg-[#0E1010] border-[#232727] hover:bg-[#151818] hover:border-[#C8FF00]/60"
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2.5">
                      <span className="font-semibold text-sm text-[#F5F3EF]">{mode.name}</span>
                      <span className="font-mono text-[10px] px-2.5 py-0.5 rounded-full bg-[#1F2222] border border-[#2E3333] text-[#F5F3EF] tabular-nums">
                        {mode.time}
                      </span>
                    </div>
                    <p className="text-xs text-[#CBC8C1] mt-1">{mode.desc}</p>
                  </div>
                  {active && (
                    <span className="w-6 h-6 rounded-full bg-[#C8FF00] text-[#050606] flex items-center justify-center shrink-0">
                      <Check className="w-3.5 h-3.5" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="pt-5 border-t border-[#1F2222] space-y-4 text-xs">
            <div className="flex items-center justify-between gap-4">
              <label
                htmlFor="question-count-range"
                className="font-medium text-[#F5F3EF] flex items-center gap-2"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#C8FF00]" />
                <span>Questions:</span>
                <span className="font-mono font-semibold text-[#050606] bg-[#C8FF00] px-2 py-0.5 rounded-full tabular-nums">
                  {questionCount}
                </span>
              </label>
              <input
                id="question-count-range"
                type="range"
                min={3}
                max={8}
                value={questionCount}
                onChange={(e) => setQuestionCount(Number(e.target.value))}
                className="w-36 accent-[#C8FF00]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="p-3.5 rounded-xl bg-[#0E1010] border border-[#232727] flex items-center justify-between cursor-pointer hover:border-[#C8FF00]/60">
                <span className="text-[#F5F3EF] font-medium">Timed</span>
                <input
                  type="checkbox"
                  checked={timedMode}
                  onChange={(e) => setTimedMode(e.target.checked)}
                  className="accent-[#C8FF00]"
                />
              </label>

              <label className="p-3.5 rounded-xl bg-[#0E1010] border border-[#232727] flex items-center justify-between cursor-pointer hover:border-[#C8FF00]/60">
                <span className="text-[#F5F3EF] font-medium">Follow-ups</span>
                <input
                  type="checkbox"
                  checked={followUpsEnabled}
                  onChange={(e) => setFollowUpsEnabled(e.target.checked)}
                  className="accent-[#C8FF00]"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="speech-lang-select"
                  className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#9A9891]"
                >
                  Speech Language
                </label>
                <select
                  id="speech-lang-select"
                  value={speechLang}
                  onChange={(e) => setSpeechLang(e.target.value as SpeechLanguageCode)}
                  className="w-full bg-[#0E1010] border border-[#2E3333] rounded-xl px-3 py-2 text-xs text-[#F5F3EF]"
                >
                  {SPEECH_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code} className="bg-[#0E1010] text-[#F5F3EF]">
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="voice-select"
                  className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#9A9891]"
                >
                  Prompter Voice
                </label>
                <select
                  id="voice-select"
                  value={selectedVoice?.name || ""}
                  onChange={(e) => {
                    const match = voices.find((v) => v.name === e.target.value) || null;
                    setSelectedVoice(match);
                  }}
                  className="w-full bg-[#0E1010] border border-[#2E3333] rounded-xl px-3 py-2 text-xs text-[#F5F3EF]"
                >
                  {voices.length === 0 && (
                    <option value="" className="bg-[#0E1010] text-[#F5F3EF]">
                      Default browser voice
                    </option>
                  )}
                  {voices.slice(0, 30).map((v) => (
                    <option
                      key={`${v.name}-${v.lang}`}
                      value={v.name}
                      className="bg-[#0E1010] text-[#F5F3EF]"
                    >
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Target Job Role, JD, Resume & Launch */}
        <div className="lg:col-span-7 p-8 sm:p-11 flex flex-col justify-between gap-7">
          <div className="space-y-5">
            <div className="space-y-1">
              <div className="index-label">N° 10 — ROLE CONTEXT</div>
              <h2 className="font-editorial text-3xl text-[#F5F3EF]">
                Target Role, JD &amp; <span className="italic">Resume</span>
              </h2>
            </div>

            <div className="space-y-2">
              <Label
                htmlFor="target-role-input"
                className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#CBC8C1]"
              >
                Target Job Role
              </Label>
              <Input
                id="target-role-input"
                value={jobTitle}
                maxLength={100}
                onChange={(e) => setJobTitle(e.target.value)}
                className="bg-[#0E1010] border-[#2E3333] h-12 text-sm rounded-xl text-[#F5F3EF] font-medium"
              />
            </div>

            <div className="space-y-2">
              <Label
                htmlFor="job-desc-input"
                className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#CBC8C1]"
              >
                Job Description or Tech Stack (Optional — powers JD keyword coverage)
              </Label>
              <Textarea
                id="job-desc-input"
                value={jobDescription}
                maxLength={3000}
                onChange={(e) => setJobDescription(e.target.value)}
                placeholder="Paste a job description or list key technologies (e.g. React 19, Go, Kubernetes, Kafka, Distributed Caching)..."
                rows={4}
                className="bg-[#0E1010] border-[#2E3333] rounded-xl text-[#F5F3EF] text-xs resize-none p-3.5 placeholder:text-[#6E6D68]"
              />
            </div>

            {/* Optional Resume Upload */}
            <div className="p-5 rounded-2xl bg-[#0A0B0B] border border-[#1F2222] space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-[#F5F3EF]">
                    Resume Context (Optional, PDF or Text, max 2 MB)
                  </div>
                  <div className="text-[11px] text-[#CBC8C1] mt-0.5">
                    The file is never stored; Gemini extracts a compact skill/project summary.
                  </div>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
                  className="hidden"
                  onChange={(e) => void handleResumeUpload(e.target.files?.[0])}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={parsingResume}
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-full editorial-btn-subtle text-xs font-medium h-9 px-4 cursor-pointer"
                >
                  {parsingResume ? (
                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin text-[#C8FF00]" />
                  ) : (
                    <Upload className="w-3.5 h-3.5 mr-1.5 text-[#C8FF00]" />
                  )}
                  {parsingResume
                    ? "Parsing..."
                    : resumeSummary
                    ? "Replace Resume"
                    : "Upload Resume"}
                </Button>
              </div>

              {resumeSummary && (
                <div className="space-y-2.5 pt-3 border-t border-[#1F2222]">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono text-[#C8FF00] font-semibold">
                      Parsed: {resumeSummary.roles.length} roles · {resumeSummary.skills.length}{" "}
                      skills · {resumeSummary.projects.length} projects
                      {resumeSummary.years !== null ? ` · ~${resumeSummary.years} yrs` : ""}
                    </span>
                    <button
                      type="button"
                      aria-label="Clear parsed resume summary"
                      onClick={() => setResumeSummary(null)}
                      className="text-[#CBC8C1] hover:text-[#F5F3EF] p-1 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {resumeSummary.skills.slice(0, 10).map((skill) => (
                      <span
                        key={skill}
                        className="px-2.5 py-0.5 rounded-full bg-[#0E1010] border border-[#2E3333] text-[#F5F3EF] text-[10px] font-mono"
                      >
                        {skill}
                      </span>
                    ))}
                  </div>
                  <label className="flex items-center gap-2 text-[11px] text-[#CBC8C1] cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={saveResumeToProfile}
                      onChange={(e) => void handleToggleSaveResume(e.target.checked)}
                      className="accent-[#C8FF00]"
                    />
                    Save extracted summary to my profile for future sessions
                  </label>
                </div>
              )}
            </div>
          </div>

          <Button
            onClick={() => void startInterview()}
            className="w-full editorial-btn-primary h-13 text-sm font-semibold rounded-full flex items-center justify-center gap-2.5 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>
              Start Interview ({difficulty.toUpperCase()} · {questionCount} Questions)
            </span>
          </Button>
        </div>
      </section>
    </div>
  );
}
