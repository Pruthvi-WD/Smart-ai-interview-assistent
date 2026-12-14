import { type KeyboardEvent, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType, signInWithGoogle } from "@/lib/firebase";
import {
  completeInterviewOnServer,
  evaluateAnswer,
  verifyReportOnServer,
} from "@/lib/gemini";
import { Button } from "@/components/ui/button";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  BrainCircuit,
  Briefcase,
  Calendar,
  Check,
  CheckCircle2,
  FileSearch,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import {
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
} from "recharts";
import confetti from "canvas-confetti";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import {
  computeJdKeywordCoverage,
  type AnswerDoc,
  type CameraMetrics,
  type DeliveryMetrics,
  type Evaluation,
  type EvaluationV2,
  type InterviewRecord,
  type QuestionItem,
} from "@/shared/schemas";
import { countFillerWords } from "@/shared/tracks";
import { generateStudyPlan } from "@/shared/studyPlan";
import DeliveryAnalyticsCard, {
  type DeliveryTrendPoint,
} from "@/components/report/DeliveryAnalyticsCard";
import StudyPlanPanel from "@/components/report/StudyPlanPanel";
import QuestionScorecardList, {
  type MergedReportQuestion,
} from "@/components/report/QuestionScorecardList";

function toStringList(value: string[] | string | undefined): string[] {
  if (Array.isArray(value)) {
    return value.filter(
      (item): item is string => typeof item === "string" && item.trim().length > 0
    );
  }
  if (typeof value === "string" && value.trim()) return [value.trim()];
  return [];
}

function isV2Evaluation(ev: Evaluation | undefined): ev is EvaluationV2 {
  return Boolean(ev && ev.rubricVersion === 2 && ev.dimensions);
}

export default function ReportPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();

  const [interview, setInterview] = useState<InterviewRecord | null>(null);
  const [answerDocs, setAnswerDocs] = useState<Record<string, AnswerDoc>>({});
  const [verifiedIds, setVerifiedIds] = useState<Set<string>>(new Set());
  const [tamperedIds, setTamperedIds] = useState<Set<string>>(new Set());
  const [overallScoreVerified, setOverallScoreVerified] = useState<boolean | null>(null);
  const [trendPoints, setTrendPoints] = useState<DeliveryTrendPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [evaluatingQuestionId, setEvaluatingQuestionId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"analysis" | "study-plan">("analysis");

  useEffect(() => {
    const fetchInterview = async () => {
      if (!id || authLoading) return;

      if (!user) {
        setLoading(false);
        setErrorMessage("Please sign in to access your interview scorecard.");
        return;
      }

      try {
        const docSnap = await getDoc(doc(db, "interviews", id));
        if (!docSnap.exists()) {
          setErrorMessage("The requested interview assessment scorecard was not found.");
          setLoading(false);
          return;
        }

        const raw = docSnap.data() as Omit<InterviewRecord, "id">;
        if (raw.userId && raw.userId !== user.uid) {
          setErrorMessage("You do not have permission to view this scorecard.");
          setLoading(false);
          return;
        }

        const record: InterviewRecord = { id: docSnap.id, ...raw };
        setInterview(record);

        const answersSnap = await getDocs(collection(db, "interviews", id, "answers"));
        const ansMap: Record<string, AnswerDoc> = {};
        answersSnap.forEach((d) => {
          const data = d.data() as AnswerDoc;
          const qid = data.questionId || d.id;
          ansMap[qid] = data;
        });
        setAnswerDocs(ansMap);

        const answersToVerify = Object.values(ansMap)
          .filter((a) => a.evaluation)
          .map((a) => ({
            questionId: a.questionId,
            evaluation: a.evaluation!,
            signature: a.evaluationSignature,
          }));

        if (answersToVerify.length > 0 || record.completionSignature) {
          try {
            const verification = await verifyReportOnServer({
              interviewId: id,
              overallScore: record.overallScore,
              completionSignature: record.completionSignature,
              answers: answersToVerify,
            });
            setVerifiedIds(new Set(verification.verifiedAnswerIds));
            setTamperedIds(new Set(verification.tamperedAnswerIds));
            setOverallScoreVerified(
              record.completionSignature ? verification.overallScoreVerified : null
            );
          } catch {
            setOverallScoreVerified(null);
          }
        }

        try {
          const recentQuery = query(
            collection(db, "interviews"),
            where("userId", "==", user.uid),
            orderBy("createdAt", "desc"),
            limit(4)
          );
          const recentSnap = await getDocs(recentQuery);
          const points: DeliveryTrendPoint[] = [];
          for (const rDoc of recentSnap.docs) {
            const rData = rDoc.data();
            const rAnswersSnap = await getDocs(
              collection(db, "interviews", rDoc.id, "answers")
            );
            let words = 0;
            let sec = 0;
            let fillers = 0;
            rAnswersSnap.forEach((aDoc) => {
              const ad = aDoc.data() as AnswerDoc;
              const del = ad.metrics?.delivery;
              if (del) {
                words += del.wordCount || 0;
                sec += del.speakingTimeSec || 0;
                fillers += del.fillerCount || 0;
              }
            });
            if (words > 0) {
              points.push({
                dateLabel: new Date(rData.createdAt || Date.now()).toLocaleDateString(undefined, {
                  month: "short",
                  day: "numeric",
                }),
                avgWpm: sec > 0 ? Math.round((words / sec) * 60) : 0,
                fillersPer100Words: Math.round((fillers / words) * 1000) / 10,
              });
            }
          }
          setTrendPoints(points.reverse());
        } catch {
          // Optional trend
        }
      } catch (err) {
        console.error("Error fetching report:", err);
        try {
          handleFirestoreError(err, OperationType.GET, `interviews/${id}`);
        } catch {
          // Logged
        }
        setErrorMessage("Failed to load interview report. Please check your credentials.");
      } finally {
        setLoading(false);
      }
    };

    void fetchInterview();
  }, [id, user, authLoading]);

  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    if (
      typeof interview?.overallScore === "number" &&
      interview.overallScore >= 75 &&
      overallScoreVerified !== false
    ) {
      confetti({
        particleCount: 70,
        spread: 65,
        origin: { y: 0.6 },
      });
    }
  }, [interview, overallScoreVerified]);

  const mergedItems = useMemo<MergedReportQuestion[]>(() => {
    if (!interview) return [];
    const rawQuestions: QuestionItem[] = Array.isArray(interview.questions)
      ? interview.questions
      : [];

    return rawQuestions.map((q) => {
      const subDoc = answerDocs[q.id];
      const answerText = subDoc?.text ?? q.answer ?? "";
      const evaluation = subDoc?.evaluation ?? q.evaluation;
      const signature = subDoc?.evaluationSignature;

      let verificationState: MergedReportQuestion["verificationState"] = "unscored";
      if (evaluation) {
        if (tamperedIds.has(q.id)) {
          verificationState = "tampered";
        } else if (verifiedIds.has(q.id)) {
          verificationState = "verified";
        } else {
          verificationState = "legacy";
        }
      }

      return {
        question: q,
        answerText,
        evaluation,
        signature,
        verificationState,
      };
    });
  }, [interview, answerDocs, verifiedIds, tamperedIds]);

  const deliverySamples = useMemo<DeliveryMetrics[]>(() => {
    const list: DeliveryMetrics[] = [];
    for (const item of mergedItems) {
      const del = answerDocs[item.question.id]?.metrics?.delivery;
      if (del) {
        list.push(del);
      } else if (item.answerText.trim()) {
        const words = item.answerText.trim().split(/\s+/).filter(Boolean).length;
        const fillers = countFillerWords(item.answerText);
        list.push({
          wordCount: words,
          wpm: 0,
          speakingTimeSec: 0,
          longestPauseSec: 0,
          fillerCount: fillers,
          fillersPer100Words: words > 0 ? Math.round((fillers / words) * 1000) / 10 : 0,
        });
      }
    }
    return list;
  }, [mergedItems, answerDocs]);

  const cameraSamples = useMemo<CameraMetrics[]>(() => {
    const list: CameraMetrics[] = [];
    for (const item of mergedItems) {
      const cam = answerDocs[item.question.id]?.metrics?.camera;
      if (cam && cam.sampleCount > 0) {
        list.push(cam);
      }
    }
    return list;
  }, [mergedItems, answerDocs]);

  const handleEvaluateNow = async (item: MergedReportQuestion) => {
    if (!id || !interview) return;
    setEvaluatingQuestionId(item.question.id);
    try {
      const response = await evaluateAnswer({
        interviewId: id,
        questionId: item.question.id,
        question: item.question.text,
        questionType: item.question.type,
        answer: item.answerText,
        difficulty: interview.difficulty,
        subject: interview.subject,
        isCustomTrack: Boolean(interview.isCustomTrack),
        jobTitle: interview.jobTitle,
      });

      const answerRef = doc(db, "interviews", id, "answers", item.question.id);
      const existing = await getDoc(answerRef);
      const nowIso = new Date().toISOString();

      if (existing.exists()) {
        await updateDoc(answerRef, {
          status: "done",
          evaluation: response.evaluation,
          ...(response.signature ? { evaluationSignature: response.signature } : {}),
          updatedAt: nowIso,
        });
      } else {
        await setDoc(answerRef, {
          questionId: item.question.id,
          text: item.answerText,
          status: "submitted",
          updatedAt: nowIso,
        });
        await updateDoc(answerRef, {
          status: "done",
          evaluation: response.evaluation,
          ...(response.signature ? { evaluationSignature: response.signature } : {}),
          updatedAt: nowIso,
        });
      }

      const nextAnsDocs: Record<string, AnswerDoc> = {
        ...answerDocs,
        [item.question.id]: {
          questionId: item.question.id,
          text: item.answerText,
          metrics: answerDocs[item.question.id]?.metrics,
          evaluation: response.evaluation,
          evaluationSignature: response.signature,
          status: "done",
          updatedAt: nowIso,
        },
      };
      setAnswerDocs(nextAnsDocs);
      if (response.signature) {
        setVerifiedIds((prev) => new Set(prev).add(item.question.id));
      }

      if (interview.status === "pending") {
        const signed = (interview.questions || [])
          .map((q) => nextAnsDocs[q.id])
          .filter(
            (a): a is AnswerDoc & { evaluation: EvaluationV2; evaluationSignature: string } =>
              Boolean(a && isV2Evaluation(a.evaluation) && a.evaluationSignature)
          );

        if (signed.length === (interview.questions || []).length && signed.length > 0) {
          const completion = await completeInterviewOnServer(
            id,
            signed.map((a) => ({
              questionId: a.questionId,
              evaluation: a.evaluation,
              signature: a.evaluationSignature,
            }))
          );
          await updateDoc(doc(db, "interviews", id), {
            status: "completed",
            overallScore: completion.overallScore,
            completionSignature: completion.completionSignature,
          });
          setInterview((prev) =>
            prev
              ? {
                  ...prev,
                  status: "completed",
                  overallScore: completion.overallScore,
                  completionSignature: completion.completionSignature,
                }
              : prev
          );
          setOverallScoreVerified(true);
        }
      }

      toast.success("Answer evaluated and verified.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not evaluate this answer.");
    } finally {
      setEvaluatingQuestionId(null);
    }
  };

  const handleRetryWeakestQuestions = () => {
    if (!interview) return;
    const weakest = [...mergedItems]
      .sort((a, b) => (a.evaluation?.score ?? -1) - (b.evaluation?.score ?? -1))
      .slice(0, 3)
      .map((item) => item.question);

    if (weakest.length === 0) return;

    const newId = crypto.randomUUID();
    const params = new URLSearchParams({
      title: interview.jobTitle || "Software Engineer",
      desc: interview.jobDescription || "",
      subject: interview.subject || "",
      customTrack: interview.isCustomTrack ? "1" : "0",
      difficulty: interview.difficulty || "medium",
      count: String(Math.max(3, weakest.length)),
      timed: interview.settings?.timed === false ? "0" : "1",
      followups: interview.settings?.followUpsEnabled === false ? "0" : "1",
      lang: interview.settings?.language || "en-US",
    });

    navigate(`/interview/${newId}?${params.toString()}`, {
      state: {
        retryQuestions: weakest,
        resumeSummary: interview.resumeSummary,
      },
    });
  };

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      setActiveTab((prev) => (prev === "analysis" ? "study-plan" : "analysis"));
    }
  };

  const studyPlan = useMemo(() => {
    if (!interview) return null;
    return generateStudyPlan(
      interview.jobTitle || "Software Engineer",
      interview.subject || "Software Engineering & Architecture",
      interview.difficulty || "medium",
      typeof interview.overallScore === "number" ? interview.overallScore : null,
      mergedItems.map((item) => ({
        id: item.question.id,
        text: item.question.text,
        type: item.question.type,
        skill: item.question.skill,
        answer: item.answerText,
        evaluation: item.evaluation,
      }))
    );
  }, [interview, mergedItems]);

  const jdCoverage = useMemo(() => {
    if (!interview?.jobDescription?.trim()) return null;
    const answerTexts = mergedItems.map((item) => item.answerText);
    const cov = computeJdKeywordCoverage(interview.jobDescription, answerTexts);
    return cov.totalKeywords > 0 ? cov : null;
  }, [interview?.jobDescription, mergedItems]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[65vh] space-y-4">
        <RefreshCw className="w-7 h-7 animate-spin text-[#C8FF00]" />
        <p className="index-label">Compiling Performance Scorecard</p>
      </div>
    );
  }

  if (!interview) {
    return (
      <div className="max-w-lg mx-auto px-6 py-20 text-center">
        <div className="editorial-card rounded-2xl p-9 space-y-5">
          <div className="w-12 h-12 rounded-full border border-[#2E3333] bg-[#050606] flex items-center justify-center mx-auto text-[#F5F3EF]">
            <BrainCircuit className="w-5 h-5" />
          </div>
          <div className="index-label">REPORT UNAVAILABLE</div>
          <h2 className="text-3xl font-editorial italic text-[#F5F3EF]">
            Session Report Unavailable
          </h2>
          <p className="text-xs sm:text-sm text-[#CBC8C1] leading-relaxed">
            {errorMessage || "The requested interview assessment could not be retrieved."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {!user ? (
              <Button
                onClick={() => void signInWithGoogle()}
                className="editorial-btn-primary rounded-full px-7 h-11 text-xs font-semibold cursor-pointer"
              >
                Sign In with Google
              </Button>
            ) : (
              <Button
                onClick={() => navigate("/dashboard")}
                className="editorial-btn-primary rounded-full px-7 h-11 text-xs font-semibold cursor-pointer"
              >
                Return to Dashboard
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => navigate("/history")}
              className="editorial-btn-subtle rounded-full px-6 h-11 text-xs font-medium cursor-pointer"
            >
              View All Records
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const score: number | null =
    typeof interview.overallScore === "number" && Number.isFinite(interview.overallScore)
      ? interview.overallScore
      : null;

  const strengths = mergedItems.flatMap((i) => toStringList(i.evaluation?.strengths));
  const weaknesses = mergedItems.flatMap((i) => toStringList(i.evaluation?.weaknesses));
  const answeredCount = mergedItems.filter((i) => i.answerText.trim().length > 0).length;

  const v2Evals = mergedItems
    .map((i) => i.evaluation)
    .filter((ev): ev is EvaluationV2 => isV2Evaluation(ev));

  const radarData =
    v2Evals.length > 0
      ? [
          {
            subject: "Relevance",
            A: Math.round(
              v2Evals.reduce((acc, e) => acc + e.dimensions.relevance, 0) / v2Evals.length
            ),
          },
          {
            subject: "Technical Accuracy",
            A: Math.round(
              v2Evals.reduce((acc, e) => acc + e.dimensions.technicalAccuracy, 0) / v2Evals.length
            ),
          },
          {
            subject: "Structure",
            A: Math.round(
              v2Evals.reduce((acc, e) => acc + e.dimensions.structure, 0) / v2Evals.length
            ),
          },
          {
            subject: "Communication",
            A: Math.round(
              v2Evals.reduce((acc, e) => acc + e.dimensions.communication, 0) / v2Evals.length
            ),
          },
          {
            subject: "Impact",
            A: Math.round(
              v2Evals.reduce((acc, e) => acc + e.dimensions.impact, 0) / v2Evals.length
            ),
          },
        ]
      : null;

  const hasTampering = tamperedIds.size > 0 || overallScoreVerified === false;

  return (
    <div className="bg-[#050606] text-[#F5F3EF]">
      {/* Header Band */}
      <div className="p-8 sm:p-11 border-b border-[#1F2222] flex flex-col lg:flex-row justify-between items-start lg:items-end gap-6">
        <div className="space-y-3">
          <div className="flex items-center gap-3 font-mono text-[11px] uppercase tracking-[0.1em] text-[#9A9891] no-print">
            <button
              type="button"
              onClick={() => navigate("/dashboard")}
              className="inline-flex items-center gap-1.5 hover:text-[#F5F3EF] transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Dashboard
            </button>
            <span className="text-[#2E3333]">·</span>
            <button
              type="button"
              onClick={() => navigate("/history")}
              className="hover:text-[#F5F3EF] transition-colors cursor-pointer"
            >
              Session Records
            </button>
          </div>

          <div className="index-label pt-1">EVALUATION SCORECARD</div>
          <h1 className="text-4xl sm:text-5xl font-editorial font-normal tracking-tight text-[#F5F3EF] leading-[0.98]">
            {interview.jobTitle} <span className="italic">Scorecard</span>
          </h1>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#CBC8C1]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#F5F3EF]">
              <Briefcase className="w-3.5 h-3.5 text-[#C8FF00]" />
              {interview.subject}
            </span>
            <span className="text-[#2E3333]">·</span>
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
              <Calendar className="w-3.5 h-3.5 text-[#9A9891]" />
              {new Date(interview.createdAt || Date.now()).toLocaleDateString(undefined, {
                month: "short",
                day: "numeric",
                year: "numeric",
              })}
            </span>
            <span className="text-[#2E3333]">·</span>
            <span className="font-mono text-[10px] uppercase tracking-[0.08em] px-2.5 py-0.5 rounded-full bg-[#0E1010] border border-[#2E3333] text-[#F5F3EF] font-medium">
              {interview.difficulty} Mode
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 no-print shrink-0">
          {mergedItems.length > 0 && (
            <Button
              type="button"
              onClick={handleRetryWeakestQuestions}
              className="editorial-btn-primary rounded-full font-semibold text-xs h-10 px-5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 mr-2" />
              Retry Weakest Questions
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              const newId = crypto.randomUUID();
              const params = new URLSearchParams({
                title: interview.jobTitle || "Software Engineer",
                desc: interview.jobDescription || "",
                subject: interview.subject || "",
                customTrack: interview.isCustomTrack ? "1" : "0",
                difficulty: interview.difficulty || "medium",
              });
              navigate(`/interview/${newId}?${params.toString()}`);
            }}
            className="editorial-btn-subtle rounded-full font-medium text-xs h-10 px-5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5 mr-2" />
            New Session
          </Button>
        </div>
      </div>

      {hasTampering && (
        <div
          role="alert"
          className="mx-7 sm:mx-10 mt-6 p-4 rounded-xl bg-[#FF5A4E]/12 border border-[#FF5A4E]/40 text-[#FF7B72] text-xs flex items-center gap-3"
        >
          <AlertTriangle className="w-4 h-4 text-[#FF5A4E] shrink-0" />
          <span>
            One or more stored scores failed server signature verification and may have been
            modified outside the scoring API.
          </span>
        </div>
      )}

      {/* Hero Summary Band — 2-Column Editorial Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 border-b border-[#1F2222]">
        {/* Left: Readiness Score & Verification Seal */}
        <div className="lg:col-span-8 p-8 sm:p-11 lg:border-r border-b lg:border-b-0 border-[#1F2222] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-8">
          <div className="space-y-3.5 max-w-lg">
            <div className="index-label">N° 01 — READINESS SUMMARY</div>
            <h2 className="text-3xl sm:text-4xl font-editorial text-[#F5F3EF] leading-tight">
              {score === null
                ? "Session In Progress"
                : score >= 85
                ? "Strong Overall Performance"
                : score >= 70
                ? "Solid Candidate Standing"
                : "Needs Further Practice"}
            </h2>
            <p className="text-xs sm:text-sm text-[#CBC8C1] leading-relaxed">
              {score === null
                ? "Some answers have not been scored yet. Use Evaluate now on any recorded answer below."
                : score >= 85
                ? "Your answers scored strongly across technical accuracy, structure, and measurable impact."
                : score >= 70
                ? "You delivered well-structured responses. Review the model answer outlines below to sharpen edge cases."
                : "Focus on the prioritised weak topics in your Personalised Study Plan and re-test your bottom 3 questions."}
            </p>
          </div>

          {/* Reference-style Verification Certificate Card */}
          <div className="certificate-surface border border-[#2E3333] rounded-2xl p-6 min-w-[235px] shrink-0 space-y-4">
            <div className="flex items-start justify-between gap-5">
              <div>
                <div className="font-mono text-[9px] uppercase tracking-[0.14em] text-[#9A9891]">
                  COMPOSITE
                </div>
                {score !== null ? (
                  <div className="text-6xl display-numeral text-[#F5F3EF] mt-1.5">
                    {score}
                    <span className="text-2xl text-[#9A9891]">/100</span>
                  </div>
                ) : (
                  <div className="text-2xl font-editorial italic text-[#9A9891] py-2">
                    Not scored
                  </div>
                )}
              </div>

              <div className="w-12 h-12 rounded-full border border-[#F5F3EF]/35 p-1 bg-[#050606] shrink-0">
                <div className="w-full h-full rounded-full border border-dashed border-[#F5F3EF]/25 p-0.5">
                  <div className="w-full h-full rounded-full iridescent-orb flex items-center justify-center">
                    <Check className="w-4 h-4 text-[#050606]" strokeWidth={2.2} />
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-[#1F2222] font-mono text-[10px] uppercase tracking-[0.1em] text-[#C8FF00] font-semibold">
              {overallScoreVerified
                ? "Server-verified · HMAC"
                : overallScoreVerified === false
                ? "Signature unverified"
                : "Scored by Gemini"}
            </div>
          </div>
        </div>

        {/* Right: Session Overview Ledger */}
        <div className="lg:col-span-4 p-8 sm:p-11 space-y-4">
          <div className="flex items-center justify-between">
            <span className="index-label">N° 02 — SESSION OVERVIEW</span>
            <span className="font-mono text-[10px] uppercase tracking-[0.08em] px-2.5 py-0.5 rounded-full bg-[#C8FF00]/12 text-[#C8FF00] border border-[#C8FF00]/40 font-semibold">
              {interview.status === "completed" ? "Completed" : "Pending"}
            </span>
          </div>

          <div className="divide-y divide-[#1F2222] border-t border-[#1F2222] text-xs">
            <div className="py-3 flex justify-between items-center">
              <span className="text-[#CBC8C1]">Questions Answered</span>
              <span className="font-mono font-semibold text-[#F5F3EF] tabular-nums">
                {answeredCount} / {mergedItems.length}
              </span>
            </div>
            <div className="py-3 flex justify-between items-center">
              <span className="text-[#CBC8C1]">Rubric Version</span>
              <span className="font-mono font-semibold text-[#F5F3EF]">
                {v2Evals.length > 0 ? "v2 (5-Dimension)" : "Legacy v1"}
              </span>
            </div>
            {jdCoverage && (
              <div className="py-3 space-y-1.5">
                <div className="flex justify-between items-center">
                  <span className="text-[#CBC8C1] inline-flex items-center gap-1.5">
                    <FileSearch className="w-3.5 h-3.5 text-[#C8FF00]" />
                    JD Keyword Coverage
                  </span>
                  <span className="font-mono font-semibold text-[#F5F3EF] tabular-nums">
                    {jdCoverage.coveragePct}% ({jdCoverage.matched.length}/
                    {jdCoverage.totalKeywords})
                  </span>
                </div>
                {jdCoverage.missing.length > 0 && (
                  <p className="text-[11px] text-[#9A9891]">
                    Missed terms: {jdCoverage.missing.slice(0, 5).join(", ")}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Accessible Report Tabs */}
      <div
        role="tablist"
        aria-label="Report sections"
        className="px-8 sm:px-11 py-4 border-b border-[#1F2222] flex flex-wrap items-center gap-2.5 bg-[#0A0B0B] no-print"
      >
        <button
          type="button"
          role="tab"
          id="report-tab-analysis"
          aria-selected={activeTab === "analysis"}
          aria-controls="report-panel-analysis"
          tabIndex={activeTab === "analysis" ? 0 : -1}
          onClick={() => setActiveTab("analysis")}
          onKeyDown={handleTabKeyDown}
          className={`px-4 py-2 rounded-full text-xs font-medium transition-colors inline-flex items-center gap-2 cursor-pointer ${
            activeTab === "analysis"
              ? "bg-[#C8FF00] text-[#050606] font-semibold"
              : "bg-[#0E1010] border border-[#2E3333] text-[#CBC8C1] hover:text-[#F5F3EF]"
          }`}
        >
          <BrainCircuit className="w-3.5 h-3.5" />
          Scorecards &amp; Delivery
        </button>

        <button
          type="button"
          role="tab"
          id="report-tab-study"
          aria-selected={activeTab === "study-plan"}
          aria-controls="report-panel-study"
          tabIndex={activeTab === "study-plan" ? 0 : -1}
          onClick={() => setActiveTab("study-plan")}
          onKeyDown={handleTabKeyDown}
          className={`px-4 py-2 rounded-full text-xs font-medium transition-colors inline-flex items-center gap-2 cursor-pointer ${
            activeTab === "study-plan"
              ? "bg-[#C8FF00] text-[#050606] font-semibold"
              : "bg-[#0E1010] border border-[#2E3333] text-[#CBC8C1] hover:text-[#F5F3EF]"
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          Personalised Study Plan
        </button>
      </div>

      {activeTab === "analysis" ? (
        <div
          id="report-panel-analysis"
          role="tabpanel"
          aria-labelledby="report-tab-analysis"
        >
          {/* Strengths & Refinements */}
          <section className="grid grid-cols-1 lg:grid-cols-2 border-b border-[#1F2222]">
            <div className="p-8 sm:p-11 lg:border-r border-b lg:border-b-0 border-[#1F2222] space-y-5">
              <div className="space-y-1">
                <div className="index-label">N° 03 — DEMONSTRATED STRENGTHS</div>
                <h3 className="text-2xl sm:text-3xl font-editorial text-[#F5F3EF] flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-[#C8FF00]" />
                  Key Highlights
                </h3>
              </div>

              <div className="space-y-3">
                {strengths.length > 0 ? (
                  strengths.slice(0, 5).map((str, i) => (
                    <div
                      key={i}
                      className="p-4 rounded-xl bg-[#0E1010] border border-[#1F2222] text-xs sm:text-sm text-[#F5F3EF] flex items-start gap-3 leading-relaxed"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#C8FF00] mt-2 shrink-0" />
                      <span>{str}</span>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-[#9A9891] italic">No evaluated answers yet.</p>
                )}
              </div>
            </div>

            <div className="p-8 sm:p-11 space-y-5">
              <div className="space-y-1">
                <div className="index-label">N° 04 — AREAS FOR REFINEMENT</div>
                <h3 className="text-2xl sm:text-3xl font-editorial text-[#F5F3EF] flex items-center gap-2">
                  <AlertCircle className="w-5 h-5 text-[#F5F3EF]" />
                  Specific Gaps Noted
                </h3>
              </div>

              <div className="space-y-3">
                {weaknesses.length > 0 ? (
                  weaknesses.slice(0, 5).map((weak, i) => (
                    <div
                      key={i}
                      className="p-4 rounded-xl bg-[#0E1010] border border-[#1F2222] text-xs sm:text-sm text-[#F5F3EF] flex items-start gap-3 leading-relaxed"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#F5F3EF] mt-2 shrink-0" />
                      <span>{weak}</span>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-[#9A9891] italic">No evaluated answers yet.</p>
                )}
              </div>
            </div>
          </section>

          {/* Real 5-Dimension Rubric Radar (v2) */}
          <section className="p-8 sm:p-11 border-b border-[#1F2222]">
            {radarData ? (
              <div className="space-y-6">
                <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                  <div className="space-y-1">
                    <div className="index-label">N° 05 — RUBRIC DIMENSIONS</div>
                    <h3 className="text-2xl sm:text-3xl font-editorial text-[#F5F3EF]">
                      5-Dimension Rubric Breakdown
                    </h3>
                    <p className="text-xs text-[#CBC8C1]">
                      Averaged directly from server-weighted Gemini rubric evaluations across your
                      answers.
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2 text-[11px] font-mono tabular-nums">
                    {radarData.map((d) => (
                      <span
                        key={d.subject}
                        className="px-3 py-1 rounded-full bg-[#0E1010] border border-[#2E3333] text-[#CBC8C1]"
                      >
                        {d.subject}: <strong className="text-[#F5F3EF]">{d.A}%</strong>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="h-[320px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <RadarChart cx="50%" cy="50%" outerRadius="74%" data={radarData}>
                      <PolarGrid stroke="#2E3333" />
                      <PolarAngleAxis
                        dataKey="subject"
                        tick={{
                          fill: "#CBC8C1",
                          fontSize: 11,
                          fontFamily: "JetBrains Mono, monospace",
                        }}
                      />
                      <Radar
                        name="Rubric"
                        dataKey="A"
                        stroke="#C8FF00"
                        strokeWidth={2}
                        fill="#C8FF00"
                        fillOpacity={0.28}
                      />
                    </RadarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            ) : (
              <div className="p-5 rounded-xl bg-[#0E1010] border border-[#1F2222] text-xs text-[#CBC8C1]">
                This is a legacy v1 scorecard without 5-dimension sub-scores. New sessions
                automatically record Relevance, Technical Accuracy, Structure, Communication, and
                Impact.
              </div>
            )}
          </section>

          {/* Speech Delivery & Optional Camera Analytics */}
          <DeliveryAnalyticsCard
            deliverySamples={deliverySamples}
            cameraSamples={cameraSamples}
            trendPoints={trendPoints}
          />

          {/* Itemized Question Scorecards */}
          <QuestionScorecardList
            items={mergedItems}
            evaluatingQuestionId={evaluatingQuestionId}
            onEvaluateNow={(item) => void handleEvaluateNow(item)}
          />
        </div>
      ) : (
        <div
          id="report-panel-study"
          role="tabpanel"
          aria-labelledby="report-tab-study"
          className="p-8 sm:p-11"
        >
          {studyPlan && <StudyPlanPanel studyPlan={studyPlan} />}
        </div>
      )}
    </div>
  );
}
