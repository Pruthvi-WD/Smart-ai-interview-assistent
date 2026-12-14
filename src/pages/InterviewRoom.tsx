import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Clock,
  FastForward,
  Loader2,
  Mic,
  MicOff,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Timer,
  Video,
  Volume2,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import { signInWithGoogle } from "@/lib/firebase";
import { useSpeechRecognition } from "@/hooks/useSpeechRecognition";
import { useSpeechSynthesis } from "@/hooks/useSpeechSynthesis";
import { useFillerHint } from "@/hooks/useFillerHint";
import { useInterviewSession } from "@/hooks/useInterviewSession";
import CameraPreview from "@/components/interview/CameraPreview";
import DeviceCheckPanel from "@/components/interview/DeviceCheckPanel";
import AnswerStudio from "@/components/interview/AnswerStudio";
import ScoringScreen from "@/components/interview/ScoringScreen";
import {
  DEFAULT_QUESTION_COUNTS,
  DIFFICULTY_TIME_LIMITS,
  INTERVIEW_TRACK_NAMES,
  type DifficultyLevel,
} from "@/shared/tracks";
import type { InterviewSettings, QuestionItem, ResumeSummary } from "@/shared/schemas";

interface InterviewRouteState {
  resumeSummary?: ResumeSummary;
  retryQuestions?: QuestionItem[];
}

function sanitizeDifficulty(raw: string | null): DifficultyLevel {
  if (raw === "easy" || raw === "medium" || raw === "hard") return raw;
  return "medium";
}

function sanitizeSubject(raw: string | null, isCustom: boolean): string {
  const cleaned = (raw || "").trim().slice(0, 120);
  if (isCustom && cleaned.length >= 2) return cleaned;
  if (cleaned && (INTERVIEW_TRACK_NAMES as readonly string[]).includes(cleaned)) {
    return cleaned;
  }
  return INTERVIEW_TRACK_NAMES[0];
}

export default function InterviewRoom() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();

  const routeState = (location.state as InterviewRouteState | null) || null;
  const initialDifficulty = sanitizeDifficulty(searchParams.get("difficulty"));
  const initialIsCustomTrack = searchParams.get("customTrack") === "1";
  const initialSubject = sanitizeSubject(searchParams.get("subject"), initialIsCustomTrack);
  const initialJobTitle = (searchParams.get("title") || "Software Engineer").slice(0, 100);
  const initialJobDesc = (searchParams.get("desc") || "").slice(0, 3000);

  const parsedCount = Number(searchParams.get("count"));
  const initialQuestionCount =
    Number.isInteger(parsedCount) && parsedCount >= 3 && parsedCount <= 8
      ? parsedCount
      : DEFAULT_QUESTION_COUNTS[initialDifficulty];

  const initialSettings = useMemo<InterviewSettings>(
    () => ({
      questionCount: initialQuestionCount,
      timed: searchParams.get("timed") !== "0",
      followUpsEnabled: searchParams.get("followups") !== "0",
      language: searchParams.get("lang") || "en-US",
      textOnlyMode: false,
      cameraAnalysisEnabled: false,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const handleCompleteNavigate = useCallback(
    (interviewId: string) => {
      navigate(`/report/${interviewId}`);
    },
    [navigate]
  );

  const {
    state,
    currentQuestion,
    currentQuestionTimeLimit,
    setPhase,
    updateSettings,
    retryInitialize,
    recordCameraFrame,
    resetCameraAggregator,
    submitCurrentAnswer,
    retryFailedEvaluation,
    finalizeInterview,
  } = useInterviewSession({
    interviewId: id,
    user,
    authLoading,
    initialJobTitle,
    initialJobDescription: initialJobDesc,
    initialSubject,
    initialIsCustomTrack,
    initialDifficulty,
    initialSettings,
    initialResumeSummary: routeState?.resumeSummary,
    retryQuestions: routeState?.retryQuestions,
    onCompleteNavigate: handleCompleteNavigate,
  });

  const [timeLeft, setTimeLeft] = useState(DIFFICULTY_TIME_LIMITS[initialDifficulty]);
  const [timerAnnouncement, setTimerAnnouncement] = useState("");
  const [isTimerRunning, setIsTimerRunning] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [activeTab, setActiveTab] = useState<"transcript" | "notes">("transcript");
  const [isManualEditMode, setIsManualEditMode] = useState(false);
  const [showVoiceMenu, setShowVoiceMenu] = useState(false);

  const speechLang = state.settings.language || "en-US";
  const isTimed = state.settings.timed !== false;
  const textOnlyMode = Boolean(state.settings.textOnlyMode);
  const cameraAnalysisEnabled = Boolean(state.settings.cameraAnalysisEnabled) && !textOnlyMode;

  const handleSpeechError = useCallback((code: string, message: string) => {
    toast.warning(message, { duration: 4500 });
    if (code === "network" || code === "audio-capture" || code === "not-allowed") {
      setIsManualEditMode(true);
    }
  }, []);

  const voiceContextHint = useMemo(() => {
    const parts = [
      state.jobTitle ? `Role: ${state.jobTitle}` : "",
      state.subject ? `Track: ${state.subject}` : "",
      currentQuestion?.text ? `Question: ${currentQuestion.text.slice(0, 260)}` : "",
    ].filter(Boolean);
    return parts.join(". ");
  }, [state.jobTitle, state.subject, currentQuestion?.text]);

  const {
    transcript,
    confirmedTranscript,
    interimTranscript,
    isListening,
    isFinalizing,
    engineMode,
    isSupported: speechSupported,
    startListening,
    stopListening,
    finalizeTranscript,
    clearTranscript,
    setTranscript,
    getDeliveryMetrics,
  } = useSpeechRecognition({
    lang: speechLang,
    contextHint: voiceContextHint,
    onError: handleSpeechError,
  });

  const {
    speak,
    stop: stopAiSpeech,
    isSpeaking: isAiSpeaking,
    voices,
    selectedVoice,
    setSelectedVoice,
  } = useSpeechSynthesis(speechLang);

  const fillerHint = useFillerHint(transcript, isListening && state.phase === "answering");

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const handleNextRef = useRef<() => void>(() => {});
  const signInPromptedRef = useRef(false);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      if (!signInPromptedRef.current) {
        signInPromptedRef.current = true;
        toast.info("Please sign in to start");
        void signInWithGoogle().catch(() => {});
      }
      return;
    }
    signInPromptedRef.current = false;
  }, [authLoading, user]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      stopAiSpeech();
      stopListening();
    };
  }, [stopAiSpeech, stopListening]);

  useEffect(() => {
    if (isTimerRunning && isTimed) {
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => {
        setTimeLeft((prev) => {
          const next = prev - 1;
          if (next === 10 || (next > 0 && next % 30 === 0)) {
            setTimerAnnouncement(`${next} seconds remaining.`);
          }
          if (prev <= 1) {
            if (timerRef.current) clearInterval(timerRef.current);
            setTimerAnnouncement("Time is up. Submitting your answer.");
            setTimeout(() => handleNextRef.current(), 0);
            return 0;
          }
          return next;
        });
      }, 1000);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
    }

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isTimerRunning, isTimed]);

  const startAnsweringCurrent = useCallback(() => {
    setPhase("answering");
    if (isTimed) setIsTimerRunning(true);
    if (!textOnlyMode && speechSupported && !isManualEditMode) {
      startListening();
    }
  }, [setPhase, isTimed, textOnlyMode, speechSupported, isManualEditMode, startListening]);

  const presentQuestion = useCallback(
    (question: QuestionItem, index: number) => {
      setIsTimerRunning(false);
      stopListening();
      clearTranscript();
      resetCameraAggregator();
      setIsManualEditMode(textOnlyMode);

      const limit = question.parentId ? 60 : DIFFICULTY_TIME_LIMITS[state.difficulty];
      setTimeLeft(limit);
      setTimerAnnouncement("");

      if (textOnlyMode) {
        setPhase("answering");
        if (isTimed) setIsTimerRunning(true);
        return;
      }

      setPhase("speaking");
      const prefix = question.parentId ? "Follow-up question." : `Question ${index + 1}.`;
      speak(`${prefix} ${question.text}`, () => {
        toast.info(
          isTimed
            ? "Question read aloud. Your response timer has started."
            : "Question read aloud. Take your time answering.",
          { duration: 2500 }
        );
        startAnsweringCurrent();
      });
    },
    [
      stopListening,
      clearTranscript,
      resetCameraAggregator,
      textOnlyMode,
      state.difficulty,
      setPhase,
      isTimed,
      speak,
      startAnsweringCurrent,
    ]
  );

  const handleBeginOrResume = () => {
    stopAiSpeech();
    if (!currentQuestion) return;
    toast.success(
      state.hasPriorProgress
        ? `Resuming at question ${state.currentIndex + 1} of ${state.questions.length}.`
        : `${state.difficulty.toUpperCase()} tier interview started.`
    );
    presentQuestion(currentQuestion, state.currentIndex);
  };

  const handleSkipSpeech = () => {
    stopAiSpeech();
    toast.info("Ready for your answer.", { duration: 1800 });
    startAnsweringCurrent();
  };

  const handleReplayQuestion = () => {
    if (!currentQuestion) return;
    setIsTimerRunning(false);
    stopListening();
    setPhase("speaking");
    speak(currentQuestion.text, () => {
      startAnsweringCurrent();
    });
  };

  const handleToggleManualEdit = (nextEdit: boolean) => {
    if (nextEdit) {
      stopListening();
    }
    setIsManualEditMode(nextEdit);
  };

  const handleNextQuestion = async () => {
    if (state.phase === "submitting" || state.phase === "scoring" || isFinalizing) return;

    stopAiSpeech();
    setIsTimerRunning(false);

    const finalTranscript = textOnlyMode
      ? transcript
      : await finalizeTranscript(voiceContextHint);

    const deliveryMetrics = getDeliveryMetrics(finalTranscript);
    const { nextIndex, insertedFollowUp } = await submitCurrentAnswer(
      finalTranscript,
      deliveryMetrics
    );

    if (insertedFollowUp && nextIndex !== null) {
      toast.info("Adaptive follow-up question generated (60s).", { duration: 3000 });
      presentQuestion(insertedFollowUp, nextIndex);
      return;
    }

    if (nextIndex !== null) {
      const nextQ = state.questions[nextIndex];
      if (nextQ) {
        presentQuestion(nextQ, nextIndex);
      }
    }
  };

  handleNextRef.current = () => {
    void handleNextQuestion();
  };

  const handleExitInterview = () => {
    stopAiSpeech();
    if (timerRef.current) clearInterval(timerRef.current);
    stopListening();
    navigate("/dashboard");
  };

  const handleTestSpeaker = () => {
    if (isAiSpeaking) {
      stopAiSpeech();
      return;
    }
    speak("Speaker test complete. Your interview audio is ready.");
  };

  if (authLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[65vh] space-y-4">
        <Loader2 className="w-7 h-7 animate-spin text-[#C8FF00]" />
        <p className="index-label">Checking sign-in status</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-lg mx-auto px-6 py-20 text-center">
        <div className="editorial-card rounded-2xl p-9 space-y-5">
          <div className="w-12 h-12 rounded-full border border-[#2E3333] bg-[#050606] flex items-center justify-center mx-auto text-[#F5F3EF]">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="index-label">AUTHENTICATION</div>
          <h1 className="text-3xl font-editorial italic text-[#F5F3EF]">Sign In Required</h1>
          <p className="text-xs sm:text-sm text-[#CBC8C1] leading-relaxed">
            Please sign in with Google to generate questions and save your interview scorecard.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Button
              onClick={() => void signInWithGoogle()}
              className="editorial-btn-primary rounded-full px-7 h-11 text-xs font-semibold cursor-pointer"
            >
              Sign In with Google
            </Button>
            <Button
              variant="outline"
              onClick={() => navigate("/dashboard")}
              className="editorial-btn-subtle rounded-full px-6 h-11 text-xs font-medium cursor-pointer"
            >
              Back to Dashboard
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (state.phase === "loading") {
    if (state.loadError) {
      return (
        <div className="max-w-lg mx-auto px-6 py-20 text-center">
          <div className="editorial-card rounded-2xl p-9 space-y-5">
            <div className="w-12 h-12 rounded-full border border-[#FF5A4E]/40 bg-[#FF5A4E]/12 flex items-center justify-center mx-auto text-[#FF7B72]">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div className="index-label">SESSION ERROR</div>
            <h1 className="text-3xl font-editorial italic text-[#F5F3EF]">
              Could Not Load Session
            </h1>
            <p className="text-xs sm:text-sm text-[#CBC8C1] leading-relaxed">{state.loadError}</p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <Button
                onClick={retryInitialize}
                className="editorial-btn-primary rounded-full px-7 h-11 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry
              </Button>
              <Button
                variant="outline"
                onClick={() => navigate("/dashboard")}
                className="editorial-btn-subtle rounded-full px-6 h-11 text-xs font-medium cursor-pointer"
              >
                Back to Dashboard
              </Button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="flex flex-col items-center justify-center min-h-[65vh] space-y-6 px-6 text-center">
        <div className="w-16 h-16 rounded-full iridescent-orb flex items-center justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#050606]" />
        </div>
        <div className="space-y-2 max-w-md">
          <div className="index-label">PREPARING SESSION</div>
          <p className="text-3xl font-editorial text-[#F5F3EF]">
            Calibrating <span className="italic">{state.difficulty}</span> Interview
          </p>
          <p className="text-xs font-mono text-[#C8FF00] font-medium">{state.subject}</p>
          <p className="text-xs text-[#CBC8C1]">
            Checking saved progress or generating calibrated role questions...
          </p>
        </div>
      </div>
    );
  }

  if (state.phase === "scoring" || state.phase === "done") {
    return (
      <div className="p-6 sm:p-10">
        <ScoringScreen
          questions={state.questions}
          answerStatuses={state.answerStatuses}
          failedErrors={state.failedErrors}
          completing={state.completing}
          completeError={state.completeError}
          onRetryQuestion={retryFailedEvaluation}
          onRetryFinalize={() => void finalizeInterview()}
        />
      </div>
    );
  }

  const timerPercentage =
    currentQuestionTimeLimit > 0 ? (timeLeft / currentQuestionTimeLimit) * 100 : 0;
  const isTimeCritical = isTimed && timeLeft <= 20;
  const evaluatedCount = Object.values(state.answerStatuses).filter((s) => s === "done").length;

  return (
    <div className="bg-[#050606] text-[#F5F3EF]">
      {/* Screen-reader polite timer announcements */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {timerAnnouncement}
      </div>

      {/* Top Session Control Strip */}
      <div className="px-7 sm:px-11 py-4 border-b border-[#1F2222] flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setShowExitConfirm(true)}
          className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.1em] text-[#9A9891] hover:text-[#F5F3EF] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Exit Studio
        </button>

        <div className="flex flex-wrap items-center gap-2.5">
          {state.phase !== "intro" && (
            <div
              className="hidden md:flex items-center gap-1.5"
              aria-label="Question evaluation status"
            >
              {state.questions.map((q, idx) => {
                const st = state.answerStatuses[q.id];
                const isCurrent = idx === state.currentIndex;
                return (
                  <span
                    key={q.id}
                    title={`Q${idx + 1}: ${st || (isCurrent ? "active" : "upcoming")}`}
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono border tabular-nums ${
                      st === "done"
                        ? "bg-[#C8FF00]/12 text-[#C8FF00] border-[#C8FF00]/40 font-semibold"
                        : st === "evaluating"
                        ? "bg-[#F5F3EF] text-[#050606] border-[#F5F3EF]"
                        : st === "failed"
                        ? "bg-[#FF5A4E]/12 text-[#FF7B72] border-[#FF5A4E]/40"
                        : isCurrent
                        ? "bg-[#C8FF00] text-[#050606] border-[#B5E600] font-semibold"
                        : "bg-[#0E1010] text-[#9A9891] border-[#2E3333]"
                    }`}
                  >
                    Q{idx + 1}
                    {st === "evaluating" ? "…" : st === "done" ? "✓" : st === "failed" ? "!" : ""}
                  </span>
                );
              })}
            </div>
          )}

          {!textOnlyMode && voices.length > 0 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowVoiceMenu((v) => !v)}
                aria-expanded={showVoiceMenu}
                aria-label="Choose interviewer voice"
                className="editorial-btn-subtle rounded-full h-8 px-3 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Voice
              </button>
              {showVoiceMenu && (
                <div className="absolute right-0 mt-1.5 w-64 max-h-56 overflow-y-auto rounded-xl editorial-card shadow-xl p-1.5 z-40">
                  {voices.slice(0, 25).map((voice) => (
                    <button
                      key={`${voice.name}-${voice.lang}`}
                      type="button"
                      onClick={() => {
                        setSelectedVoice(voice);
                        setShowVoiceMenu(false);
                        toast.success(`Voice switched to ${voice.name}`);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                        selectedVoice?.name === voice.name
                          ? "bg-[#C8FF00] text-[#050606] font-semibold"
                          : "text-[#F5F3EF] hover:bg-[#151818]"
                      }`}
                    >
                      <div className="truncate">{voice.name}</div>
                      <div
                        className={`text-[10px] font-mono ${
                          selectedVoice?.name === voice.name
                            ? "text-[#050606]/75"
                            : "text-[#9A9891]"
                        }`}
                      >
                        {voice.lang}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <span className="text-[11px] font-mono text-[#CBC8C1] hidden lg:inline-block">
            {state.subject}
          </span>
          <span className="font-mono text-[10px] uppercase tracking-[0.1em] px-2.5 py-1 rounded-full border border-[#2E3333] bg-[#0E1010] text-[#F5F3EF] font-medium">
            {state.difficulty} Tier
          </span>
        </div>
      </div>

      {/* Exit Confirmation Modal */}
      <AnimatePresence>
        {showExitConfirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#000000]/75 backdrop-blur-xs p-4">
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              role="dialog"
              aria-modal="true"
              aria-labelledby="exit-dialog-title"
              className="editorial-card p-7 sm:p-8 rounded-2xl max-w-md w-full shadow-2xl space-y-5"
            >
              <div className="space-y-1">
                <div className="index-label">CONFIRM EXIT</div>
                <div
                  id="exit-dialog-title"
                  className="text-2xl font-editorial italic text-[#F5F3EF]"
                >
                  Leave Active Interview Session?
                </div>
              </div>
              <p className="text-xs sm:text-sm text-[#CBC8C1] leading-relaxed">
                Your submitted answers are saved in Firestore and you can resume this session from
                Session Records at any time.
              </p>
              <div className="flex justify-end gap-2.5 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowExitConfirm(false)}
                  className="editorial-btn-subtle rounded-full px-5 h-10 text-xs font-medium cursor-pointer"
                >
                  Stay in Session
                </Button>
                <Button
                  type="button"
                  onClick={handleExitInterview}
                  className="rounded-full px-5 h-10 text-xs font-semibold bg-[#D93829] text-[#F5F3EF] hover:bg-[#B82D20] cursor-pointer"
                >
                  Exit to Dashboard
                </Button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* INTRO + PRE-INTERVIEW DEVICE CHECK */}
      {state.phase === "intro" ? (
        <div className="p-8 sm:p-14 max-w-3xl mx-auto space-y-9">
          <div className="text-center space-y-4">
            <div className="w-12 h-12 rounded-full border border-[#2E3333] bg-[#0E1010] flex items-center justify-center mx-auto text-[#C8FF00]">
              <Video className="w-5 h-5" strokeWidth={1.75} />
            </div>

            <div className="index-label">PRE-INTERVIEW CHECKLIST</div>

            <h1 className="text-4xl sm:text-5xl font-editorial text-[#F5F3EF] tracking-tight leading-[1.02]">
              {state.hasPriorProgress
                ? `Resume Your ${state.jobTitle} Interview`
                : `Ready for your ${state.jobTitle} Evaluation?`}
            </h1>

            <p className="text-xs sm:text-sm text-[#CBC8C1] max-w-lg mx-auto leading-relaxed">
              <span className="font-semibold text-[#F5F3EF]">{state.subject}</span> ·{" "}
              <span className="uppercase font-mono">{state.difficulty}</span> ·{" "}
              <span className="font-mono tabular-nums">{state.questions.length} Questions</span> ·{" "}
              <span className="font-mono tabular-nums">
                {isTimed ? `${DIFFICULTY_TIME_LIMITS[state.difficulty]}s / Q` : "Untimed"}
              </span>
            </p>
          </div>

          <DeviceCheckPanel
            speechSupported={speechSupported}
            cameraAnalysisEnabled={cameraAnalysisEnabled}
            onToggleCameraAnalysis={(enabled) =>
              updateSettings({ cameraAnalysisEnabled: enabled })
            }
            textOnlyMode={textOnlyMode}
            onToggleTextOnlyMode={(enabled) =>
              updateSettings({
                textOnlyMode: enabled,
                ...(enabled ? { cameraAnalysisEnabled: false } : {}),
              })
            }
            voices={voices}
            selectedVoice={selectedVoice}
            onSelectVoice={setSelectedVoice}
            onTestSpeaker={handleTestSpeaker}
            isTestingSpeaker={isAiSpeaking}
          />

          <div className="flex justify-center pt-2">
            <Button
              type="button"
              onClick={handleBeginOrResume}
              className="editorial-btn-primary px-9 h-13 text-sm font-semibold rounded-full inline-flex items-center gap-2.5 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>
                {state.hasPriorProgress
                  ? `Resume Interview (Q${state.currentIndex + 1} of ${state.questions.length})`
                  : `Begin ${state.difficulty.toUpperCase()} Interview`}
              </span>
            </Button>
          </div>
        </div>
      ) : (
        /* ACTIVE INTERVIEW ROOM — Clean Hairline Two-Column Layout */
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Left Column: Camera Preview + Audio & Timer Controls */}
          <div className="lg:col-span-7 p-7 sm:p-10 lg:border-r border-b lg:border-b-0 border-[#1F2222] space-y-7">
            {!textOnlyMode ? (
              <CameraPreview
                isListening={isListening}
                analysisEnabled={cameraAnalysisEnabled}
                onFrameMetrics={recordCameraFrame}
              />
            ) : (
              <div className="editorial-card rounded-2xl p-6 flex items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="index-label">TEXT-ONLY MODE</div>
                  <div className="text-lg font-editorial text-[#F5F3EF]">
                    Camera &amp; Microphone Disabled
                  </div>
                  <p className="text-xs text-[#CBC8C1]">
                    Type your responses directly in the Answer Studio panel.
                  </p>
                </div>
                <span className="font-mono text-[10px] uppercase tracking-[0.1em] px-3 py-1 rounded-full bg-[#050606] border border-[#2E3333] text-[#F5F3EF]">
                  No Media
                </span>
              </div>
            )}

            {/* Audio & Timer Control Panel */}
            <div className="editorial-card rounded-2xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                {!textOnlyMode ? (
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      aria-label={isListening ? "Pause microphone" : "Start microphone"}
                      disabled={isAiSpeaking || !speechSupported}
                      onClick={() => {
                        if (isListening) {
                          stopListening();
                        } else {
                          setIsManualEditMode(false);
                          startListening();
                        }
                      }}
                      className={`w-13 h-13 rounded-full flex items-center justify-center transition-all cursor-pointer disabled:opacity-40 ${
                        isListening
                          ? "bg-[#D93829] text-[#F5F3EF] ring-4 ring-[#FF5A4E]/25"
                          : "bg-[#C8FF00] text-[#050606] hover:bg-[#D6FF3D]"
                      }`}
                    >
                      {isListening ? (
                        <Mic className="w-5 h-5 motion-safe:animate-pulse" />
                      ) : (
                        <MicOff className="w-5 h-5" />
                      )}
                    </button>

                    <div>
                      <div className="text-xs font-mono uppercase tracking-[0.08em] font-semibold">
                        {isAiSpeaking ? (
                          <span className="text-[#C8FF00] inline-flex items-center gap-1.5">
                            <Volume2 className="w-3.5 h-3.5" />
                            Reading Question Aloud
                          </span>
                        ) : isFinalizing ? (
                          <span className="text-[#C8FF00] inline-flex items-center gap-1.5">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Verifying Full Audio...
                          </span>
                        ) : isListening ? (
                          <span className="text-[#C8FF00] inline-flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-[#C8FF00] motion-safe:animate-ping" />
                            {engineMode === "connecting"
                              ? "Connecting Mic..."
                              : `Live Capture (${speechLang})`}
                          </span>
                        ) : (
                          <span className="text-[#9A9891]">Microphone Paused</span>
                        )}
                      </div>
                      <div className="text-xs text-[#CBC8C1] mt-1">
                        {isAiSpeaking
                          ? "Timer starts once question playback completes."
                          : isFinalizing
                          ? "Checking every spoken word against the full recording."
                          : isListening
                          ? "Speak naturally — live streaming + full-audio accuracy verification active."
                          : "Resume the microphone or click Edit to type your answer."}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="text-xs font-mono text-[#CBC8C1] inline-flex items-center gap-2">
                    <Clock className="w-4 h-4 text-[#C8FF00]" />
                    {isTimed ? "Timed text response" : "Untimed text response"}
                  </div>
                )}

                <div className="flex items-center gap-3.5">
                  {isTimed && (
                    <div className="flex items-center gap-2.5 bg-[#050606] border border-[#2E3333] px-4 py-2 rounded-full">
                      <Timer
                        className={`w-4 h-4 ${
                          isTimeCritical ? "text-[#FF7B72] motion-safe:animate-pulse" : "text-[#C8FF00]"
                        }`}
                      />
                      <div className="text-right">
                        <div
                          className={`text-lg font-mono font-semibold tabular-nums leading-none ${
                            isTimeCritical ? "text-[#FF7B72]" : "text-[#F5F3EF]"
                          }`}
                        >
                          {Math.floor(timeLeft / 60)}:{(timeLeft % 60).toString().padStart(2, "0")}
                        </div>
                        <div className="text-[9px] uppercase font-mono text-[#9A9891] mt-0.5">
                          {isAiSpeaking ? "Waiting" : "Remaining"}
                        </div>
                      </div>
                    </div>
                  )}

                  <Button
                    type="button"
                    onClick={() => void handleNextQuestion()}
                    disabled={state.phase === "submitting" || isFinalizing}
                    className="editorial-btn-primary rounded-full h-11 px-6 text-xs font-semibold cursor-pointer"
                  >
                    {isFinalizing ? (
                      <>
                        <Loader2 className="mr-2 w-3.5 h-3.5 animate-spin" />
                        Verifying...
                      </>
                    ) : state.phase === "submitting" ? (
                      <>
                        <Loader2 className="mr-2 w-3.5 h-3.5 animate-spin" />
                        Saving...
                      </>
                    ) : (
                      <>
                        {state.currentIndex === state.questions.length - 1
                          ? "Submit & Score"
                          : "Next Question"}
                        <ChevronRight className="ml-1 w-4 h-4" />
                      </>
                    )}
                  </Button>
                </div>
              </div>

              {isTimed && (
                <div className="w-full h-3.5 rounded-full border border-[#2E3333] bg-[#050606] p-0.5 overflow-hidden">
                  <motion.div
                    className={`h-full rounded-full ${
                      isTimeCritical ? "bg-[#FF5A4E]" : "iridescent-bar"
                    }`}
                    animate={{ width: isAiSpeaking ? "100%" : `${timerPercentage}%` }}
                    transition={{ duration: 0.3 }}
                  />
                </div>
              )}
            </div>

            {/* Client-Side Real-Time Filler Word Hint */}
            <div aria-live="polite" aria-atomic="true">
              <AnimatePresence>
                {fillerHint && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 8 }}
                    className="bg-[#C8FF00]/12 border border-[#C8FF00]/40 text-[#C8FF00] px-5 py-3.5 rounded-xl flex items-center gap-3 font-medium text-xs"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{fillerHint}</span>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Right Column: Question Prompt & Answer Studio */}
          <div className="lg:col-span-5 p-7 sm:p-10 space-y-7">
            <div className="editorial-card rounded-2xl p-7 space-y-5">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <div className="flex items-center gap-2">
                  <span className="index-label">
                    N° {String(state.currentIndex + 1).padStart(2, "0")} /{" "}
                    {String(state.questions.length).padStart(2, "0")}
                  </span>
                  {currentQuestion?.parentId && (
                    <span className="font-mono text-[10px] uppercase px-2.5 py-0.5 rounded-full iridescent-pill">
                      Follow-Up · 60s
                    </span>
                  )}
                </div>
                <span className="font-mono text-[10px] uppercase tracking-[0.1em] px-2.5 py-0.5 rounded-full bg-[#050606] border border-[#2E3333] text-[#F5F3EF]">
                  {currentQuestion?.type || "Technical"}
                </span>
              </div>

              <h2 className="text-2xl sm:text-[26px] font-editorial leading-snug text-[#F5F3EF]">
                {currentQuestion?.text}
              </h2>

              {!textOnlyMode && (
                <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[#050606] border border-[#1F2222]">
                  <div className="flex items-center gap-2 text-xs font-mono">
                    {isAiSpeaking ? (
                      <span className="text-[#C8FF00] font-semibold inline-flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-[#C8FF00] motion-safe:animate-ping" />
                        Reading Question...
                      </span>
                    ) : (
                      <span className="text-[#F5F3EF] inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#C8FF00]" />
                        Question Ready
                      </span>
                    )}
                  </div>

                  <div>
                    {isAiSpeaking ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={handleSkipSpeech}
                        className="editorial-btn-outline rounded-full text-[11px] font-mono h-8 px-3.5 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <FastForward className="w-3 h-3" />
                        Skip to Answer
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={handleReplayQuestion}
                        className="rounded-full text-[11px] font-mono h-8 px-3 text-[#CBC8C1] hover:text-[#F5F3EF] hover:bg-[#151818] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Replay Audio
                      </Button>
                    )}
                  </div>
                </div>
              )}

              <div className="flex items-start gap-2.5 text-xs text-[#CBC8C1] bg-[#050606] p-4 rounded-xl border border-[#1F2222]">
                <Sparkles className="w-4 h-4 text-[#C8FF00] shrink-0 mt-0.5" />
                <span>
                  {state.difficulty === "hard"
                    ? "Focus on concrete architecture metrics, latency tradeoffs, and failure modes."
                    : "Structure your response clearly with context, concrete actions, and measurable outcomes."}
                </span>
              </div>
            </div>

            <AnswerStudio
              activeTab={activeTab}
              onChangeTab={setActiveTab}
              isManualEditMode={isManualEditMode}
              onToggleManualEdit={handleToggleManualEdit}
              textOnlyMode={textOnlyMode}
              transcript={transcript}
              confirmedTranscript={confirmedTranscript}
              interimTranscript={interimTranscript}
              isFinalizing={isFinalizing}
              onChangeTranscript={setTranscript}
              onClearAnswer={() => {
                clearTranscript();
                toast.success("Recorded answer cleared.");
              }}
              isAiSpeaking={isAiSpeaking}
              evaluatedCount={evaluatedCount}
              totalQuestions={state.questions.length}
              subject={state.subject}
            />
          </div>
        </div>
      )}
    </div>
  );
}
