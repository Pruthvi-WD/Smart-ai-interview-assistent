import { z } from "zod";
import { INTERVIEW_TRACK_NAMES, SPEECH_LANGUAGES } from "./tracks";

export const questionTypeSchema = z.enum([
  "Technical",
  "Behavioral",
  "System/Architecture",
  "HR",
]);
export type QuestionType = z.infer<typeof questionTypeSchema>;

export const difficultySchema = z.enum(["easy", "medium", "hard"]);

const speechLangCodes = SPEECH_LANGUAGES.map((l) => l.code) as [string, ...string[]];
export const speechLangSchema = z.enum(speechLangCodes);

export const resumeSummarySchema = z.object({
  skills: z.array(z.string().trim().min(1).max(80)).max(25),
  roles: z.array(z.string().trim().min(1).max(120)).max(10),
  projects: z.array(z.string().trim().min(1).max(200)).max(10),
  years: z.number().min(0).max(60).nullable(),
});
export type ResumeSummary = z.infer<typeof resumeSummarySchema>;

export const cameraMetricsSchema = z.object({
  faceInFramePct: z.number().min(0).max(100),
  leftFrameCount: z.number().int().min(0).max(10000),
  estimatedEyeContactPct: z.number().min(0).max(100).optional(),
  sampleCount: z.number().int().min(0).max(10000),
});
export type CameraMetrics = z.infer<typeof cameraMetricsSchema>;

export const deliveryMetricsSchema = z.object({
  wordCount: z.number().int().min(0).max(5000),
  wpm: z.number().min(0).max(600),
  speakingTimeSec: z.number().min(0).max(3600),
  longestPauseSec: z.number().min(0).max(3600),
  fillerCount: z.number().int().min(0).max(1000),
  fillersPer100Words: z.number().min(0).max(100),
});
export type DeliveryMetrics = z.infer<typeof deliveryMetricsSchema>;

export const answerMetricsSchema = z.object({
  delivery: deliveryMetricsSchema.optional(),
  camera: cameraMetricsSchema.optional(),
});
export type AnswerMetrics = z.infer<typeof answerMetricsSchema>;

export const evaluationDimensionsSchema = z.object({
  relevance: z.number().int().min(0).max(100),
  technicalAccuracy: z.number().int().min(0).max(100),
  structure: z.number().int().min(0).max(100),
  communication: z.number().int().min(0).max(100),
  impact: z.number().int().min(0).max(100),
});
export type EvaluationDimensions = z.infer<typeof evaluationDimensionsSchema>;

export const evaluationV2Schema = z.object({
  score: z.number().int().min(0).max(100),
  dimensions: evaluationDimensionsSchema,
  feedback: z.string().trim().min(1).max(2000),
  strengths: z.array(z.string().trim().min(1).max(300)).max(5),
  weaknesses: z.array(z.string().trim().min(1).max(300)).max(5),
  improvementTips: z.array(z.string().trim().min(1).max(300)).max(5),
  starMethodCheck: z.boolean(),
  modelAnswerOutline: z.array(z.string().trim().min(1).max(250)).max(6),
  improvedAnswer: z.string().trim().max(1600),
  rubricVersion: z.literal(2),
});
export type EvaluationV2 = z.infer<typeof evaluationV2Schema>;

export const legacyEvaluationSchema = z.object({
  score: z.number().min(0).max(100),
  feedback: z.string().optional().default(""),
  strengths: z.union([z.array(z.string()), z.string()]).optional().default([]),
  weaknesses: z.union([z.array(z.string()), z.string()]).optional().default([]),
  improvementTips: z.union([z.array(z.string()), z.string()]).optional().default([]),
  starMethodCheck: z.boolean().optional().default(false),
  dimensions: evaluationDimensionsSchema.optional(),
  modelAnswerOutline: z.array(z.string()).optional(),
  improvedAnswer: z.string().optional(),
  rubricVersion: z.number().optional(),
});
export type LegacyEvaluation = z.infer<typeof legacyEvaluationSchema>;

export type Evaluation = EvaluationV2 | LegacyEvaluation;

export const questionItemSchema = z.object({
  id: z.string().trim().min(1).max(64),
  text: z.string().trim().min(5).max(1000),
  type: questionTypeSchema,
  skill: z.string().trim().min(1).max(80).optional(),
  parentId: z.string().trim().min(1).max(64).nullable().optional(),
  // Legacy embedded fields kept optional for backward compatibility
  answer: z.string().max(5000).optional(),
  evaluation: legacyEvaluationSchema.optional(),
});
export type QuestionItem = z.infer<typeof questionItemSchema>;

export const answerStatusSchema = z.enum(["submitted", "evaluating", "done", "failed"]);
export type AnswerStatus = z.infer<typeof answerStatusSchema>;

export const answerDocSchema = z.object({
  questionId: z.string().trim().min(1).max(64),
  text: z.string().max(5000),
  metrics: answerMetricsSchema.optional(),
  evaluation: legacyEvaluationSchema.optional(),
  evaluationSignature: z.string().max(128).optional(),
  status: answerStatusSchema,
  updatedAt: z.string(),
});
export type AnswerDoc = z.infer<typeof answerDocSchema>;

export const interviewSettingsSchema = z.object({
  questionCount: z.number().int().min(3).max(8).optional(),
  timed: z.boolean().optional(),
  speechLang: z.string().max(20).optional(),
  followUpsEnabled: z.boolean().optional(),
  cameraAnalysisEnabled: z.boolean().optional(),
  textOnlyMode: z.boolean().optional(),
});
export type InterviewSettings = z.infer<typeof interviewSettingsSchema>;

export const interviewDocSchema = z.object({
  id: z.string().optional(),
  userId: z.string().min(1),
  jobTitle: z.string().min(1).max(120),
  jobDescription: z.string().max(3000).optional().default(""),
  subject: z.string().min(1).max(120),
  isCustomTrack: z.boolean().optional(),
  difficulty: difficultySchema.optional().default("medium"),
  createdAt: z.string(),
  status: z.enum(["pending", "completed"]),
  overallScore: z.number().min(0).max(100).optional(),
  completionSignature: z.string().max(128).optional(),
  questions: z.array(questionItemSchema).max(50).optional().default([]),
  settings: interviewSettingsSchema.optional(),
  resumeSummary: resumeSummarySchema.optional(),
  followUpsEnabled: z.boolean().optional(),
});
export type InterviewRecord = z.infer<typeof interviewDocSchema>;

export const userProfileSchema = z.object({
  uid: z.string().min(1),
  email: z.string(),
  displayName: z.string().max(200).optional(),
  photoURL: z.string().max(1000).optional(),
  createdAt: z.string(),
  goalScore: z.number().int().min(50).max(100).optional(),
  savedResumeSummary: resumeSummarySchema.optional(),
});
export type UserProfile = z.infer<typeof userProfileSchema>;

// =========================================================================
// Server API Request Validation Schemas
// =========================================================================

const subjectValidation = z
  .object({
    subject: z
      .string()
      .trim()
      .min(2, "Track or domain must be at least 2 characters.")
      .max(100, "Track or domain must be 100 characters or fewer."),
    isCustomTrack: z.boolean().optional().default(false),
  })
  .superRefine((val, ctx) => {
    if (!val.isCustomTrack && !(INTERVIEW_TRACK_NAMES as readonly string[]).includes(val.subject)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["subject"],
        message: "Subject must be one of the 7 supported tracks unless custom track is enabled.",
      });
    }
  });

export const generateQuestionsRequestSchema = z
  .object({
    jobTitle: z
      .string()
      .trim()
      .min(1, "Job title is required.")
      .max(100, "Job title must be 100 characters or fewer."),
    jobDescription: z
      .string()
      .max(3000, "Job description must be 3000 characters or fewer.")
      .optional()
      .default(""),
    subject: z.string().trim().min(2).max(100),
    isCustomTrack: z.boolean().optional().default(false),
    difficulty: difficultySchema,
    questionCount: z.number().int().min(3).max(8).optional(),
    resumeSummary: resumeSummarySchema.optional(),
  })
  .superRefine((val, ctx) => {
    const check = subjectValidation.safeParse({
      subject: val.subject,
      isCustomTrack: val.isCustomTrack,
    });
    if (!check.success) {
      for (const issue of check.error.issues) {
        ctx.addIssue({ ...issue, code: z.ZodIssueCode.custom });
      }
    }
  });

export const evaluateAnswerRequestSchema = z
  .object({
    interviewId: z.string().trim().min(1).max(128).optional(),
    questionId: z.string().trim().min(1).max(64).optional(),
    question: z
      .string()
      .trim()
      .min(1, "Question is required.")
      .max(1000, "Question must be 1000 characters or fewer."),
    questionType: questionTypeSchema.optional().default("Technical"),
    answer: z
      .string()
      .trim()
      .max(5000, "Answer must be 5000 characters or fewer."),
    jobTitle: z
      .string()
      .trim()
      .min(1, "Job title is required.")
      .max(100, "Job title must be 100 characters or fewer."),
    subject: z.string().trim().min(2).max(100),
    isCustomTrack: z.boolean().optional().default(false),
    difficulty: difficultySchema,
  })
  .superRefine((val, ctx) => {
    const check = subjectValidation.safeParse({
      subject: val.subject,
      isCustomTrack: val.isCustomTrack,
    });
    if (!check.success) {
      for (const issue of check.error.issues) {
        ctx.addIssue({ ...issue, code: z.ZodIssueCode.custom });
      }
    }
  });

export const followUpRequestSchema = z.object({
  interviewId: z.string().trim().min(1).max(128),
  questionId: z.string().trim().min(1).max(64),
  question: z.string().trim().min(1).max(1000),
  questionType: questionTypeSchema.optional().default("Technical"),
  answer: z.string().trim().min(1).max(5000),
  jobTitle: z.string().trim().min(1).max(100),
  difficulty: difficultySchema,
});

export const completeInterviewRequestSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.string().trim().min(1).max(64),
        evaluation: evaluationV2Schema,
        signature: z.string().trim().min(32).max(128),
      })
    )
    .max(50),
});

export const verifyReportRequestSchema = z.object({
  interviewId: z.string().trim().min(1).max(128),
  overallScore: z.number().min(0).max(100).optional(),
  completionSignature: z.string().max(128).optional(),
  answers: z
    .array(
      z.object({
        questionId: z.string().trim().min(1).max(64),
        evaluation: legacyEvaluationSchema,
        signature: z.string().max(128).optional(),
      })
    )
    .max(50),
});

export const parseResumeRequestSchema = z
  .object({
    fileName: z.string().trim().min(1).max(200),
    mimeType: z.enum(["application/pdf", "text/plain", "text/markdown"]),
    contentBase64: z.string().max(3_200_000).optional(),
    textContent: z.string().max(120_000).optional(),
  })
  .refine(
    (val) => Boolean(val.contentBase64?.trim() || val.textContent?.trim()),
    "Either contentBase64 or textContent must be provided."
  );

export const transcribeAudioRequestSchema = z.object({
  audioBase64: z.string().trim().min(16).max(11_000_000),
  mimeType: z.enum([
    "audio/wav",
    "audio/webm",
    "audio/ogg",
    "audio/mp4",
    "audio/mpeg",
    "audio/mp3",
    "audio/flac",
  ]),
  language: z.string().trim().max(20).optional(),
  contextHint: z.string().trim().max(600).optional(),
});

// =========================================================================
// Server-Side Weighted Score Rubric
// =========================================================================

const RUBRIC_WEIGHTS: Record<
  QuestionType,
  Record<keyof EvaluationDimensions, number>
> = {
  Technical: {
    technicalAccuracy: 0.35,
    relevance: 0.25,
    structure: 0.15,
    communication: 0.15,
    impact: 0.1,
  },
  "System/Architecture": {
    technicalAccuracy: 0.3,
    structure: 0.25,
    relevance: 0.2,
    impact: 0.15,
    communication: 0.1,
  },
  Behavioral: {
    structure: 0.3,
    impact: 0.25,
    communication: 0.2,
    relevance: 0.15,
    technicalAccuracy: 0.1,
  },
  HR: {
    communication: 0.3,
    relevance: 0.25,
    structure: 0.2,
    impact: 0.15,
    technicalAccuracy: 0.1,
  },
};

export function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function clampDimensions(raw: {
  relevance: number;
  technicalAccuracy: number;
  structure: number;
  communication: number;
  impact: number;
}): EvaluationDimensions {
  return {
    relevance: clampScore(raw.relevance),
    technicalAccuracy: clampScore(raw.technicalAccuracy),
    structure: clampScore(raw.structure),
    communication: clampScore(raw.communication),
    impact: clampScore(raw.impact),
  };
}

export function computeWeightedScore(
  dimensions: EvaluationDimensions,
  questionType: QuestionType
): number {
  const weights = RUBRIC_WEIGHTS[questionType] || RUBRIC_WEIGHTS.Technical;
  const clamped = clampDimensions(dimensions);
  const weighted =
    clamped.relevance * weights.relevance +
    clamped.technicalAccuracy * weights.technicalAccuracy +
    clamped.structure * weights.structure +
    clamped.communication * weights.communication +
    clamped.impact * weights.impact;
  return clampScore(weighted);
}

export function createZeroAnswerEvaluation(): EvaluationV2 {
  return {
    score: 0,
    dimensions: {
      relevance: 0,
      technicalAccuracy: 0,
      structure: 0,
      communication: 0,
      impact: 0,
    },
    feedback: "No answer was given.",
    strengths: [],
    weaknesses: ["No answer provided."],
    improvementTips: ["Record or type a structured response before moving on."],
    starMethodCheck: false,
    modelAnswerOutline: [],
    improvedAnswer: "",
    rubricVersion: 2,
  };
}

// =========================================================================
// JD Keyword Coverage
// =========================================================================

const STOP_WORDS = new Set([
  "about", "above", "across", "after", "against", "align", "also", "among", "and", "another",
  "apply", "around", "based", "because", "being", "between", "build", "building", "candidate",
  "collaborate", "company", "contribute", "cross", "deliver", "demonstrate", "design", "develop",
  "drive", "during", "ensure", "environment", "excellent", "experience", "experienced", "familiar",
  "first", "focus", "from", "functional", "good", "great", "have", "having", "high", "ideal",
  "including", "into", "join", "knowledge", "large", "lead", "leading", "looking", "maintain",
  "make", "more", "most", "must", "need", "other", "our", "over", "own", "partner", "people",
  "position", "preferred", "problems", "product", "projects", "proven", "qualifications",
  "requirements", "responsibilities", "role", "same", "scale", "seeking", "senior", "should",
  "skills", "solutions", "someone", "strong", "such", "support", "system", "systems", "team",
  "teams", "technical", "that", "their", "them", "there", "these", "they", "this", "through",
  "time", "title", "tools", "understand", "understanding", "using", "very", "well", "what",
  "when", "where", "which", "while", "will", "with", "within", "work", "working", "would",
  "years", "your",
]);

export interface JdKeywordCoverage {
  totalKeywords: number;
  matched: string[];
  missing: string[];
  coveragePct: number;
}

export function computeJdKeywordCoverage(
  jobDescription: string,
  answers: string[]
): JdKeywordCoverage {
  if (!jobDescription.trim()) {
    return { totalKeywords: 0, matched: [], missing: [], coveragePct: 0 };
  }

  const tokens = jobDescription
    .toLowerCase()
    .match(/[a-z0-9][a-z0-9+#./-]{1,30}/g);

  if (!tokens || tokens.length === 0) {
    return { totalKeywords: 0, matched: [], missing: [], coveragePct: 0 };
  }

  const freq = new Map<string, number>();
  for (const raw of tokens) {
    const cleaned = raw.replace(/^[./-]+|[./-]+$/g, "");
    if (cleaned.length < 2 || STOP_WORDS.has(cleaned) || /^\d+$/.test(cleaned)) {
      continue;
    }
    freq.set(cleaned, (freq.get(cleaned) || 0) + 1);
  }

  const keywords = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, 18)
    .map(([word]) => word);

  const combinedAnswers = answers.join(" ").toLowerCase();
  const matched: string[] = [];
  const missing: string[] = [];

  for (const kw of keywords) {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i");
    if (regex.test(combinedAnswers)) {
      matched.push(kw);
    } else {
      missing.push(kw);
    }
  }

  const totalKeywords = keywords.length;
  const coveragePct =
    totalKeywords > 0 ? Math.round((matched.length / totalKeywords) * 100) : 0;

  return { totalKeywords, matched, missing, coveragePct };
}
