import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Play,
  History,
  Code2,
  BrainCircuit,
  LineChart as LineChartIcon,
  Server,
  ShieldCheck,
  Coins,
  Users,
  Check,
  Volume2,
  BarChart2,
  Trophy,
  CheckCircle2,
  Target,
  Briefcase,
  Loader2,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { collection, limit, onSnapshot, query, where } from "firebase/firestore";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { useAuth } from "@/context/AuthContext";
import { db, handleFirestoreError, OperationType, signInWithGoogle } from "@/lib/firebase";
import { useSpeechSynthesis } from "@/hooks/useSpeechSynthesis";
import {
  INTERVIEW_TRACKS as SHARED_TRACKS,
  type DifficultyLevel,
  type InterviewTrackDefinition,
} from "@/shared/tracks";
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

interface InterviewRecord {
  id: string;
  jobTitle?: string;
  status?: string;
  overallScore?: number;
  createdAt?: string;
}

export default function Dashboard() {
  const navigate = useNavigate();
  const { user, profile, loading: authLoading } = useAuth();
  const { speak, isSpeaking, stop } = useSpeechSynthesis();

  const [selectedTrack, setSelectedTrack] = useState<InterviewTrack>(INTERVIEW_TRACKS[0]);
  const [difficulty, setDifficulty] = useState<DifficultyLevel>("medium");
  const [jobTitle, setJobTitle] = useState(INTERVIEW_TRACKS[0].defaultTitle);
  const [jobDescription, setJobDescription] = useState("");

  const [interviews, setInterviews] = useState<InterviewRecord[]>([]);
  const [statsLoading, setStatsLoading] = useState(true);

  useEffect(() => {
    if (authLoading) return;

    if (!user) {
      setInterviews([]);
      setStatsLoading(false);
      return;
    }

    setStatsLoading(true);
    const q = query(
      collection(db, "interviews"),
      where("userId", "==", user.uid),
      limit(100)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const rows = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...(docSnap.data() as Omit<InterviewRecord, "id">),
        }));
        setInterviews(rows);
        setStatsLoading(false);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, "interviews");
        } catch {
          // Already logged by handleFirestoreError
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
        (a, b) =>
          new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
      );
    const scoredCompleted = completedList.filter(
      (item): item is InterviewRecord & { overallScore: number } =>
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

    return {
      total,
      completed: completedList.length,
      inProgress: total - completedList.length,
      averageScore,
      bestScore,
      scoredCount: scoredCompleted.length,
      trendData,
    };
  }, [interviews]);

  const firstName = useMemo(() => {
    const rawName = (profile?.displayName || user?.displayName || "").trim();
    if (!rawName || rawName.toLowerCase() === "candidate") return "";
    return rawName.split(/\s+/)[0] || "";
  }, [profile?.displayName, user?.displayName]);

  const handleTrackSelect = (track: InterviewTrack) => {
    setSelectedTrack(track);
    setJobTitle(track.defaultTitle);
  };

  const testVoiceSynthesis = () => {
    if (isSpeaking) {
      stop();
    } else {
      speak(
        "Welcome to the AI Smart Interview Assistant. Your browser speech synthesis is working.",
        () => {
          toast.success("Voice test complete! Browser speech synthesis is working.");
        }
      );
    }
  };

  const navigateToNewInterview = () => {
    const trimmedTitle = jobTitle.trim();
    if (!trimmedTitle) {
      toast.error("Please enter a target role title.");
      return;
    }

    const interviewId = crypto.randomUUID();
    const params = new URLSearchParams({
      title: trimmedTitle.slice(0, 100),
      desc: jobDescription.slice(0, 3000),
      subject: selectedTrack.name,
      difficulty,
    });
    navigate(`/interview/${interviewId}?${params.toString()}`);
  };

  const startInterview = async () => {
    if (!user) {
      toast.info("Please sign in to start");
      try {
        await signInWithGoogle();
        navigateToNewInterview();
      } catch {
        toast.error("Sign-in is required to start an interview session.");
      }
      return;
    }

    navigateToNewInterview();
  };

  const gaugeDashLength = stats.averageScore !== null ? (stats.averageScore / 100) * 132 : 0;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-24 pb-20 space-y-8">
      {/* 1. Header */}
      <div className="glass-panel rounded-3xl p-6 sm:p-8 border border-purple-500/20 shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <h1 className="text-2xl sm:text-3xl font-black text-white font-heading tracking-tight">
              {firstName ? `Welcome back, ${firstName}` : "Welcome back"}
            </h1>
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
          </div>
          <p className="text-xs sm:text-sm text-slate-400">
            Configure your domain track, review real session history, and launch a timed practice interview.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={testVoiceSynthesis}
            className="rounded-full glass-panel border border-white/10 hover:border-purple-400/40 text-xs font-bold text-slate-300 hover:text-white"
          >
            <Volume2
              className={`w-3.5 h-3.5 mr-1 text-purple-400 ${isSpeaking ? "animate-bounce" : ""}`}
            />
            {isSpeaking ? "Stop Voice Test" : "Test Voice"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="rounded-full glass-panel border border-white/10 hover:border-purple-400/40 text-xs font-bold text-slate-300 hover:text-white"
            onClick={() => navigate("/history")}
          >
            <History className="w-3.5 h-3.5 mr-1 text-purple-400" />
            Records
          </Button>
        </div>
      </div>

      {/* 2. Four Real Metric Cards from Firestore */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-panel p-5 rounded-3xl border border-purple-500/20 space-y-3">
          <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-400">
            <Briefcase className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-medium text-slate-400">Total Interviews</div>
            <div className="text-2xl font-black text-white font-heading mt-0.5">
              {statsLoading ? "…" : stats.total}
            </div>
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            {user ? "Saved in your account" : "Sign in to track sessions"}
          </div>
        </div>

        <div className="glass-panel p-5 rounded-3xl border border-purple-500/20 space-y-3">
          <div className="w-9 h-9 rounded-xl bg-purple-500/15 border border-purple-400/30 flex items-center justify-center text-purple-400">
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-medium text-slate-400">Completed Interviews</div>
            <div className="text-2xl font-black text-white font-heading mt-0.5">
              {statsLoading ? "…" : stats.completed}
            </div>
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            {statsLoading
              ? "Loading..."
              : stats.inProgress > 0
              ? `${stats.inProgress} in progress`
              : "All started sessions completed"}
          </div>
        </div>

        <div className="glass-panel p-5 rounded-3xl border border-purple-500/20 space-y-3">
          <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-400">
            <Target className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-medium text-slate-400">Average Score</div>
            <div className="text-2xl font-black text-white font-heading mt-0.5">
              {statsLoading ? "…" : stats.averageScore !== null ? `${stats.averageScore}%` : "—"}
            </div>
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            {stats.scoredCount > 0
              ? `Across ${stats.scoredCount} scored ${stats.scoredCount === 1 ? "session" : "sessions"}`
              : "No scored sessions yet"}
          </div>
        </div>

        <div className="glass-panel p-5 rounded-3xl border border-purple-500/20 space-y-3">
          <div className="w-9 h-9 rounded-xl bg-fuchsia-500/15 border border-fuchsia-400/30 flex items-center justify-center text-fuchsia-400">
            <Trophy className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-medium text-slate-400">Best Score</div>
            <div className="text-2xl font-black text-white font-heading mt-0.5">
              {statsLoading ? "…" : stats.bestScore !== null ? `${stats.bestScore}%` : "—"}
            </div>
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            {stats.bestScore !== null ? "Personal highest overall score" : "Complete an interview to score"}
          </div>
        </div>
      </div>

      {/* 3. Real Performance Trend & Real Average Score Gauge */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 glass-panel p-6 sm:p-7 rounded-3xl border border-purple-500/20 space-y-5">
          <div className="flex justify-between items-start">
            <div>
              <div className="text-xs font-bold text-slate-400 uppercase font-mono">
                Score Trend Over Time
              </div>
              <div className="text-xl sm:text-2xl font-black text-white font-heading mt-1">
                {stats.scoredCount >= 2
                  ? `${stats.scoredCount} Completed Sessions`
                  : "Completed Interview Scores"}
              </div>
            </div>
            <div className="p-2 rounded-xl bg-white/[0.04] border border-white/10 text-slate-300">
              <BarChart2 className="w-4 h-4 text-purple-400" />
            </div>
          </div>

          <div className="h-48 w-full relative pt-2">
            {statsLoading ? (
              <div className="h-full flex items-center justify-center text-slate-400 gap-2 text-xs font-mono">
                <Loader2 className="w-4 h-4 animate-spin text-purple-400" />
                Loading interview history...
              </div>
            ) : stats.trendData.length < 2 ? (
              <div className="h-full flex flex-col items-center justify-center text-center rounded-2xl bg-black/30 border border-white/[0.06] px-6">
                <p className="text-sm font-bold text-white">
                  Complete 2 interviews to see your trend.
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  {stats.scoredCount === 1
                    ? "You have 1 scored interview so far. Complete 1 more to plot your progression."
                    : "Your real overall scores will appear here after you finish sessions."}
                </p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={stats.trendData} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                  <XAxis dataKey="label" stroke="rgba(255,255,255,0.45)" tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 100]} stroke="rgba(255,255,255,0.45)" tick={{ fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#120a20",
                      borderColor: "rgba(168,85,247,0.35)",
                      borderRadius: "0.75rem",
                      fontSize: "12px",
                    }}
                    formatter={(value: unknown) => [`${value}%`, "Overall Score"]}
                  />
                  <Line
                    type="monotone"
                    dataKey="score"
                    stroke="#A855F7"
                    strokeWidth={3}
                    dot={{ r: 4, fill: "#A855F7", stroke: "#ffffff", strokeWidth: 2 }}
                    activeDot={{ r: 6 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Real Average Score Gauge */}
        <div className="lg:col-span-5 glass-panel p-6 sm:p-7 rounded-3xl border border-purple-500/20 space-y-4 flex flex-col justify-between">
          <div className="flex justify-between items-center">
            <span className="text-xs font-bold text-slate-400 uppercase font-mono">
              Average Score
            </span>
            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300">
              {stats.scoredCount > 0 ? "LIVE DATA" : "NO SCORES YET"}
            </span>
          </div>

          <div className="flex flex-col items-center justify-center my-1 relative">
            <div className="relative w-44 h-24 overflow-hidden flex items-end justify-center">
              <svg className="w-44 h-44 absolute -top-1" viewBox="0 0 100 100">
                <circle
                  cx="50"
                  cy="50"
                  r="42"
                  fill="none"
                  stroke="rgba(255,255,255,0.08)"
                  strokeWidth="9"
                  strokeDasharray="132 132"
                  strokeDashoffset="0"
                  transform="rotate(180 50 50)"
                />
                {stats.averageScore !== null && (
                  <circle
                    cx="50"
                    cy="50"
                    r="42"
                    fill="none"
                    stroke="url(#arcGradient)"
                    strokeWidth="9"
                    strokeDasharray={`${gaugeDashLength} 132`}
                    strokeDashoffset="0"
                    transform="rotate(180 50 50)"
                    strokeLinecap="round"
                  />
                )}
                <defs>
                  <linearGradient id="arcGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#06B6D4" />
                    <stop offset="35%" stopColor="#10B981" />
                    <stop offset="70%" stopColor="#F59E0B" />
                    <stop offset="100%" stopColor="#A855F7" />
                  </linearGradient>
                </defs>
              </svg>
              <div className="text-center mb-1">
                <span className="text-3xl font-black text-white font-heading">
                  {statsLoading ? "…" : stats.averageScore !== null ? `${stats.averageScore}%` : "—"}
                </span>
              </div>
            </div>
            <div className="text-xs font-bold text-purple-300 mt-1">
              {stats.averageScore !== null
                ? "Mean Score Across Completed Sessions"
                : "Complete an interview to calculate your average"}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px] font-mono pt-3 border-t border-white/[0.08]">
            <div className="flex items-center gap-1.5 text-slate-300">
              <span className="w-2 h-2 rounded-full bg-amber-400" />
              Total <strong>{stats.total}</strong>
            </div>
            <div className="flex items-center gap-1.5 text-slate-300">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              Completed <strong>{stats.completed}</strong>
            </div>
            <div className="flex items-center gap-1.5 text-slate-300">
              <span className="w-2 h-2 rounded-full bg-cyan-400" />
              Scored <strong>{stats.scoredCount}</strong>
            </div>
            <div className="flex items-center gap-1.5 text-slate-300">
              <span className="w-2 h-2 rounded-full bg-fuchsia-400" />
              Best <strong>{stats.bestScore !== null ? `${stats.bestScore}%` : "—"}</strong>
            </div>
          </div>
        </div>
      </div>

      {/* 4. Domain Track Selector (Step 1) */}
      <div className="glass-panel rounded-3xl p-6 sm:p-8 border border-purple-500/20 space-y-6">
        <div className="flex items-center justify-between pb-4 border-b border-white/[0.08]">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-purple-500/20 border border-purple-400/40 flex items-center justify-center text-purple-400 font-mono font-black text-sm">
              1
            </div>
            <div>
              <h3 className="text-lg font-heading font-black text-white">Select Domain Track</h3>
              <p className="text-xs text-slate-400">
                Choose your targeted technical or executive discipline
              </p>
            </div>
          </div>
          <Badge className="bg-purple-500/20 text-purple-300 border-purple-500/40 font-mono text-[10px] uppercase">
            {INTERVIEW_TRACKS.length} Tracks
          </Badge>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {INTERVIEW_TRACKS.map((track) => {
            const Icon = track.icon;
            const isSelected = selectedTrack.id === track.id;
            return (
              <div
                key={track.id}
                onClick={() => handleTrackSelect(track)}
                className={`p-5 rounded-2xl border transition-all cursor-pointer space-y-3 ${
                  isSelected
                    ? "bg-purple-500/15 border-purple-400 ring-1 ring-purple-400/50 shadow-[0_0_25px_rgba(168,85,247,0.25)]"
                    : "bg-white/[0.02] border-white/[0.08] hover:bg-white/[0.05] hover:border-white/20"
                }`}
              >
                <div className="flex items-start justify-between">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                      isSelected
                        ? "bg-purple-500/30 text-purple-300 border border-purple-400/50"
                        : "bg-white/05 text-slate-400 border border-white/10"
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  {isSelected && (
                    <span className="w-5 h-5 rounded-full bg-purple-500 flex items-center justify-center text-white text-[10px]">
                      ✓
                    </span>
                  )}
                </div>
                <div>
                  <h4 className="font-bold text-sm text-white">{track.name}</h4>
                  <p className="text-xs text-slate-400 mt-1 line-clamp-2 leading-relaxed">
                    {track.description}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1 pt-1">
                  {track.skills.slice(0, 3).map((skill, idx) => (
                    <span
                      key={idx}
                      className="text-[9px] font-mono font-semibold px-2 py-0.5 rounded-lg bg-black/40 text-slate-300 border border-white/10"
                    >
                      {skill}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 5. Difficulty Tier (Step 2) & Target Role (Step 3) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 glass-panel rounded-3xl p-6 sm:p-7 border border-purple-500/20 space-y-4">
          <div className="flex items-center gap-3 pb-3 border-b border-white/[0.08]">
            <div className="w-7 h-7 rounded-xl bg-purple-500/20 border border-purple-400/40 flex items-center justify-center text-purple-400 font-mono font-black text-xs">
              2
            </div>
            <h3 className="text-base font-heading font-black text-white">Difficulty Tier</h3>
          </div>

          <div className="space-y-3">
            {[
              {
                id: "easy",
                name: "Easy / Entry",
                time: "90s limit",
                desc: "4 Core foundational questions",
                badge: "text-emerald-300 border-emerald-500/40 bg-emerald-500/20",
              },
              {
                id: "medium",
                name: "Medium / Pro",
                time: "120s limit",
                desc: "5 Scenario & trade-off questions",
                badge: "text-purple-300 border-purple-500/40 bg-purple-500/20",
              },
              {
                id: "hard",
                name: "Hard / Senior",
                time: "90s limit",
                desc: "6 Deep-dive & edge-case questions",
                badge: "text-amber-300 border-amber-500/40 bg-amber-500/20",
              },
            ].map((mode) => (
              <div
                key={mode.id}
                onClick={() => setDifficulty(mode.id as DifficultyLevel)}
                className={`p-4 rounded-2xl border transition-all cursor-pointer flex justify-between items-center ${
                  difficulty === mode.id
                    ? "bg-purple-500/20 border-purple-400 ring-1 ring-purple-400/50 shadow-[0_0_20px_rgba(168,85,247,0.2)]"
                    : "bg-white/[0.02] border-white/[0.08] hover:bg-white/[0.05]"
                }`}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-white">{mode.name}</span>
                    <Badge className={`text-[9px] font-mono ${mode.badge}`}>{mode.time}</Badge>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5">{mode.desc}</p>
                </div>
                {difficulty === mode.id && <Check className="w-4 h-4 text-purple-400 shrink-0" />}
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 glass-panel rounded-3xl p-6 sm:p-7 border border-purple-500/20 space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center gap-3 pb-3 border-b border-white/[0.08]">
              <div className="w-7 h-7 rounded-xl bg-purple-500/20 border border-purple-400/40 flex items-center justify-center text-purple-400 font-mono font-black text-xs">
                3
              </div>
              <h3 className="text-base font-heading font-black text-white">
                Target Role & Criteria
              </h3>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-mono font-bold uppercase text-slate-300">
                Target Role Title
              </Label>
              <Input
                value={jobTitle}
                maxLength={100}
                onChange={(e) => setJobTitle(e.target.value)}
                className="glass-panel border-white/10 h-12 text-sm rounded-xl text-white font-bold"
              />
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-mono font-bold uppercase text-slate-300">
                Specific Tech Stack or Context (Optional)
              </Label>
              <Textarea
                value={jobDescription}
                maxLength={3000}
                onChange={(e) => setJobDescription(e.target.value)}
                placeholder="e.g. React 19, Go, Kubernetes, Kafka, Distributed Caching..."
                rows={2}
                className="glass-panel border-white/10 rounded-xl text-white text-xs resize-none p-3"
              />
            </div>
          </div>

          <Button
            onClick={startInterview}
            className="w-full glow-btn-primary h-14 text-base font-black rounded-2xl flex items-center justify-center gap-2 shadow-xl mt-2"
          >
            <Play className="w-4 h-4 fill-current" />
            Launch {difficulty.toUpperCase()} Studio Session →
          </Button>
        </div>
      </div>
    </div>
  );
}
