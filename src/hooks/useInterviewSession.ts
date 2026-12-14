import { useCallback, useEffect, useReducer, useRef } from "react";
import { collection, doc, getDoc, getDocs, setDoc, updateDoc } from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "@/lib/firebase";
import {
  completeInterviewOnServer,
  evaluateAnswer,
  generateQuestions,
  requestFollowUp,
} from "@/lib/gemini";
import { AsyncEvaluationQueue } from "@/lib/evaluationQueue";
import {
  DIFFICULTY_TIME_LIMITS,
  FOLLOWUP_TIME_LIMIT_SECONDS,
  type DifficultyLevel,
} from "@/shared/tracks";
import {
  createZeroAnswerEvaluation,
  type AnswerDoc,
  type AnswerStatus,
  type CameraMetrics,
  type DeliveryMetrics,
  type EvaluationV2,
  type InterviewSettings,
  type QuestionItem,
  type ResumeSummary,
} from "@/shared/schemas";
import type { CameraFrameMetrics } from "@/components/interview/CameraPreview";
import type { User } from "firebase/auth";
import { toast } from "sonner";

export type SessionPhase =
  | "loading"
  | "intro"
  | "speaking"
  | "answering"
  | "submitting"
  | "scoring"
  | "done";

export interface QueuedEvaluationOutcome {
  questionId: string;
  evaluation: EvaluationV2;
  signature?: string;
}

interface SessionState {
  phase: SessionPhase;
  loadError: string | null;
  questions: QuestionItem[];
  currentIndex: number;
  hasPriorProgress: boolean;
  answerStatuses: Record<string, AnswerStatus>;
  answerTexts: Record<string, string>;
  evaluations: Record<string, EvaluationV2>;
  signatures: Record<string, string>;
  failedErrors: Record<string, string>;
  completing: boolean;
  completeError: string | null;
  jobTitle: string;
  jobDescription: string;
  subject: string;
  isCustomTrack: boolean;
  difficulty: DifficultyLevel;
  settings: InterviewSettings;
}

type SessionAction =
  | { type: "SET_LOADING" }
  | { type: "LOAD_ERROR"; message: string }
  | {
      type: "SESSION_READY";
      questions: QuestionItem[];
      startIndex: number;
      hasPriorProgress: boolean;
      answerStatuses: Record<string, AnswerStatus>;
      answerTexts: Record<string, string>;
      evaluations: Record<string, EvaluationV2>;
      signatures: Record<string, string>;
      metadata?: {
        jobTitle: string;
        jobDescription: string;
        subject: string;
        isCustomTrack: boolean;
        difficulty: DifficultyLevel;
        settings: InterviewSettings;
      };
    }
  | { type: "SET_PHASE"; phase: SessionPhase }
  | { type: "SET_INDEX"; index: number }
  | { type: "INSERT_FOLLOWUP"; afterIndex: number; question: QuestionItem }
  | { type: "SET_ANSWER_TEXT"; questionId: string; text: string }
  | {
      type: "EVAL_STATUS";
      questionId: string;
      status: AnswerStatus;
      evaluation?: EvaluationV2;
      signature?: string;
      errorMessage?: string;
    }
  | { type: "UPDATE_SETTINGS"; patch: Partial<InterviewSettings> }
  | { type: "SET_COMPLETING"; completing: boolean; error?: string | null };

function reducer(state: SessionState, action: SessionAction): SessionState {
  switch (action.type) {
    case "SET_LOADING":
      return { ...state, phase: "loading", loadError: null };
    case "LOAD_ERROR":
      return { ...state, phase: "loading", loadError: action.message };
    case "SESSION_READY":
      return {
        ...state,
        phase: "intro",
        loadError: null,
        questions: action.questions,
        currentIndex: action.startIndex,
        hasPriorProgress: action.hasPriorProgress,
        answerStatuses: action.answerStatuses,
        answerTexts: action.answerTexts,
        evaluations: action.evaluations,
        signatures: action.signatures,
        ...(action.metadata
          ? {
              jobTitle: action.metadata.jobTitle,
              jobDescription: action.metadata.jobDescription,
              subject: action.metadata.subject,
              isCustomTrack: action.metadata.isCustomTrack,
              difficulty: action.metadata.difficulty,
              settings: action.metadata.settings,
            }
          : {}),
      };
    case "SET_PHASE":
      return { ...state, phase: action.phase };
    case "SET_INDEX":
      return { ...state, currentIndex: action.index };
    case "INSERT_FOLLOWUP": {
      const nextQuestions = [...state.questions];
      nextQuestions.splice(action.afterIndex + 1, 0, action.question);
      return {
        ...state,
        questions: nextQuestions,
        currentIndex: action.afterIndex + 1,
      };
    }
    case "SET_ANSWER_TEXT":
      return {
        ...state,
        answerTexts: { ...state.answerTexts, [action.questionId]: action.text },
      };
    case "EVAL_STATUS": {
      const nextFailed = { ...state.failedErrors };
      if (action.status === "failed" && action.errorMessage) {
        nextFailed[action.questionId] = action.errorMessage;
      } else if (action.status === "done" || action.status === "evaluating") {
        delete nextFailed[action.questionId];
      }
      return {
        ...state,
        answerStatuses: { ...state.answerStatuses, [action.questionId]: action.status },
        evaluations: action.evaluation
          ? { ...state.evaluations, [action.questionId]: action.evaluation }
          : state.evaluations,
        signatures: action.signature
          ? { ...state.signatures, [action.questionId]: action.signature }
          : state.signatures,
        failedErrors: nextFailed,
      };
    }
    case "UPDATE_SETTINGS":
      return { ...state, settings: { ...state.settings, ...action.patch } };
    case "SET_COMPLETING":
      return {
        ...state,
        completing: action.completing,
        completeError: action.error !== undefined ? action.error : state.completeError,
      };
    default:
      return state;
  }
}

export interface UseInterviewSessionParams {
  interviewId: string | undefined;
  user: User | null;
  authLoading: boolean;
  initialJobTitle: string;
  initialJobDescription: string;
  initialSubject: string;
  initialIsCustomTrack: boolean;
  initialDifficulty: DifficultyLevel;
  initialSettings: InterviewSettings;
  initialResumeSummary?: ResumeSummary;
  retryQuestions?: QuestionItem[];
  onCompleteNavigate: (interviewId: string) => void;
}

export function useInterviewSession(params: UseInterviewSessionParams) {
  const {
    interviewId,
    user,
    authLoading,
    initialJobTitle,
    initialJobDescription,
    initialSubject,
    initialIsCustomTrack,
    initialDifficulty,
    initialSettings,
    initialResumeSummary,
    retryQuestions,
    onCompleteNavigate,
  } = params;

  const [state, dispatch] = useReducer(reducer, {
    phase: "loading",
    loadError: null,
    questions: [],
    currentIndex: 0,
    hasPriorProgress: false,
    answerStatuses: {},
    answerTexts: {},
    evaluations: {},
    signatures: {},
    failedErrors: {},
    completing: false,
    completeError: null,
    jobTitle: initialJobTitle,
    jobDescription: initialJobDescription,
    subject: initialSubject,
    isCustomTrack: initialIsCustomTrack,
    difficulty: initialDifficulty,
    settings: initialSettings,
  });

  // Guard against React StrictMode double-invoking question generation
  const initializedInterviewRef = useRef<string | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  // Per-question camera aggregator (reset whenever question changes)
  const cameraAggRef = useRef<{
    samples: number;
    facePresentCount: number;
    centeredCount: number;
    leftFrameCount: number;
    prevFacePresent: boolean | null;
  }>({
    samples: 0,
    facePresentCount: 0,
    centeredCount: 0,
    leftFrameCount: 0,
    prevFacePresent: null,
  });

  const resetCameraAggregator = useCallback(() => {
    cameraAggRef.current = {
      samples: 0,
      facePresentCount: 0,
      centeredCount: 0,
      leftFrameCount: 0,
      prevFacePresent: null,
    };
  }, []);

  const recordCameraFrame = useCallback((frame: CameraFrameMetrics) => {
    const agg = cameraAggRef.current;
    agg.samples += 1;
    if (frame.facePresent) {
      agg.facePresentCount += 1;
      if (frame.centeredEstimate) {
        agg.centeredCount += 1;
      }
    } else if (agg.prevFacePresent === true) {
      agg.leftFrameCount += 1;
    }
    agg.prevFacePresent = frame.facePresent;
  }, []);

  const consumeCameraMetrics = useCallback((): CameraMetrics | undefined => {
    const agg = cameraAggRef.current;
    if (agg.samples === 0) return undefined;
    const summary: CameraMetrics = {
      faceInFramePct: Math.round((agg.facePresentCount / agg.samples) * 100),
      leftFrameCount: agg.leftFrameCount,
      estimatedEyeContactPct: Math.round((agg.centeredCount / agg.samples) * 100),
      sampleCount: agg.samples,
    };
    resetCameraAggregator();
    return summary;
  }, [resetCameraAggregator]);

  // Background evaluation queue (concurrency 2, retry up to 2x with backoff)
  const queueRef = useRef<AsyncEvaluationQueue<QueuedEvaluationOutcome> | null>(null);
  if (!queueRef.current) {
    queueRef.current = new AsyncEvaluationQueue<QueuedEvaluationOutcome>({
      concurrency: 2,
      maxRetries: 2,
      baseDelayMs: 900,
      onStatusChange: (questionId, status, result, error) => {
        dispatch({
          type: "EVAL_STATUS",
          questionId,
          status,
          evaluation: result?.evaluation,
          signature: result?.signature,
          errorMessage: error?.message,
        });

        if (interviewId && status === "done" && result) {
          const updatePayload: Record<string, unknown> = {
            status: "done",
            evaluation: result.evaluation,
            updatedAt: new Date().toISOString(),
          };
          if (result.signature) {
            updatePayload.evaluationSignature = result.signature;
          }
          void updateDoc(doc(db, "interviews", interviewId, "answers", questionId), updatePayload).catch(
            (err) => {
              console.error("Failed to persist signed evaluation:", err);
            }
          );
        } else if (interviewId && status === "failed") {
          void updateDoc(doc(db, "interviews", interviewId, "answers", questionId), {
            status: "failed",
            updatedAt: new Date().toISOString(),
          }).catch(() => {});
        }
      },
    });
  }

  const enqueueEvaluationForQuestion = useCallback(
    (question: QuestionItem, answerText: string) => {
      if (!interviewId || !queueRef.current) return;
      const snapshot = stateRef.current;

      queueRef.current.enqueue({
        id: question.id,
        run: async () => {
          const response = await evaluateAnswer({
            interviewId,
            questionId: question.id,
            question: question.text,
            questionType: question.type,
            answer: answerText,
            difficulty: snapshot.difficulty,
            subject: snapshot.subject,
            isCustomTrack: snapshot.isCustomTrack,
            jobTitle: snapshot.jobTitle,
          });
          return {
            questionId: question.id,
            evaluation: response.evaluation,
            signature: response.signature,
          };
        },
      });
    },
    [interviewId]
  );

  // Load existing interview from Firestore (resume on refresh) OR generate once and persist immediately
  const initializeSession = useCallback(
    async (forceRetry = false) => {
      if (!interviewId || !user) return;
      if (!forceRetry && initializedInterviewRef.current === interviewId) return;
      initializedInterviewRef.current = interviewId;

      dispatch({ type: "SET_LOADING" });

      let currentOp: OperationType = OperationType.GET;
      let inFirestoreOp = false;

      try {
        const interviewRef = doc(db, "interviews", interviewId);
        inFirestoreOp = true;
        const existingSnap = await getDoc(interviewRef);
        inFirestoreOp = false;

        if (existingSnap.exists()) {
          const data = existingSnap.data();
          if (data.userId && data.userId !== user.uid) {
            dispatch({
              type: "LOAD_ERROR",
              message: "You do not have permission to access this interview session.",
            });
            return;
          }

          if (data.status === "completed") {
            onCompleteNavigate(interviewId);
            return;
          }

          const rawQuestions: QuestionItem[] = Array.isArray(data.questions)
            ? data.questions
            : [];

          // Load subcollection answers if present
          currentOp = OperationType.LIST;
          inFirestoreOp = true;
          const answersSnap = await getDocs(collection(db, "interviews", interviewId, "answers"));
          inFirestoreOp = false;
          const answerStatuses: Record<string, AnswerStatus> = {};
          const answerTexts: Record<string, string> = {};
          const evaluations: Record<string, EvaluationV2> = {};
          const signatures: Record<string, string> = {};

          answersSnap.forEach((ansDoc) => {
            const ans = ansDoc.data() as AnswerDoc;
            const qid = ans.questionId || ansDoc.id;
            answerStatuses[qid] = ans.status;
            answerTexts[qid] = ans.text || "";
            if (ans.evaluation && ans.evaluation.rubricVersion === 2 && ans.evaluation.dimensions) {
              evaluations[qid] = ans.evaluation as EvaluationV2;
            }
            if (ans.evaluationSignature) {
              signatures[qid] = ans.evaluationSignature;
            }
          });

          // Also inspect legacy embedded answers/evaluations if any
          for (const q of rawQuestions) {
            if (!answerStatuses[q.id] && (q.answer || q.evaluation)) {
              answerTexts[q.id] = q.answer || "";
              answerStatuses[q.id] = q.evaluation ? "done" : "submitted";
            }
          }

          const firstUnansweredIdx = rawQuestions.findIndex(
            (q) => !answerStatuses[q.id] && !q.evaluation && !(q.answer && q.answer.trim())
          );

          const hasPriorProgress =
            Object.keys(answerStatuses).length > 0 ||
            rawQuestions.some((q) => Boolean(q.answer?.trim() || q.evaluation));

          const startIndex =
            firstUnansweredIdx >= 0 ? firstUnansweredIdx : Math.max(0, rawQuestions.length - 1);

          dispatch({
            type: "SESSION_READY",
            questions: rawQuestions,
            startIndex,
            hasPriorProgress,
            answerStatuses,
            answerTexts,
            evaluations,
            signatures,
            metadata: {
              jobTitle: data.jobTitle || initialJobTitle,
              jobDescription: data.jobDescription || "",
              subject: data.subject || initialSubject,
              isCustomTrack: Boolean(data.isCustomTrack),
              difficulty: data.difficulty || initialDifficulty,
              settings: {
                ...initialSettings,
                ...(data.settings || {}),
                followUpsEnabled:
                  typeof data.followUpsEnabled === "boolean"
                    ? data.followUpsEnabled
                    : initialSettings.followUpsEnabled,
              },
            },
          });

          // Re-enqueue any previously submitted/failed answers so scoring completes smoothly
          for (const q of rawQuestions) {
            const st = answerStatuses[q.id];
            if (st === "submitted" || st === "evaluating" || st === "failed") {
              enqueueEvaluationForQuestion(q, answerTexts[q.id] || "");
            }
          }
          return;
        }

        // Brand-new session: use retryQuestions if provided, else call Gemini once
        let generatedQuestions: QuestionItem[];
        if (Array.isArray(retryQuestions) && retryQuestions.length > 0) {
          generatedQuestions = retryQuestions.map((q, idx) => ({
            id: `q-${idx + 1}`,
            text: q.text,
            type: q.type,
            skill: q.skill || q.type,
            parentId: null,
          }));
        } else {
          const rawGenerated = await generateQuestions({
            jobTitle: initialJobTitle,
            jobDescription: initialJobDescription,
            subject: initialSubject,
            isCustomTrack: initialIsCustomTrack,
            difficulty: initialDifficulty,
            questionCount: initialSettings.questionCount,
            resumeSummary: initialResumeSummary,
          });
          if (!Array.isArray(rawGenerated) || rawGenerated.length === 0) {
            throw new Error("Could not generate interview questions. Please retry.");
          }
          generatedQuestions = rawGenerated.map((q) => ({
            id: q.id,
            text: q.text,
            type: q.type,
            skill: q.skill,
            parentId: null,
          }));
        }

        // Immediately create doc as pending so refreshing never loses generated questions
        const newInterviewDoc: Record<string, unknown> = {
          userId: user.uid,
          jobTitle: initialJobTitle,
          jobDescription: initialJobDescription,
          subject: initialSubject,
          isCustomTrack: initialIsCustomTrack,
          difficulty: initialDifficulty,
          createdAt: new Date().toISOString(),
          status: "pending",
          followUpsEnabled: initialSettings.followUpsEnabled ?? true,
          settings: initialSettings,
          questions: generatedQuestions,
        };
        if (initialResumeSummary) {
          newInterviewDoc.resumeSummary = initialResumeSummary;
        }

        currentOp = OperationType.CREATE;
        inFirestoreOp = true;
        await setDoc(interviewRef, newInterviewDoc);
        inFirestoreOp = false;

        dispatch({
          type: "SESSION_READY",
          questions: generatedQuestions,
          startIndex: 0,
          hasPriorProgress: false,
          answerStatuses: {},
          answerTexts: {},
          evaluations: {},
          signatures: {},
        });
      } catch (err) {
        initializedInterviewRef.current = null;
        console.error("Failed to initialize interview session:", err);
        if (inFirestoreOp) {
          try {
            handleFirestoreError(err, currentOp, `interviews/${interviewId}`);
          } catch {
            // Logged
          }
        }
        const message =
          err instanceof Error && err.message
            ? err.message
            : "Could not initialize interview session. Please retry.";
        dispatch({ type: "LOAD_ERROR", message });
        toast.error(message);
      }
    },
    [
      interviewId,
      user,
      initialJobTitle,
      initialJobDescription,
      initialSubject,
      initialIsCustomTrack,
      initialDifficulty,
      initialSettings,
      initialResumeSummary,
      retryQuestions,
      onCompleteNavigate,
      enqueueEvaluationForQuestion,
    ]
  );

  useEffect(() => {
    if (authLoading || !user || !interviewId) return;
    void initializeSession(false);
  }, [authLoading, user, interviewId, initializeSession]);

  const submitCurrentAnswer = useCallback(
    async (
      rawAnswerText: string,
      deliveryMetrics: DeliveryMetrics
    ): Promise<{ nextIndex: number | null; insertedFollowUp: QuestionItem | null }> => {
      if (!interviewId) return { nextIndex: null, insertedFollowUp: null };
      const snap = stateRef.current;
      const currentQ = snap.questions[snap.currentIndex];
      if (!currentQ) return { nextIndex: null, insertedFollowUp: null };

      dispatch({ type: "SET_PHASE", phase: "submitting" });

      const cleanAnswer = rawAnswerText.trim().slice(0, 5000);
      const cameraMetrics = snap.settings.cameraAnalysisEnabled
        ? consumeCameraMetrics()
        : undefined;

      const metricsPayload: Record<string, unknown> = { delivery: deliveryMetrics };
      if (cameraMetrics) {
        metricsPayload.camera = cameraMetrics;
      }

      const answerDocRef = doc(db, "interviews", interviewId, "answers", currentQ.id);
      const nowIso = new Date().toISOString();

      dispatch({ type: "SET_ANSWER_TEXT", questionId: currentQ.id, text: cleanAnswer });

      // Persist raw answer text and metrics immediately to subcollection (non-blocking for evaluation)
      try {
        const existingAns = await getDoc(answerDocRef);
        if (existingAns.exists()) {
          await updateDoc(answerDocRef, {
            text: cleanAnswer,
            metrics: metricsPayload,
            status: "submitted",
            updatedAt: nowIso,
          });
        } else {
          await setDoc(answerDocRef, {
            questionId: currentQ.id,
            text: cleanAnswer,
            metrics: metricsPayload,
            status: "submitted",
            updatedAt: nowIso,
          });
        }
      } catch (err) {
        console.error("Failed to save answer document:", err);
        toast.error("Could not save answer text to Firestore.");
      }

      // Queue background evaluation immediately (or zero evaluation via server for signing)
      if (cleanAnswer.length < 10) {
        toast.warning("Answer was empty or very short; queued for 0-score verification.");
      }
      enqueueEvaluationForQuestion(currentQ, cleanAnswer);

      // Adaptive follow-up check (max 1 per base question, only when enabled & answer has substance)
      const followUpsEnabled = snap.settings.followUpsEnabled !== false;
      const alreadyHasChild = snap.questions.some((q) => q.parentId === currentQ.id);

      if (
        followUpsEnabled &&
        !currentQ.parentId &&
        !alreadyHasChild &&
        cleanAnswer.length >= 40
      ) {
        try {
          const { followUp } = await requestFollowUp({
            interviewId,
            questionId: currentQ.id,
            question: currentQ.text,
            questionType: currentQ.type,
            answer: cleanAnswer,
            jobTitle: snap.jobTitle,
            difficulty: snap.difficulty,
          });

          if (followUp) {
            const insertedFollowUp: QuestionItem = {
              id: `${currentQ.id}-fu`,
              text: followUp,
              type: currentQ.type,
              skill: currentQ.skill || currentQ.type,
              parentId: currentQ.id,
            };

            const updatedQuestions = [...snap.questions];
            updatedQuestions.splice(snap.currentIndex + 1, 0, insertedFollowUp);

            await updateDoc(doc(db, "interviews", interviewId), {
              questions: updatedQuestions,
            });

            dispatch({
              type: "INSERT_FOLLOWUP",
              afterIndex: snap.currentIndex,
              question: insertedFollowUp,
            });

            return { nextIndex: snap.currentIndex + 1, insertedFollowUp };
          }
        } catch {
          // Follow-up is strictly optional; continue seamlessly on error
        }
      }

      if (snap.currentIndex < snap.questions.length - 1) {
        const nextIdx = snap.currentIndex + 1;
        dispatch({ type: "SET_INDEX", index: nextIdx });
        return { nextIndex: nextIdx, insertedFollowUp: null };
      }

      // Last question submitted -> enter scoring phase until all background evaluations settle
      dispatch({ type: "SET_PHASE", phase: "scoring" });
      return { nextIndex: null, insertedFollowUp: null };
    },
    [interviewId, consumeCameraMetrics, enqueueEvaluationForQuestion]
  );

  const retryFailedEvaluation = useCallback(
    (questionId: string) => {
      if (queueRef.current?.retry(questionId)) return;
      const q = stateRef.current.questions.find((item) => item.id === questionId);
      if (q) {
        enqueueEvaluationForQuestion(q, stateRef.current.answerTexts[questionId] || "");
      }
    },
    [enqueueEvaluationForQuestion]
  );

  const finalizeInterview = useCallback(async () => {
    if (!interviewId) return;
    const snap = stateRef.current;

    const failedIds = snap.questions
      .filter((q) => snap.answerStatuses[q.id] === "failed")
      .map((q) => q.id);

    if (failedIds.length > 0) {
      toast.error("Retry any failed evaluations before finalizing your scorecard.");
      return;
    }

    dispatch({ type: "SET_COMPLETING", completing: true, error: null });

    try {
      const signedAnswers = snap.questions
        .filter((q) => snap.evaluations[q.id] && snap.signatures[q.id])
        .map((q) => ({
          questionId: q.id,
          evaluation: snap.evaluations[q.id],
          signature: snap.signatures[q.id],
        }));

      // If any question somehow had no evaluation yet, fill via zero-score path or proceed with signed ones
      const completion = await completeInterviewOnServer(interviewId, signedAnswers);

      await updateDoc(doc(db, "interviews", interviewId), {
        status: "completed",
        overallScore: completion.overallScore,
        completionSignature: completion.completionSignature,
      });

      dispatch({ type: "SET_COMPLETING", completing: false, error: null });
      dispatch({ type: "SET_PHASE", phase: "done" });
      toast.success("Interview completed! Opening your scorecard...");
      onCompleteNavigate(interviewId);
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Could not finalize interview score. Please retry.";
      dispatch({ type: "SET_COMPLETING", completing: false, error: message });
      toast.error(message);
    }
  }, [interviewId, onCompleteNavigate]);

  // Auto-finalize when in "scoring" phase and all queued answers are "done"
  const autoFinalizedRef = useRef(false);
  useEffect(() => {
    if (state.phase !== "scoring") {
      autoFinalizedRef.current = false;
      return;
    }
    if (state.completing || state.completeError || autoFinalizedRef.current) return;

    const allDone =
      state.questions.length > 0 &&
      state.questions.every((q) => state.answerStatuses[q.id] === "done");

    if (allDone) {
      autoFinalizedRef.current = true;
      void finalizeInterview();
    }
  }, [state.phase, state.questions, state.answerStatuses, state.completing, state.completeError, finalizeInterview]);

  const currentQuestion = state.questions[state.currentIndex];
  const currentQuestionTimeLimit = currentQuestion?.parentId
    ? FOLLOWUP_TIME_LIMIT_SECONDS
    : DIFFICULTY_TIME_LIMITS[state.difficulty];

  return {
    state,
    currentQuestion,
    currentQuestionTimeLimit,
    setPhase: (phase: SessionPhase) => dispatch({ type: "SET_PHASE", phase }),
    updateSettings: (patch: Partial<InterviewSettings>) =>
      dispatch({ type: "UPDATE_SETTINGS", patch }),
    retryInitialize: () => void initializeSession(true),
    recordCameraFrame,
    resetCameraAggregator,
    submitCurrentAnswer,
    retryFailedEvaluation,
    finalizeInterview,
    createZeroAnswerEvaluation,
  };
}
