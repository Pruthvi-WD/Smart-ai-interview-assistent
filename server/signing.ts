import crypto from "crypto";
import type { EvaluationV2, LegacyEvaluation } from "../src/shared/schemas.ts";

// Keep signing secret strictly server-side; fall back to an ephemeral 32-byte secret when env var is unset
const SIGNING_SECRET =
  process.env.EVALUATION_SIGNING_SECRET?.trim() || crypto.randomBytes(32).toString("hex");

function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalStringify(obj[k])}`).join(",")}}`;
}

function hmacHex(payload: unknown): string {
  return crypto
    .createHmac("sha256", SIGNING_SECRET)
    .update(canonicalStringify(payload))
    .digest("hex");
}

function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch {
    return false;
  }
}

export interface SignEvaluationInput {
  uid: string;
  interviewId: string;
  questionId: string;
  evaluation: EvaluationV2 | LegacyEvaluation;
}

export function signEvaluation(input: SignEvaluationInput): string {
  return hmacHex({
    kind: "evaluation-v2",
    uid: input.uid,
    interviewId: input.interviewId,
    questionId: input.questionId,
    evaluation: input.evaluation,
  });
}

export function verifyEvaluationSignature(
  input: SignEvaluationInput,
  signature: string | undefined
): boolean {
  if (!signature || typeof signature !== "string") return false;
  const expected = signEvaluation(input);
  return safeEqualHex(expected, signature);
}

export interface SignCompletionInput {
  uid: string;
  interviewId: string;
  overallScore: number;
  evaluatedCount: number;
}

export function signCompletion(input: SignCompletionInput): string {
  return hmacHex({
    kind: "interview-complete-v1",
    uid: input.uid,
    interviewId: input.interviewId,
    overallScore: input.overallScore,
    evaluatedCount: input.evaluatedCount,
  });
}

export function verifyCompletionSignature(
  input: SignCompletionInput,
  signature: string | undefined
): boolean {
  if (!signature || typeof signature !== "string") return false;
  const expected = signCompletion(input);
  return safeEqualHex(expected, signature);
}
