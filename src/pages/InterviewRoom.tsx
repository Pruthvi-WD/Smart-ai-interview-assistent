import { useState, useEffect, useRef, useCallback } from "react";
import { useParams, useSearchParams, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Mic,
  MicOff,
  Video,
  ChevronRight,
  AlertCircle,
  CheckCircle2,
  Timer,
  Loader2,
  ArrowLeft,
  ShieldCheck,
  Activity,
  FileText,
  CheckSquare,
  Sparkles,
  Volume2,
  RotateCcw,
  Trash2,
  Edit3,
  Play,
  FastForward,
  RefreshCw,
} from "lucide-react";
import CameraPreview from "@/components/interview/CameraPreview";
import { useSpeechRecognition } from "@/hooks/useSpeechRecognition";
import { useSpeechSynthesis } from "@/hooks/useSpeechSynthesis";
import { generateQuestions, evaluateAnswer, type EvaluationResult } from "@/lib/gemini";
import socket, { connectSocket } from "@/lib/socket";
import { INTERVIEW_TRACK_NAMES, type DifficultyLevel } from "@/shared/tracks";
import { motion, AnimatePresence } from "motion/react";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import { db, handleFirestoreError, OperationType, signInWithGoogle } from "@/lib/firebase";
import { doc, setDoc, updateDoc, getDoc } from "firebase/firestore";

interface Question {
  id: string;
  text: string;
  type: string;
}

const NO_ANSWER_EVALUATION: EvaluationResult = {
  score: 0,
  feedback: "No answer was given.",
  strengths: [],
  weaknesses: ["No answer provided"],
  improvementTips: [],
  starMethodCheck: false,
};

function sanitizeSubject(raw: string | null): string {
  if (raw && (INTERVIEW_TRACK_NAMES as readonly string[]).includes(raw)) {
    return raw;
  }
  return INTERVIEW_TRACK_NAMES[0];
}

function sanitizeDifficulty(raw: string | null): DifficultyLevel {
  if (raw === "easy" || raw === "medium" || raw === "hard") {
    return raw;
  }
  return "medium";
}

export default function InterviewRoom() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();

  const jobTitle = (searchParams.get("title") || "Software Engineer").slice(0, 100);
  const jobDesc = (searchParams.get("desc") || "").slice(0, 3000);
  const subject = sanitizeSubject(searchParams.get("subject"));
  const difficulty = sanitizeDifficulty(searchParams.get("difficulty"));

  const questionTimeLimit = difficulty === "medium" ? 120 : 90;

  const [questions, setQuestions] = useState<Question[]>([]);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [isStarted, setIsStarted] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [evaluations, setEvaluations] = useState<Record<string, EvaluationResult>>({});
  const [timeLeft, setTimeLeft] = useState(questionTimeLimit);
  const [isTimerRunning, setIsTimerRunning] = useState(false);
  const [realtimeFeedback, setRealtimeFeedback] = useState<string | null>(null);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [activeTab, setActiveTab] = useState<"transcript" | "minutes">("transcript");
  const [isManualEditMode, setIsManualEditMode] = useState(false);

  const {
    transcript,
    isListening,
    startListening,
    stopListening,
    clearTranscript,
    setTranscript,
  } = useSpeechRecognition();

  const {
    speak,
    stop: stopAiSpeech,
    isSpeaking: isAiSpeaking,
  } = useSpeechSynthesis();

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const hasSpokenQuestionRef = useRef<number | null>(null);
  const handleNextQuestionRef = useRef<() => void>(() => {});
  const signInPromptedRef = useRef(false);

  const loadQuestions = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const generated = await generateQuestions(jobTitle, jobDesc, subject, difficulty);
      setQuestions(generated);
      setIsLoading(false);
    } catch (err) {
      console.error("Failed to generate questions:", err);
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Failed to generate interview questions. Please retry.";
      setLoadError(message);
      setIsLoading(false);
      toast.error(message);
    }
  }, [jobTitle, jobDesc, subject, difficulty]);

  // Wait for auth loading, prompt sign-in if signed out, otherwise load questions & socket
  useEffect(() => {
    if (authLoading) return;

    if (!user) {
      setIsLoading(false);
      if (!signInPromptedRef.current) {
        signInPromptedRef.current = true;
        toast.info("Please sign in to start");
        void signInWithGoogle().catch(() => {
          // User closed or blocked popup; inline Sign In button remains available
        });
      }
      return;
    }

    signInPromptedRef.current = false;
    void loadQuestions();

    let mounted = true;
    void connectSocket().then((connected) => {
      if (connected && mounted && id) {
        socket.emit("join-interview", id);
      }
    });

    const handleRealtimeFeedback = (feedback: { message?: string }) => {
      if (!feedback?.message) return;
      setRealtimeFeedback(feedback.message);
      setTimeout(() => setRealtimeFeedback(null), 3500);
    };

    socket.on("realtime-feedback", handleRealtimeFeedback);

    return () => {
      mounted = false;
      if (timerRef.current) clearInterval(timerRef.current);
      stopAiSpeech();
      socket.off("realtime-feedback", handleRealtimeFeedback);
      socket.disconnect();
    };
  }, [authLoading, user, id, loadQuestions, stopAiSpeech]);

  // Real-time socket filler-word check (server throttles and validates)
  useEffect(() => {
    if (isListening && transcript && socket.connected && id) {
      socket.emit("speech-data", { interviewId: id, text: transcript });
    }
  }, [transcript, isListening, id]);

  // Countdown Timer
  useEffect(() => {
    if (isTimerRunning) {
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => {
        setTimeLeft((prev) => {
          if (prev <= 1) {
            if (timerRef.current) clearInterval(timerRef.current);
            setTimeout(() => handleNextQuestionRef.current(), 0);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isTimerRunning]);

  const readCurrentQuestion = useCallback(
    (qIndex: number, questionsList: Question[]) => {
      if (!questionsList || !questionsList[qIndex]) return;

      const targetQuestion = questionsList[qIndex];
      hasSpokenQuestionRef.current = qIndex;

      setIsTimerRunning(false);
      stopListening();
      setTimeLeft(questionTimeLimit);

      const speechText = `Question ${qIndex + 1}. ${targetQuestion.text}`;

      speak(speechText, () => {
        toast.info("Question read aloud. Your response timer has started.", { duration: 2500 });
        setIsTimerRunning(true);
        startListening();
      });
    },
    [questionTimeLimit, speak, startListening, stopListening]
  );

  const handleReplayQuestion = () => {
    if (!questions[currentQuestionIndex]) return;
    readCurrentQuestion(currentQuestionIndex, questions);
  };

  const handleSkipSpeech = () => {
    stopAiSpeech();
    toast.info("Timer and microphone activated.", { duration: 2000 });
    setIsTimerRunning(true);
    startListening();
  };

  const startInterview = async () => {
    if (!user) {
      toast.info("Please sign in to start");
      try {
        await signInWithGoogle();
      } catch {
        toast.error("Please sign in to start your interview session.");
      }
      return;
    }

    if (!id || questions.length === 0) {
      toast.error("Session initialization failed. Please retry.");
      return;
    }

    try {
      await setDoc(doc(db, "interviews", id), {
        userId: user.uid,
        jobTitle,
        jobDescription: jobDesc,
        subject,
        difficulty,
        createdAt: new Date().toISOString(),
        status: "pending",
        questions: questions.map((q) => ({ ...q, answer: "" })),
      });

      setIsStarted(true);
      toast.success(`${difficulty.toUpperCase()} tier interview started.`);

      setTimeout(() => {
        readCurrentQuestion(0, questions);
      }, 500);
    } catch (err) {
      console.error("Error saving interview:", err);
      try {
        handleFirestoreError(err, OperationType.WRITE, `interviews/${id}`);
      } catch {
        // Logged by handleFirestoreError
      }
      toast.error("Failed to initialize session. Check your connection.");
    }
  };

  const handleClearAnswer = () => {
    clearTranscript();
    toast.success("Recorded answer cleared.");
  };

  const saveQuestionResult = async (
    qIndex: number,
    answerText: string,
    evaluationData: EvaluationResult
  ) => {
    if (!id) return;
    const interviewDoc = await getDoc(doc(db, "interviews", id));
    if (!interviewDoc.exists()) return;

    const interviewData = interviewDoc.data();
    const rawQuestions = interviewData.questions;
    const currentList = Array.isArray(rawQuestions)
      ? [...rawQuestions]
      : typeof rawQuestions === "object" && rawQuestions !== null
      ? Object.values(rawQuestions)
      : [];

    currentList[qIndex] = {
      ...(currentList[qIndex] || questions[qIndex] || {}),
      answer: answerText,
      evaluation: evaluationData,
    };

    await updateDoc(doc(db, "interviews", id), {
      questions: currentList,
    });
  };

  const handleNextQuestion = async () => {
    if (isEvaluating) return;

    stopAiSpeech();
    setIsTimerRunning(false);
    stopListening();

    const currentQuestion = questions[currentQuestionIndex];
    if (!currentQuestion) return;

    const finalAnswer = transcript.trim().slice(0, 5000);
    let evaluationToSave: EvaluationResult;

    if (finalAnswer.length >= 10) {
      setIsEvaluating(true);
      try {
        evaluationToSave = await evaluateAnswer(
          currentQuestion.text,
          finalAnswer,
          difficulty,
          subject,
          jobTitle
        );
      } catch (err) {
        console.error("Evaluation failed:", err);
        const message =
          err instanceof Error && err.message
            ? err.message
            : "AI response was invalid, please retry";
        toast.error(message);
        setIsEvaluating(false);
        return;
      } finally {
        setIsEvaluating(false);
      }
    } else {
      evaluationToSave = NO_ANSWER_EVALUATION;
      toast.warning("Answer was empty or too short; recorded with a score of 0.");
    }

    setEvaluations((prev) => ({ ...prev, [currentQuestion.id]: evaluationToSave }));

    try {
      await saveQuestionResult(currentQuestionIndex, finalAnswer, evaluationToSave);
    } catch (err) {
      console.error("Failed to save evaluation to Firestore:", err);
      toast.error("Could not save answer to your session record.");
    }

    if (currentQuestionIndex < questions.length - 1) {
      const nextIdx = currentQuestionIndex + 1;
      setCurrentQuestionIndex(nextIdx);
      clearTranscript();
      setIsManualEditMode(false);

      setTimeout(() => {
        readCurrentQuestion(nextIdx, questions);
      }, 400);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
      if (id) {
        try {
          const interviewDoc = await getDoc(doc(db, "interviews", id));
          if (interviewDoc.exists()) {
            const interviewData = interviewDoc.data();
            const rawQuestions = interviewData.questions;
            const qList = Array.isArray(rawQuestions)
              ? rawQuestions
              : typeof rawQuestions === "object" && rawQuestions !== null
              ? Object.values(rawQuestions)
              : [];

            const allScores = qList
              .map((q: any) => q?.evaluation?.score)
              .filter((s: unknown): s is number => typeof s === "number");

            const avgScore =
              allScores.length > 0
                ? Math.round(allScores.reduce((a, b) => a + b, 0) / allScores.length)
                : 0;

            await updateDoc(doc(db, "interviews", id), {
              status: "completed",
              overallScore: avgScore,
            });
          }
        } catch (err) {
          try {
            handleFirestoreError(err, OperationType.UPDATE, `interviews/${id}`);
          } catch {
            // Logged by handleFirestoreError
          }
        }
      }
      toast.success("Interview completed! Compiling your scorecard...");
      setTimeout(() => navigate(`/report/${id}`), 1500);
    }
  };

  handleNextQuestionRef.current = handleNextQuestion;

  const handleExitInterview = () => {
    stopAiSpeech();
    if (timerRef.current) clearInterval(timerRef.current);
    stopListening();
    navigate("/dashboard");
  };

  // Auth loading state
  if (authLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[85vh] space-y-4 pt-24">
        <Loader2 className="w-10 h-10 animate-spin text-purple-400" />
        <p className="text-sm font-bold text-slate-300 font-heading">Checking sign-in status...</p>
      </div>
    );
  }

  // Signed-out state
  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-32 text-center space-y-6">
        <div className="glass-panel-glow rounded-3xl p-8 border border-purple-500/30 space-y-5">
          <div className="w-16 h-16 rounded-3xl bg-purple-500/20 border border-purple-400/40 flex items-center justify-center mx-auto text-purple-300">
            <ShieldCheck className="w-8 h-8" />
          </div>
          <h1 className="text-2xl font-black text-white font-heading">Sign In Required</h1>
          <p className="text-sm text-slate-300">
            Please sign in with Google to generate questions and save your interview scorecard.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Button
              onClick={() => void signInWithGoogle()}
              className="glow-btn-primary rounded-2xl px-8 h-12 font-black"
            >
              Sign In with Google
            </Button>
            <Button
              variant="outline"
              onClick={() => navigate("/dashboard")}
              className="glass-panel border-white/10 rounded-2xl px-6 h-12 font-bold text-white"
            >
              Back to Dashboard
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // Question generation loading state
  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[85vh] space-y-6 pt-24">
        <div className="relative">
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ repeat: Infinity, duration: 2, ease: "linear" }}
            className="w-20 h-20 border-4 border-emerald-400/20 border-t-emerald-400 rounded-full shadow-[0_0_35px_rgba(16,185,129,0.4)]"
          />
          <div className="absolute inset-0 flex items-center justify-center">
            <Sparkles className="w-8 h-8 text-emerald-400 animate-pulse" />
          </div>
        </div>
        <div className="text-center space-y-2 max-w-md">
          <p className="text-2xl font-black text-white font-heading tracking-tight">
            Generating {difficulty.toUpperCase()} Questions
          </p>
          <p className="text-xs font-mono text-emerald-400">Track: {subject}</p>
          <div className="flex items-center justify-center gap-2 text-xs font-semibold text-slate-300 pt-2">
            <Volume2 className="w-4 h-4 text-emerald-400 animate-bounce" />
            <span>Preparing question prompts and browser voice playback</span>
          </div>
        </div>
      </div>
    );
  }

  // Question generation error state with Retry button (no silent redirect)
  if (loadError || questions.length === 0) {
    return (
      <div className="max-w-xl mx-auto px-4 py-32 text-center space-y-6">
        <div className="glass-panel-glow rounded-3xl p-8 border border-rose-500/30 space-y-5">
          <div className="w-16 h-16 rounded-3xl bg-rose-500/15 border border-rose-400/30 flex items-center justify-center mx-auto text-rose-400">
            <AlertCircle className="w-8 h-8" />
          </div>
          <h1 className="text-2xl font-black text-white font-heading">
            Could Not Generate Questions
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            {loadError || "No questions were returned. Please try again."}
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Button
              onClick={() => void loadQuestions()}
              className="glow-btn-primary rounded-2xl px-8 h-12 font-black flex items-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              Retry
            </Button>
            <Button
              variant="outline"
              onClick={() => navigate("/dashboard")}
              className="glass-panel border-white/10 rounded-2xl px-6 h-12 font-bold text-white"
            >
              Back to Dashboard
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const currentQ = questions[currentQuestionIndex];
  const timerPercentage = (timeLeft / questionTimeLimit) * 100;
  const isTimeCritical = timeLeft <= 20;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-28 pb-16 space-y-6">
      {/* Top Session Navigation Bar */}
      <div className="glass-panel px-5 py-3.5 rounded-2xl border border-white/10 flex items-center justify-between shadow-lg">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setShowExitConfirm(true)}
          className="text-slate-300 hover:text-white font-bold text-xs flex items-center gap-2 hover:bg-white/[0.05] rounded-xl h-9"
        >
          <ArrowLeft className="w-4 h-4 text-emerald-400" />
          Exit Studio
        </Button>

        <div className="flex items-center gap-3">
          <span className="text-xs font-mono text-slate-400 hidden md:inline-block">{subject}</span>
          <Badge
            className={`font-mono text-xs font-bold uppercase px-3 py-1 ${
              difficulty === "easy"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                : difficulty === "hard"
                ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                : "bg-purple-500/20 text-purple-300 border border-purple-500/40 shadow-[0_0_15px_rgba(168,85,247,0.2)]"
            }`}
          >
            {difficulty} Tier
          </Badge>
        </div>
      </div>

      {/* Exit Confirmation Dialog */}
      <AnimatePresence>
        {showExitConfirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-xl p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="glass-panel-glow border border-emerald-500/40 p-6 sm:p-8 rounded-3xl max-w-md w-full shadow-2xl space-y-5"
            >
              <div className="flex items-center gap-3 text-destructive font-black text-lg font-heading">
                <AlertCircle className="w-6 h-6 shrink-0" />
                Leave Active Interview Session?
              </div>
              <p className="text-sm text-slate-300 leading-relaxed">
                Are you sure you want to exit? Your already submitted answers remain saved, but the
                active timer and current question will stop.
              </p>
              <div className="flex justify-end gap-3 pt-2">
                <Button
                  variant="outline"
                  onClick={() => setShowExitConfirm(false)}
                  className="rounded-xl font-bold border-white/10 text-white"
                >
                  Resume Session
                </Button>
                <Button
                  variant="destructive"
                  onClick={handleExitInterview}
                  className="rounded-xl font-black"
                >
                  Exit to Dashboard
                </Button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {!isStarted ? (
        <div className="max-w-3xl mx-auto text-center py-16 px-6 sm:px-10 glass-panel-glow rounded-3xl border border-emerald-500/30 shadow-[0_20px_80px_rgba(0,0,0,0.8)] relative overflow-hidden space-y-8">
          <div className="absolute -top-24 -right-24 w-72 h-72 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute -bottom-24 -left-24 w-72 h-72 bg-purple-500/10 rounded-full blur-3xl pointer-events-none" />

          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-6 relative z-10"
          >
            <div className="w-20 h-20 bg-emerald-500/15 rounded-3xl flex items-center justify-center mx-auto text-emerald-400 border border-emerald-400/40 shadow-[0_0_35px_rgba(16,185,129,0.3)]">
              <Video className="w-10 h-10" />
            </div>

            <div className="space-y-2">
              <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-white font-heading">
                Ready for your {jobTitle} Evaluation?
              </h1>
              <p className="text-sm sm:text-base text-slate-300 max-w-lg mx-auto leading-relaxed">
                Track: <span className="text-white font-bold">{subject}</span> • Mode:{" "}
                <span className="text-emerald-400 font-bold uppercase">{difficulty}</span>
              </p>
            </div>

            {/* Honest Feature Summary Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 max-w-2xl mx-auto pt-2 text-left">
              <div className="p-4 rounded-2xl glass-panel border border-white/10 flex flex-col justify-between">
                <div className="flex items-center gap-2 text-emerald-400 font-mono font-bold text-[11px] uppercase">
                  <Volume2 className="w-4 h-4" />
                  Voice Prompter
                </div>
                <div className="text-sm font-bold text-white mt-1">Spoken Questions</div>
                <div className="text-[10px] text-muted-foreground mt-0.5">
                  Timer starts after playback ends
                </div>
              </div>

              <div className="p-4 rounded-2xl glass-panel border border-white/10 flex flex-col justify-between">
                <div className="flex items-center gap-2 text-teal-400 font-mono font-bold text-[11px] uppercase">
                  <ShieldCheck className="w-4 h-4" />
                  Data Handling
                </div>
                <div className="text-sm font-bold text-white mt-1">Local Camera Video</div>
                <div className="text-[10px] text-muted-foreground mt-0.5">
                  Video stays in browser; answer text is scored by Gemini
                </div>
              </div>

              <div className="p-4 rounded-2xl glass-panel border border-white/10 flex flex-col justify-between">
                <div className="flex items-center gap-2 text-purple-400 font-mono font-bold text-[11px] uppercase">
                  <Timer className="w-4 h-4" />
                  {questionTimeLimit}s Limit
                </div>
                <div className="text-sm font-bold text-white mt-1">
                  {questions.length} Questions
                </div>
                <div className="text-[10px] text-muted-foreground mt-0.5">
                  STAR & rubric scoring
                </div>
              </div>
            </div>

            <div className="pt-4">
              <Button
                onClick={() => void startInterview()}
                size="lg"
                className="glow-btn-primary px-12 py-7 text-lg font-black rounded-2xl shadow-2xl group"
              >
                <Play className="w-5 h-5 mr-2 fill-current group-hover:scale-110 transition-transform" />
                Begin {difficulty.toUpperCase()} Interview →
              </Button>
            </div>
          </motion.div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Left Column: Video & Controls (7 Cols) */}
          <div className="lg:col-span-7 space-y-6">
            <CameraPreview isListening={isListening} />

            {/* Audio & Timer Action Cockpit */}
            <div className="glass-panel p-5 sm:p-6 rounded-3xl border border-white/10 shadow-2xl space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <Button
                    variant={isListening ? "destructive" : "default"}
                    size="icon"
                    className={`rounded-2xl w-14 h-14 shadow-lg transition-all ${
                      isListening ? "ring-4 ring-destructive/30" : "glow-btn-primary"
                    }`}
                    onClick={isListening ? stopListening : startListening}
                    disabled={isAiSpeaking}
                  >
                    {isListening ? (
                      <Mic className="w-6 h-6 animate-pulse" />
                    ) : (
                      <MicOff className="w-6 h-6 text-white" />
                    )}
                  </Button>
                  <div>
                    <div className="text-sm font-bold text-white flex items-center gap-2">
                      {isAiSpeaking ? (
                        <span className="text-emerald-400 flex items-center gap-1.5 font-mono">
                          <Volume2 className="w-4 h-4 animate-bounce" />
                          Reading Question Aloud...
                        </span>
                      ) : isListening ? (
                        <span className="text-emerald-400 flex items-center gap-1.5 font-mono">
                          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                          Microphone Capturing Voice
                        </span>
                      ) : (
                        <span className="text-muted-foreground font-mono">Microphone Paused</span>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      {isAiSpeaking
                        ? "Timer starts automatically once question playback ends."
                        : isListening
                        ? "Browser speech recognition is transcribing your answer."
                        : "Click microphone to record or use Edit to type your answer."}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-4">
                  <div className="flex items-center gap-2.5 glass-panel border border-white/10 px-4 py-2.5 rounded-2xl shadow-inner">
                    <Timer
                      className={`w-5 h-5 ${
                        isTimeCritical ? "text-rose-500 animate-pulse" : "text-emerald-400"
                      }`}
                    />
                    <div className="text-right">
                      <div
                        className={`text-2xl font-black font-mono leading-none ${
                          isTimeCritical ? "text-rose-500" : "text-white"
                        }`}
                      >
                        {Math.floor(timeLeft / 60)}:{(timeLeft % 60).toString().padStart(2, "0")}
                      </div>
                      <div className="text-[9px] uppercase font-mono font-bold text-muted-foreground tracking-wider mt-0.5">
                        {isAiSpeaking ? "Waiting" : "Remaining"}
                      </div>
                    </div>
                  </div>

                  <Button
                    onClick={() => void handleNextQuestion()}
                    disabled={isEvaluating}
                    className="glow-btn-primary rounded-2xl h-12 px-6 text-sm font-black shadow-lg"
                  >
                    {isEvaluating ? (
                      <>
                        <Loader2 className="mr-2 w-4 h-4 animate-spin text-white" />
                        Analyzing...
                      </>
                    ) : (
                      <>
                        {currentQuestionIndex === questions.length - 1
                          ? "Submit & Debrief"
                          : "Next Question"}
                        <ChevronRight className="ml-1.5 w-4 h-4 text-white" />
                      </>
                    )}
                  </Button>
                </div>
              </div>

              <div className="w-full bg-black/40 h-2 rounded-full overflow-hidden border border-white/[0.08]">
                <motion.div
                  className={`h-full ${
                    isTimeCritical
                      ? "bg-rose-500 shadow-[0_0_15px_rgba(244,63,94,0.5)]"
                      : isAiSpeaking
                      ? "bg-emerald-400/50 animate-pulse"
                      : "bg-gradient-to-r from-emerald-400 via-teal-500 to-purple-400"
                  }`}
                  animate={{ width: isAiSpeaking ? "100%" : `${timerPercentage}%` }}
                  transition={{ duration: 0.3 }}
                />
              </div>
            </div>

            {/* Real-time Filler Word Feedback */}
            <AnimatePresence>
              {realtimeFeedback && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 10 }}
                  className="bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 px-5 py-3.5 rounded-2xl flex items-center gap-3 font-semibold text-xs shadow-md"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{realtimeFeedback}</span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Right Column: Question Card & Answer Studio (5 Cols) */}
          <div className="lg:col-span-5 space-y-6">
            <div className="glass-panel-glow rounded-3xl border border-emerald-500/30 overflow-hidden relative shadow-2xl p-6 space-y-4">
              <div className="flex justify-between items-center">
                <span className="text-xs font-mono font-bold uppercase px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  Question {currentQuestionIndex + 1} of {questions.length}
                </span>
                <span className="text-xs font-mono text-muted-foreground uppercase font-bold">
                  {currentQ?.type || "Core Competency"}
                </span>
              </div>

              <h2 className="text-xl sm:text-2xl font-heading font-black leading-snug text-white">
                {currentQ?.text}
              </h2>

              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-black/40 border border-white/10">
                <div className="flex items-center gap-2.5 text-xs font-semibold">
                  {isAiSpeaking ? (
                    <div className="flex items-center gap-2 text-emerald-400">
                      <div className="flex items-center gap-1 h-4">
                        <span className="soundwave-bar" style={{ animationDelay: "0.1s" }} />
                        <span className="soundwave-bar" style={{ animationDelay: "0.3s" }} />
                        <span className="soundwave-bar" style={{ animationDelay: "0.2s" }} />
                        <span className="soundwave-bar" style={{ animationDelay: "0.4s" }} />
                      </div>
                      <span className="font-mono font-bold">Reading Question...</span>
                    </div>
                  ) : (
                    <span className="text-slate-300 flex items-center gap-1.5 text-xs font-mono">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      Question Ready
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {isAiSpeaking ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleSkipSpeech}
                      className="rounded-xl text-xs font-mono font-bold h-8 px-3 border-emerald-400/40 text-emerald-300 hover:bg-emerald-500/15 flex items-center gap-1.5"
                    >
                      <FastForward className="w-3.5 h-3.5" />
                      Skip to Answer
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={handleReplayQuestion}
                      className="rounded-xl text-xs font-mono font-bold h-8 px-3 text-slate-300 hover:text-white hover:bg-white/[0.05] flex items-center gap-1.5"
                      title="Replay Question Audio"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-emerald-400" />
                      Replay Audio
                    </Button>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 text-xs text-slate-400 bg-white/[0.02] p-3 rounded-2xl border border-white/[0.06]">
                <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  {difficulty === "hard"
                    ? "Focus on concrete architecture metrics, latency tradeoffs, and failure modes."
                    : "Structure your response with Situation, Task, Action, and Measurable Results."}
                </span>
              </div>
            </div>

            {/* Answer Section */}
            <div className="glass-panel rounded-3xl border border-white/10 shadow-2xl h-[420px] flex flex-col overflow-hidden">
              <div className="p-4 border-b border-white/[0.08] flex items-center justify-between bg-black/20">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setActiveTab("transcript")}
                    className={`text-xs font-mono font-bold px-3 py-1.5 rounded-xl transition-all flex items-center gap-1.5 ${
                      activeTab === "transcript"
                        ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 shadow-sm"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Recorded Answer
                  </button>
                  <button
                    onClick={() => setActiveTab("minutes")}
                    className={`text-xs font-mono font-bold px-3 py-1.5 rounded-xl transition-all flex items-center gap-1.5 ${
                      activeTab === "minutes"
                        ? "bg-purple-500/20 text-purple-300 border border-purple-500/30 shadow-sm"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                    Privacy & Notes
                  </button>
                </div>

                {activeTab === "transcript" && (
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setIsManualEditMode(!isManualEditMode)}
                      className="h-8 px-2.5 text-xs text-slate-300 hover:text-white rounded-xl"
                      title={isManualEditMode ? "Switch to Speech View" : "Edit Answer Manually"}
                    >
                      <Edit3 className="w-3.5 h-3.5 mr-1 text-emerald-400" />
                      {isManualEditMode ? "Voice View" : "Edit"}
                    </Button>

                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleClearAnswer}
                      disabled={!transcript && !isManualEditMode}
                      className="h-8 px-3 text-xs font-mono font-bold text-rose-400 hover:bg-rose-500/20 border-rose-500/40 bg-rose-500/10 rounded-xl flex items-center gap-1.5 transition-all"
                      title="Clear everything recorded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear
                    </Button>
                  </div>
                )}
              </div>

              <ScrollArea className="flex-grow p-6">
                {activeTab === "transcript" ? (
                  isManualEditMode ? (
                    <div className="space-y-3">
                      <textarea
                        rows={10}
                        maxLength={5000}
                        value={transcript}
                        onChange={(e) => setTranscript(e.target.value)}
                        placeholder="Type or edit your answer here..."
                        className="w-full bg-black/40 border border-white/15 rounded-2xl p-4 text-sm font-medium text-white focus:outline-none focus:ring-2 focus:ring-emerald-400 resize-none leading-relaxed"
                      />
                      <div className="flex justify-between items-center text-xs font-mono text-slate-400 px-1">
                        <span>Manual editing enabled</span>
                        <span>
                          {transcript.split(/\s+/).filter(Boolean).length} words ({transcript.length}
                          /5000)
                        </span>
                      </div>
                    </div>
                  ) : transcript ? (
                    <div className="space-y-4">
                      <div className="flex items-center justify-between text-xs text-muted-foreground pb-2 border-b border-white/10">
                        <span className="font-mono font-semibold text-emerald-400 flex items-center gap-1.5">
                          <Activity className="w-3.5 h-3.5" />
                          Live Speech Capture
                        </span>
                        <span className="font-mono font-bold text-slate-300">
                          {transcript.split(/\s+/).filter(Boolean).length} Words (
                          {transcript.length} Chars)
                        </span>
                      </div>
                      <p className="text-base sm:text-lg leading-relaxed text-white font-medium italic">
                        "{transcript}"
                      </p>
                    </div>
                  ) : (
                    <div className="h-full flex flex-col items-center justify-center text-center text-muted-foreground py-16 space-y-4">
                      <div className="w-14 h-14 rounded-2xl bg-white/[0.03] border border-white/10 flex items-center justify-center text-slate-400">
                        <Mic className="w-7 h-7" />
                      </div>
                      <div className="space-y-1 max-w-xs">
                        <p className="text-sm font-bold text-white font-heading">
                          No speech recorded yet
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {isAiSpeaking
                            ? "Question is currently being read aloud..."
                            : "Speak clearly into your microphone, or click Edit to type your answer."}
                        </p>
                      </div>
                    </div>
                  )
                ) : (
                  <div className="space-y-4 text-xs">
                    <div className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-2">
                      <div className="font-bold text-white flex items-center gap-2">
                        <CheckSquare className="w-4 h-4 text-emerald-400" />
                        Session Summary Progress:
                      </div>
                      <p className="text-slate-400 leading-relaxed">
                        Evaluated {Object.keys(evaluations).length} of {questions.length} questions
                        for {subject}. After completion, meeting minutes and follow-up email drafts
                        are generated in your browser from your saved results.
                      </p>
                    </div>
                    <div className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-2">
                      <div className="font-bold text-white flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-purple-400" />
                        How Your Data Is Handled:
                      </div>
                      <ul className="text-slate-400 leading-relaxed space-y-1.5 list-disc pl-4">
                        <li>
                          Camera video never leaves your browser. Face detection runs locally in the
                          browser.
                        </li>
                        <li>
                          Speech-to-text uses your browser&apos;s built-in speech recognition (in
                          Chrome, audio may be processed by the browser vendor&apos;s speech
                          service).
                        </li>
                        <li>
                          The text of your answers is sent to our server and to Google Gemini for
                          scoring.
                        </li>
                      </ul>
                    </div>
                  </div>
                )}
              </ScrollArea>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
