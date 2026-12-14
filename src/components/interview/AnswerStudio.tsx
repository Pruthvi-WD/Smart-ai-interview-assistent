import { type KeyboardEvent } from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Activity,
  CheckSquare,
  Edit3,
  FileText,
  Mic,
  ShieldCheck,
  Trash2,
} from "lucide-react";

interface AnswerStudioProps {
  activeTab: "transcript" | "notes";
  onChangeTab: (tab: "transcript" | "notes") => void;
  isManualEditMode: boolean;
  onToggleManualEdit: (nextEditMode: boolean) => void;
  textOnlyMode: boolean;
  transcript: string;
  confirmedTranscript?: string;
  interimTranscript?: string;
  isFinalizing?: boolean;
  onChangeTranscript: (nextValue: string) => void;
  onClearAnswer: () => void;
  isAiSpeaking: boolean;
  evaluatedCount: number;
  totalQuestions: number;
  subject: string;
}

export default function AnswerStudio({
  activeTab,
  onChangeTab,
  isManualEditMode,
  onToggleManualEdit,
  textOnlyMode,
  transcript,
  confirmedTranscript,
  interimTranscript,
  isFinalizing = false,
  onChangeTranscript,
  onClearAnswer,
  isAiSpeaking,
  evaluatedCount,
  totalQuestions,
  subject,
}: AnswerStudioProps) {
  const showEditor = textOnlyMode || isManualEditMode;
  const wordCount = transcript.trim() ? transcript.trim().split(/\s+/).filter(Boolean).length : 0;

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      onChangeTab(activeTab === "transcript" ? "notes" : "transcript");
    }
  };

  return (
    <div className="editorial-card rounded-2xl h-[420px] flex flex-col overflow-hidden">
      <div className="px-4 py-3 border-b border-[#1F2222] flex flex-wrap items-center justify-between gap-2 bg-[#0A0B0B]">
        <div role="tablist" aria-label="Answer studio panels" className="flex items-center gap-1.5">
          <button
            type="button"
            role="tab"
            id="tab-answer"
            aria-selected={activeTab === "transcript"}
            aria-controls="panel-answer"
            tabIndex={activeTab === "transcript" ? 0 : -1}
            onClick={() => onChangeTab("transcript")}
            onKeyDown={handleTabKeyDown}
            className={`text-[11px] font-mono px-3 py-1.5 rounded-full transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === "transcript"
                ? "bg-[#C8FF00] text-[#050606] font-semibold"
                : "text-[#CBC8C1] hover:text-[#F5F3EF] hover:bg-[#151818]"
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            Recorded Answer
          </button>
          <button
            type="button"
            role="tab"
            id="tab-notes"
            aria-selected={activeTab === "notes"}
            aria-controls="panel-notes"
            tabIndex={activeTab === "notes" ? 0 : -1}
            onClick={() => onChangeTab("notes")}
            onKeyDown={handleTabKeyDown}
            className={`text-[11px] font-mono px-3 py-1.5 rounded-full transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === "notes"
                ? "bg-[#C8FF00] text-[#050606] font-semibold"
                : "text-[#CBC8C1] hover:text-[#F5F3EF] hover:bg-[#151818]"
            }`}
          >
            <CheckSquare className="w-3.5 h-3.5" />
            Privacy &amp; Notes
          </button>
        </div>

        {activeTab === "transcript" && (
          <div className="flex items-center gap-1.5">
            {!textOnlyMode && (
              <button
                type="button"
                onClick={() => onToggleManualEdit(!isManualEditMode)}
                className="editorial-btn-subtle h-8 px-3 rounded-full text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                title={isManualEditMode ? "Switch to Speech View" : "Edit Answer Manually"}
              >
                <Edit3 className="w-3 h-3" />
                {isManualEditMode ? "Voice View" : "Edit"}
              </button>
            )}

            <button
              type="button"
              onClick={onClearAnswer}
              disabled={!transcript && !showEditor}
              className="h-8 px-3 rounded-full text-[11px] font-mono border border-[#FF5A4E]/40 bg-[#FF5A4E]/12 text-[#FF7B72] hover:bg-[#FF5A4E]/20 disabled:opacity-40 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Clear everything recorded"
            >
              <Trash2 className="w-3 h-3" />
              Clear
            </button>
          </div>
        )}
      </div>

      <ScrollArea className="flex-grow p-6">
        {activeTab === "transcript" ? (
          <div id="panel-answer" role="tabpanel" aria-labelledby="tab-answer">
            {showEditor ? (
              <div className="space-y-3">
                <label htmlFor="manual-answer-input" className="sr-only">
                  Your interview answer
                </label>
                <textarea
                  id="manual-answer-input"
                  rows={10}
                  maxLength={5000}
                  value={transcript}
                  onChange={(e) => onChangeTranscript(e.target.value)}
                  placeholder="Type or edit your answer here..."
                  className="w-full bg-[#050606] border border-[#2E3333] rounded-xl p-4 text-sm text-[#F5F3EF] placeholder:text-[#6E6D68] focus:outline-none focus:border-[#C8FF00] resize-none leading-relaxed"
                />
                <div className="flex justify-between items-center text-[11px] font-mono text-[#9A9891] px-1 tabular-nums">
                  <span>
                    {textOnlyMode
                      ? "Text-only mode enabled"
                      : "Manual editing active (mic paused)"}
                  </span>
                  <span>
                    {wordCount} words ({transcript.length}/5000)
                  </span>
                </div>
              </div>
            ) : transcript ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between text-[11px] pb-2.5 border-b border-[#1F2222]">
                  <span className="font-mono font-medium text-[#C8FF00] inline-flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5" />
                    {isFinalizing ? "Verifying Audio Accuracy..." : "Live Speech Capture"}
                  </span>
                  <span className="font-mono text-[#9A9891] tabular-nums">
                    {wordCount} words · {transcript.length} chars
                  </span>
                </div>
                <p className="text-base leading-relaxed text-[#F5F3EF] font-editorial italic">
                  &ldquo;
                  {interimTranscript ? (
                    <>
                      <span>{confirmedTranscript}</span>
                      {confirmedTranscript ? " " : ""}
                      <span className="text-[#C8FF00]/85">{interimTranscript}</span>
                    </>
                  ) : (
                    transcript
                  )}
                  &rdquo;
                </p>
              </div>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center py-14 space-y-3.5">
                <div className="w-12 h-12 rounded-full bg-[#050606] border border-[#2E3333] flex items-center justify-center text-[#F5F3EF]">
                  <Mic className="w-5 h-5" />
                </div>
                <div className="space-y-1 max-w-xs">
                  <p className="text-base font-editorial text-[#F5F3EF]">No speech recorded yet</p>
                  <p className="text-xs text-[#CBC8C1] leading-relaxed">
                    {isAiSpeaking
                      ? "Question is currently being read aloud..."
                      : "Speak clearly into your microphone, or click Edit to type your answer."}
                  </p>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div
            id="panel-notes"
            role="tabpanel"
            aria-labelledby="tab-notes"
            className="space-y-4 text-xs"
          >
            <div className="p-4 rounded-xl bg-[#050606] border border-[#1F2222] space-y-2">
              <div className="font-semibold text-[#F5F3EF] flex items-center gap-2">
                <CheckSquare className="w-4 h-4 text-[#C8FF00]" />
                Background Evaluation Progress
              </div>
              <p className="text-[#CBC8C1] leading-relaxed">
                Scored {evaluatedCount} of {totalQuestions} questions for {subject}. Answers are
                evaluated asynchronously while you continue, and a Personalised Study Plan is
                generated once you finish.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[#050606] border border-[#1F2222] space-y-2">
              <div className="font-semibold text-[#F5F3EF] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#C8FF00]" />
                How Your Data Is Handled
              </div>
              <ul className="text-[#CBC8C1] leading-relaxed space-y-1.5 list-disc pl-4">
                <li>
                  Camera video never leaves your browser. Optional face-in-frame metrics run locally
                  in your browser and no video or images are stored.
                </li>
                <li>
                  Microphone audio is streamed securely to the app server for low-latency Google
                  Gemini live transcription and full-audio accuracy verification; raw audio is never
                  stored.
                </li>
                <li>
                  Your written answers are sent to our server and evaluated with Google Gemini.
                </li>
              </ul>
            </div>
          </div>
        )}
      </ScrollArea>
    </div>
  );
}
