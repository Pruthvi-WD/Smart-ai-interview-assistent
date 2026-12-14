import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { db, handleFirestoreError, OperationType } from "@/lib/firebase";
import { deleteInterviewWithAnswers } from "@/lib/userData";
import { collection, query, where, limit, onSnapshot } from "firebase/firestore";
import { Button } from "@/components/ui/button";
import {
  Briefcase,
  Calendar,
  ArrowUpRight,
  Loader2,
  ArrowLeft,
  ShieldCheck,
  Trash2,
  Play,
  Plus,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { motion } from "motion/react";
import { toast } from "sonner";
import type { InterviewRecord } from "@/shared/schemas";

type HistoryRow = InterviewRecord & { id: string };

export default function HistoryPage() {
  const { user, loading: authLoading } = useAuth();
  const [interviews, setInterviews] = useState<HistoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (authLoading) return;

    if (!user) {
      setInterviews([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const path = "interviews";
    const q = query(collection(db, path), where("userId", "==", user.uid), limit(50));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const data: HistoryRow[] = snapshot.docs
          .map((docSnap) => ({
            ...(docSnap.data() as InterviewRecord),
            id: docSnap.id,
          }))
          .sort((a, b) => {
            const aTime = new Date(a.createdAt || 0).getTime();
            const bTime = new Date(b.createdAt || 0).getTime();
            return bTime - aTime;
          });
        setInterviews(data);
        setLoading(false);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, path);
        } catch {
          // Already logged
        }
        setLoading(false);
      }
    );

    return unsubscribe;
  }, [user, authLoading]);

  const handleDeleteRow = async (interviewId: string) => {
    setDeletingId(interviewId);
    try {
      await deleteInterviewWithAnswers(interviewId);
      setInterviews((prev) => prev.filter((item) => item.id !== interviewId));
      setConfirmDeleteId(null);
      toast.success("Interview and all saved answers deleted.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete interview.");
    } finally {
      setDeletingId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4">
        <Loader2 className="w-7 h-7 animate-spin text-[#C8FF00]" />
        <p className="index-label">Loading past interview records</p>
      </div>
    );
  }

  return (
    <div className="bg-[#050606] text-[#F5F3EF] min-h-full">
      {/* Header Band */}
      <div className="p-8 sm:p-11 border-b border-[#1F2222] flex flex-col sm:flex-row justify-between items-start sm:items-end gap-6">
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => navigate("/dashboard")}
            className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.1em] text-[#9A9891] hover:text-[#F5F3EF] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Dashboard
          </button>

          <div className="index-label pt-1">N° 01 — SESSION ARCHIVE</div>
          <h1 className="text-4xl sm:text-5xl font-editorial font-normal tracking-tight text-[#F5F3EF] leading-[0.98]">
            Session <span className="italic">Records</span>
          </h1>
          <p className="text-xs sm:text-sm text-[#CBC8C1] max-w-xl leading-relaxed">
            Review past verified scorecards, resume in-progress interviews, or permanently remove
            saved sessions.
          </p>
        </div>

        <Button
          onClick={() => navigate("/dashboard")}
          className="editorial-btn-primary rounded-full px-6 h-11 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          New Interview
        </Button>
      </div>

      {/* Ledger Body */}
      {interviews.length === 0 ? (
        <div className="p-12 sm:p-20 text-center max-w-lg mx-auto space-y-5">
          <div className="w-14 h-14 rounded-full border border-[#2E3333] bg-[#0E1010] flex items-center justify-center mx-auto text-[#F5F3EF]">
            <Briefcase className="w-6 h-6" strokeWidth={1.6} />
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-editorial italic text-[#F5F3EF]">
              No Sessions Saved Yet
            </h2>
            <p className="text-xs sm:text-sm text-[#CBC8C1] leading-relaxed">
              Select a domain track and difficulty tier on the dashboard to launch your first
              practice interview.
            </p>
          </div>
          <div className="pt-2">
            <Button
              onClick={() => navigate("/dashboard")}
              className="editorial-btn-primary rounded-full px-7 h-11 text-xs font-semibold cursor-pointer"
            >
              Start First Interview
            </Button>
          </div>
        </div>
      ) : (
        <div className="divide-y divide-[#1F2222]">
          {interviews.map((interview, i) => {
            const isPending = interview.status === "pending";
            const isConfirming = confirmDeleteId === interview.id;
            const isDeleting = deletingId === interview.id;

            return (
              <motion.div
                key={interview.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(i * 0.03, 0.24) }}
                className="px-8 sm:px-11 py-7 hover:bg-[#0E1010] transition-colors flex flex-col md:flex-row items-start md:items-center justify-between gap-6"
              >
                <div
                  className="space-y-2 flex-1 min-w-0 cursor-pointer"
                  onClick={() => navigate(`/report/${interview.id}`)}
                >
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono text-[10px] text-[#9A9891] tabular-nums">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <span className="font-editorial text-2xl sm:text-[26px] leading-tight text-[#F5F3EF] hover:text-[#C8FF00] transition-colors">
                      {interview.jobTitle || "Software Engineer"}
                    </span>
                    <span className="font-mono text-[10px] uppercase tracking-[0.08em] px-2.5 py-0.5 rounded-full border border-[#2E3333] bg-[#0E1010] text-[#F5F3EF]">
                      {interview.difficulty || "medium"}
                    </span>
                    {isPending && (
                      <span className="font-mono text-[10px] uppercase tracking-[0.08em] px-2.5 py-0.5 rounded-full border border-[#B5E600] bg-[#C8FF00] text-[#050606] font-semibold">
                        In Progress
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#9A9891]">
                    <span className="font-medium text-[#F5F3EF]">
                      {interview.subject || "Software Engineering & Architecture"}
                    </span>
                    <span className="text-[#2E3333]">·</span>
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums">
                      <Calendar className="w-3.5 h-3.5 text-[#9A9891]" />
                      {new Date(interview.createdAt || Date.now()).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </span>
                    <span className="text-[#2E3333]">·</span>
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#C8FF00] font-medium">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Saved
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3.5 self-end md:self-center shrink-0">
                  <div className="text-right pr-3">
                    <div className="text-4xl display-numeral text-[#F5F3EF]">
                      {typeof interview.overallScore === "number"
                        ? `${interview.overallScore}%`
                        : "—"}
                    </div>
                    <div className="font-mono text-[9px] uppercase tracking-[0.12em] text-[#9A9891] mt-1">
                      {typeof interview.overallScore === "number" ? "Composite" : "Not scored"}
                    </div>
                  </div>

                  {isPending && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => navigate(`/interview/${interview.id}`)}
                      className="rounded-full editorial-btn-primary text-xs font-medium h-9 px-4 cursor-pointer"
                    >
                      <Play className="w-3 h-3 mr-1.5 fill-current" />
                      Resume
                    </Button>
                  )}

                  {isConfirming ? (
                    <div className="flex items-center gap-1.5 bg-[#FF5A4E]/12 border border-[#FF5A4E]/40 rounded-full px-3 py-1">
                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={() => void handleDeleteRow(interview.id)}
                        className="text-xs font-semibold text-[#FF7B72] hover:text-[#F5F3EF] px-1.5 py-0.5 cursor-pointer"
                      >
                        {isDeleting ? "Deleting..." : "Confirm"}
                      </button>
                      <span className="text-[#FF5A4E]/40">|</span>
                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={() => setConfirmDeleteId(null)}
                        className="text-xs font-medium text-[#CBC8C1] hover:text-[#F5F3EF] px-1.5 py-0.5 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-label={`Delete ${interview.jobTitle} interview`}
                      onClick={() => setConfirmDeleteId(interview.id)}
                      className="w-9 h-9 rounded-full border border-transparent hover:border-[#FF5A4E]/40 text-[#9A9891] hover:text-[#FF7B72] hover:bg-[#FF5A4E]/12 flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    aria-label={`Open scorecard for ${interview.jobTitle}`}
                    onClick={() => navigate(`/report/${interview.id}`)}
                    className="w-9 h-9 rounded-full editorial-btn-subtle flex items-center justify-center cursor-pointer"
                  >
                    <ArrowUpRight className="w-4 h-4" />
                  </button>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
}
