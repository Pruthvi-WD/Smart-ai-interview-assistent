import { Button } from "@/components/ui/button";
import {
  AlertTriangle,
  CornerDownRight,
  Loader2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { Evaluation, EvaluationV2, QuestionItem } from "@/shared/schemas";

export interface MergedReportQuestion {
  question: QuestionItem;
  answerText: string;
  evaluation?: Evaluation;
  signature?: string;
  verificationState: "verified" | "tampered" | "legacy" | "unscored";
}

interface QuestionScorecardListProps {
  items: MergedReportQuestion[];
  evaluatingQuestionId: string | null;
  onEvaluateNow: (item: MergedReportQuestion) => void;
}

function isV2Evaluation(ev: Evaluation | undefined): ev is EvaluationV2 {
  return Boolean(ev && ev.rubricVersion === 2 && ev.dimensions);
}

export default function QuestionScorecardList({
  items,
  evaluatingQuestionId,
  onEvaluateNow,
}: QuestionScorecardListProps) {
  if (items.length === 0) return null;

  return (
    <section className="p-8 sm:p-11 space-y-7">
      <div className="space-y-1">
        <div className="index-label">N° 07 — ITEMIZED EVALUATION</div>
        <h3 className="text-2xl sm:text-3xl font-editorial text-[#F5F3EF]">
          Question Scorecards ({items.length})
        </h3>
      </div>

      <div className="space-y-6">
        {items.map((item, idx) => {
          const { question, answerText, evaluation, verificationState } = item;
          const v2 = isV2Evaluation(evaluation) ? evaluation : null;
          const isFollowUp = Boolean(question.parentId);
          const isScoringThis = evaluatingQuestionId === question.id;

          return (
            <div
              key={question.id || idx}
              className={`p-6 sm:p-8 rounded-2xl editorial-card space-y-5 print-break-avoid ${
                isFollowUp ? "ml-4 sm:ml-10 border-l-2 border-l-[#C8FF00]" : ""
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {isFollowUp && <CornerDownRight className="w-4 h-4 text-[#C8FF00]" />}
                  <span className="font-mono text-[10px] uppercase tracking-[0.1em] px-2.5 py-0.5 rounded-full bg-[#C8FF00] text-[#050606] font-semibold">
                    {isFollowUp ? "Follow-up" : `Q${String(idx + 1).padStart(2, "0")}`}
                  </span>
                  <span className="font-mono text-[10px] uppercase px-2.5 py-0.5 rounded-full bg-[#050606] border border-[#2E3333] text-[#F5F3EF]">
                    {question.type}
                  </span>
                  {question.skill && (
                    <span className="font-mono text-[10px] px-2.5 py-0.5 rounded-full bg-[#151818] border border-[#2E3333] text-[#CBC8C1]">
                      {question.skill}
                    </span>
                  )}
                  {verificationState === "verified" && (
                    <span className="px-2.5 py-0.5 rounded-full bg-[#C8FF00]/12 text-[#C8FF00] border border-[#C8FF00]/40 text-[10px] font-mono font-semibold inline-flex items-center gap-1">
                      <ShieldCheck className="w-3 h-3" />
                      Server-verified
                    </span>
                  )}
                  {verificationState === "tampered" && (
                    <span className="px-2.5 py-0.5 rounded-full bg-[#FF5A4E]/12 text-[#FF7B72] border border-[#FF5A4E]/40 text-[10px] font-mono inline-flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" />
                      Signature mismatch
                    </span>
                  )}
                </div>

                {typeof evaluation?.score === "number" ? (
                  <div className="flex items-baseline gap-2">
                    <span className="text-[10px] uppercase font-mono text-[#9A9891]">
                      {v2 ? "Weighted" : "Score"}
                    </span>
                    <span className="text-4xl display-numeral text-[#F5F3EF]">
                      {evaluation.score}%
                    </span>
                  </div>
                ) : (
                  answerText.trim().length > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={isScoringThis}
                      onClick={() => onEvaluateNow(item)}
                      className="editorial-btn-primary rounded-full h-8 px-4 text-xs font-medium no-print cursor-pointer"
                    >
                      {isScoringThis ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                          Evaluating...
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3.5 h-3.5 mr-1.5" />
                          Evaluate now
                        </>
                      )}
                    </Button>
                  )
                )}
              </div>

              <h4 className="font-editorial text-xl sm:text-2xl text-[#F5F3EF] leading-snug">
                {question.text}
              </h4>

              {/* 5-Dimension Rubric Breakdown */}
              {v2 && (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  {[
                    { label: "Relevance", val: v2.dimensions.relevance },
                    { label: "Accuracy", val: v2.dimensions.technicalAccuracy },
                    { label: "Structure", val: v2.dimensions.structure },
                    { label: "Communication", val: v2.dimensions.communication },
                    { label: "Impact", val: v2.dimensions.impact },
                  ].map((dim) => (
                    <div
                      key={dim.label}
                      className="p-3.5 rounded-xl bg-[#050606] border border-[#1F2222] text-center"
                    >
                      <div className="text-[9px] font-mono uppercase tracking-[0.1em] text-[#9A9891]">
                        {dim.label}
                      </div>
                      <div className="text-2xl display-numeral text-[#F5F3EF] mt-1">
                        {dim.val}%
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {answerText ? (
                <div className="p-4 rounded-xl bg-[#050606] border border-[#1F2222] text-xs sm:text-sm text-[#F5F3EF] leading-relaxed">
                  <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#9A9891] block mb-1.5">
                    Your Recorded Transcript
                  </span>
                  <span className="italic">&ldquo;{answerText}&rdquo;</span>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-[#050606] border border-[#1F2222] text-xs text-[#9A9891]">
                  No answer recorded for this question.
                </div>
              )}

              {evaluation?.feedback && (
                <div className="text-xs sm:text-sm text-[#CBC8C1] leading-relaxed">
                  <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#9A9891] block mb-1">
                    Evaluator Feedback
                  </span>
                  {evaluation.feedback}
                </div>
              )}

              {/* Model Answer Outline & Improved Version */}
              {v2 && (v2.modelAnswerOutline.length > 0 || v2.improvedAnswer) && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-1">
                  {v2.modelAnswerOutline.length > 0 && (
                    <div className="p-5 rounded-xl bg-[#050606] border border-[#1F2222] space-y-2.5">
                      <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#F5F3EF] font-semibold">
                        Model Answer Outline
                      </div>
                      <ul className="text-xs text-[#CBC8C1] list-disc pl-4 space-y-1.5 leading-relaxed">
                        {v2.modelAnswerOutline.map((bullet, bIdx) => (
                          <li key={bIdx}>{bullet}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {v2.improvedAnswer && (
                    <div className="p-5 rounded-xl bg-[#C8FF00]/10 border border-[#C8FF00]/40 space-y-2.5">
                      <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#C8FF00] font-semibold">
                        Improved Version of Your Answer
                      </div>
                      <p className="text-xs text-[#F5F3EF] leading-relaxed whitespace-pre-line">
                        {v2.improvedAnswer}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {typeof evaluation?.starMethodCheck === "boolean" && (
                <div className="flex items-center gap-2 text-xs pt-1">
                  <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#9A9891]">
                    STAR Structure:
                  </span>
                  {evaluation.starMethodCheck ? (
                    <span className="px-2.5 py-0.5 rounded-full bg-[#C8FF00]/12 text-[#C8FF00] border border-[#C8FF00]/40 font-mono text-[10px] font-semibold">
                      Used STAR Structure
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 rounded-full bg-[#F5F3EF]/10 text-[#F5F3EF] border border-[#F5F3EF]/30 font-mono text-[10px]">
                      Needs Clearer STAR Structure
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
