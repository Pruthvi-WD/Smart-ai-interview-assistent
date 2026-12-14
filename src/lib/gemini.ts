import { auth, getAppCheckTokenValue } from "@/lib/firebase";
import type { DifficultyLevel } from "@/shared/tracks";
import type {
  EvaluationV2,
  LegacyEvaluation,
  QuestionType,
  ResumeSummary,
} from "@/shared/schemas";

export type EvaluationResult = EvaluationV2;

export interface GeneratedQuestion {
  id: string;
  text: string;
  type: QuestionType;
  skill: string;
}

export interface EvaluateAnswerResponse {
  evaluation: EvaluationV2;
  signature?: string;
}

export interface CompleteInterviewResponse {
  overallScore: number;
  status: "completed";
  completionSignature: string;
  verifiedQuestionIds: string[];
}

export interface VerifyReportResponse {
  verifiedAnswerIds: string[];
  tamperedAnswerIds: string[];
  overallScoreVerified: boolean;
}

async function authedRequest<T>(
  endpoint: string,
  method: "GET" | "POST" | "DELETE",
  payload?: unknown
): Promise<T> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error("Please sign in first");
  }

  const [idToken, appCheckToken] = await Promise.all([
    currentUser.getIdToken(),
    getAppCheckTokenValue(),
  ]);

  const headers: Record<string, string> = {
    Authorization: `Bearer ${idToken}`,
  };
  if (payload !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (appCheckToken) {
    headers["X-Firebase-AppCheck"] = appCheckToken;
  }

  const maxAttempts = method === "DELETE" ? 1 : 2;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const response = await fetch(endpoint, {
      method,
      headers,
      ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
    });

    const contentType = response.headers.get("content-type") || "";
    const isJson = contentType.includes("application/json");
    const data = isJson ? await response.json().catch(() => null) : null;

    if (!response.ok) {
      const message =
        data && typeof data === "object" && typeof (data as { error?: unknown }).error === "string"
          ? (data as { error: string }).error
          : `Request failed with status ${response.status}`;
      lastError = new Error(message);

      const isTransient =
        response.status === 502 || response.status === 503 || response.status === 504;
      if (isTransient && attempt < maxAttempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, 900));
        continue;
      }
      throw lastError;
    }

    if (data === null || data === undefined) {
      lastError = new Error("Server returned an empty or unexpected response. Please retry.");
      if (attempt < maxAttempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, 600));
        continue;
      }
      throw lastError;
    }

    return data as T;
  }

  throw lastError || new Error("Request failed. Please retry.");
}

export async function generateQuestions(params: {
  jobTitle: string;
  jobDescription?: string;
  subject: string;
  isCustomTrack?: boolean;
  difficulty: DifficultyLevel;
  questionCount?: number;
  resumeSummary?: ResumeSummary;
}): Promise<GeneratedQuestion[]> {
  const result = await authedRequest<GeneratedQuestion[]>("/api/questions", "POST", {
    jobTitle: params.jobTitle,
    jobDescription: params.jobDescription || "",
    subject: params.subject,
    isCustomTrack: Boolean(params.isCustomTrack),
    difficulty: params.difficulty,
    ...(params.questionCount ? { questionCount: params.questionCount } : {}),
    ...(params.resumeSummary ? { resumeSummary: params.resumeSummary } : {}),
  });

  if (!Array.isArray(result) || result.length === 0) {
    throw new Error("Could not generate interview questions. Please retry.");
  }

  return result;
}

export async function evaluateAnswer(params: {
  interviewId?: string;
  questionId?: string;
  question: string;
  questionType: QuestionType;
  answer: string;
  difficulty: DifficultyLevel;
  subject: string;
  isCustomTrack?: boolean;
  jobTitle: string;
}): Promise<EvaluateAnswerResponse> {
  return authedRequest<EvaluateAnswerResponse>("/api/evaluate", "POST", {
    interviewId: params.interviewId,
    questionId: params.questionId,
    question: params.question,
    questionType: params.questionType,
    answer: params.answer,
    difficulty: params.difficulty,
    subject: params.subject,
    isCustomTrack: Boolean(params.isCustomTrack),
    jobTitle: params.jobTitle,
  });
}

export async function requestFollowUp(params: {
  interviewId: string;
  questionId: string;
  question: string;
  questionType: QuestionType;
  answer: string;
  jobTitle: string;
  difficulty: DifficultyLevel;
}): Promise<{ followUp: string | null }> {
  return authedRequest<{ followUp: string | null }>("/api/followup", "POST", params);
}

export async function parseResumeFile(params: {
  fileName: string;
  mimeType: "application/pdf" | "text/plain" | "text/markdown";
  contentBase64?: string;
  textContent?: string;
}): Promise<ResumeSummary> {
  return authedRequest<ResumeSummary>("/api/resume/parse", "POST", params);
}

export async function transcribeAudioOnServer(params: {
  audioBase64: string;
  mimeType:
    | "audio/wav"
    | "audio/webm"
    | "audio/ogg"
    | "audio/mp4"
    | "audio/mpeg"
    | "audio/mp3"
    | "audio/flac";
  language?: string;
  contextHint?: string;
}): Promise<{ transcript: string }> {
  return authedRequest<{ transcript: string }>("/api/transcribe", "POST", params);
}

export async function completeInterviewOnServer(
  interviewId: string,
  answers: Array<{
    questionId: string;
    evaluation: EvaluationV2;
    signature: string;
  }>
): Promise<CompleteInterviewResponse> {
  return authedRequest<CompleteInterviewResponse>(
    `/api/interviews/${encodeURIComponent(interviewId)}/complete`,
    "POST",
    { answers }
  );
}

export async function verifyReportOnServer(params: {
  interviewId: string;
  overallScore?: number;
  completionSignature?: string;
  answers: Array<{
    questionId: string;
    evaluation: LegacyEvaluation;
    signature?: string;
  }>;
}): Promise<VerifyReportResponse> {
  return authedRequest<VerifyReportResponse>(
    `/api/interviews/${encodeURIComponent(params.interviewId)}/verify`,
    "POST",
    params
  );
}

export async function deleteInterviewOnServer(
  interviewId: string
): Promise<{ deleted: boolean; deletedAnswers: number }> {
  return authedRequest<{ deleted: boolean; deletedAnswers: number }>(
    `/api/interviews/${encodeURIComponent(interviewId)}`,
    "DELETE"
  );
}

export async function deleteAllUserDataOnServer(): Promise<{
  deleted: boolean;
  deletedInterviews: number;
  deletedAnswers: number;
}> {
  return authedRequest<{
    deleted: boolean;
    deletedInterviews: number;
    deletedAnswers: number;
  }>("/api/user/data", "DELETE");
}

export async function exportAllUserDataFromServer(): Promise<Record<string, unknown>> {
  return authedRequest<Record<string, unknown>>("/api/user/export", "GET");
}
