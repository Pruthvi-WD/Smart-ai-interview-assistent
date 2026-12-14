import { Button } from "@/components/ui/button";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  Check,
} from "lucide-react";
import type { AnswerStatus, QuestionItem } from "@/shared/schemas";

interface ScoringScreenProps {
  questions: QuestionItem[];
  answerStatuses: Record<string, AnswerStatus>;
  failedErrors: Record<string, string>;
  completing: boolean;
  completeError: string | null;
  onRetryQuestion: (questionId: string) => void;
  onRetryFinalize: () => void;
}

export default function ScoringScreen({
  questions,
  answerStatuses,
  failedErrors,
  completing,
  completeError,
  onRetryQuestion,
  onRetryFinalize,
}: ScoringScreenProps) {
  const doneCount = questions.filter((q) => answerStatuses[q.id] === "done").length;
  const failedCount = questions.filter((q) => answerStatuses[q.id] === "failed").length;
  const allDone = questions.length > 0 && doneCount === questions.length;
  const pct = questions.length > 0 ? Math.round((doneCount / questions.length) * 100) : 0;

  return (
    <div className="max-w-2xl mx-auto py-8">
      <div className="editorial-card rounded-2xl p-7 sm:p-10 space-y-7">
        <div className="text-center space-y-3">
          <div className="w-14 h-14 rounded-full iridescent-orb flex items-center justify-center mx-auto text-[#050606]">
            {completing || !allDone ? (
              <Loader2 className="w-6 h-6 animate-spin" />
            ) : (
              <Check className="w-6 h-6" strokeWidth={2.2} />
            )}
          </div>
          <div className="index-label">RUBRIC V2 VERIFICATION</div>
          <h1 className="text-3xl font-editorial italic text-[#F5F3EF]">Scoring your answers</h1>
          <p className="text-xs sm:text-sm text-[#CBC8C1] max-w-md mx-auto leading-relaxed">
            {failedCount > 0
              ? `${failedCount} evaluation${failedCount === 1 ? "" : "s"} failed. Retry below to complete your verified scorecard.`
              : allDone
              ? "All answers evaluated. Computing your final server-signed score..."
              : `Completed ${doneCount} of ${questions.length} evaluations in the background.`}
          </p>

          <div className="max-w-sm mx-auto pt-2">
            <div className="h-3 rounded-full border border-[#2E3333] bg-[#050606] p-0.5">
              <div
                className="h-full rounded-full iridescent-bar transition-all duration-300"
                style={{ width: `${Math.max(8, pct)}%` }}
              />
            </div>
          </div>
        </div>

        <div className="divide-y divide-[#1F2222] border-y border-[#1F2222]" aria-live="polite">
          {questions.map((q, idx) => {
            const status = answerStatuses[q.id] || "submitted";
            const errorMsg = failedErrors[q.id];

            return (
              <div
                key={q.id}
                className="py-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2.5">
                    <span className="text-[11px] font-mono text-[#9A9891] tabular-nums">
                      Q{idx + 1}
                    </span>
                    {q.parentId && (
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#050606] border border-[#2E3333] text-[#F5F3EF]">
                        Follow-up
                      </span>
                    )}
                    <span className="text-xs font-medium text-[#F5F3EF] truncate">{q.text}</span>
                  </div>
                  {status === "failed" && errorMsg && (
                    <p className="text-[11px] text-[#FF7B72] mt-1">{errorMsg}</p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {status === "done" && (
                    <span className="px-2.5 py-0.5 rounded-full bg-[#C8FF00]/12 text-[#C8FF00] border border-[#C8FF00]/40 font-mono text-[10px] font-semibold inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      done
                    </span>
                  )}
                  {status === "evaluating" && (
                    <span className="px-2.5 py-0.5 rounded-full bg-[#C8FF00] text-[#050606] border border-[#B5E600] font-mono text-[10px] font-semibold inline-flex items-center gap-1">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      evaluating
                    </span>
                  )}
                  {status === "submitted" && (
                    <span className="px-2.5 py-0.5 rounded-full bg-[#050606] text-[#CBC8C1] border border-[#2E3333] font-mono text-[10px] inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      submitted
                    </span>
                  )}
                  {status === "failed" && (
                    <>
                      <span className="px-2.5 py-0.5 rounded-full bg-[#FF5A4E]/12 text-[#FF7B72] border border-[#FF5A4E]/40 font-mono text-[10px] inline-flex items-center gap-1">
                        <AlertCircle className="w-3 h-3" />
                        failed
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onRetryQuestion(q.id)}
                        className="h-7 px-3 rounded-full text-[11px] font-medium border-[#FF5A4E]/40 text-[#FF7B72] hover:bg-[#FF5A4E]/15 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3 mr-1" />
                        Retry
                      </Button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {completeError && (
          <div className="p-4 rounded-xl bg-[#FF5A4E]/12 border border-[#FF5A4E]/40 text-[#FF7B72] text-xs flex flex-wrap items-center justify-between gap-3">
            <span>{completeError}</span>
            <Button
              type="button"
              size="sm"
              onClick={onRetryFinalize}
              disabled={completing}
              className="editorial-btn-primary rounded-full h-8 px-4 text-xs font-medium cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
              Retry Finalize
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
