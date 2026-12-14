import { auth } from "@/lib/firebase";
import type { DifficultyLevel } from "@/shared/tracks";

export interface EvaluateAnswerParams {
  question: string;
  answer: string;
  difficulty?: DifficultyLevel;
  subject?: string;
  jobTitle?: string;
}

export interface EvaluationResult {
  score: number;
  feedback: string;
  strengths: string[];
  weaknesses: string[];
  improvementTips: string[];
  starMethodCheck: boolean;
}

export interface GenerateQuestionsParams {
  jobTitle: string;
  jobDescription?: string;
  subject?: string;
  difficulty?: DifficultyLevel;
}

export interface GeneratedQuestion {
  id: string;
  text: string;
  type: "Technical" | "Behavioral" | "System/Architecture" | "HR";
}

async function postAuthedApi<T>(endpoint: string, payload: unknown): Promise<T> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error("Please sign in first");
  }

  const idToken = await currentUser.getIdToken();

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const message =
      data && typeof data.error === "string"
        ? data.error
        : `Request failed with status ${response.status}`;
    throw new Error(message);
  }

  return data as T;
}

export const evaluateAnswer = async (
  question: string,
  answer: string,
  difficulty: DifficultyLevel = "medium",
  subject: string = "Software Engineering & Architecture",
  jobTitle: string = "Software Engineer"
): Promise<EvaluationResult> => {
  return postAuthedApi<EvaluationResult>("/api/evaluate", {
    question,
    answer,
    difficulty,
    subject,
    jobTitle,
  });
};

export const generateQuestions = async (
  jobTitle: string,
  jobDescription: string = "",
  subject: string = "Software Engineering & Architecture",
  difficulty: DifficultyLevel = "medium"
): Promise<GeneratedQuestion[]> => {
  return postAuthedApi<GeneratedQuestion[]>("/api/questions", {
    jobTitle,
    jobDescription,
    subject,
    difficulty,
  });
};
