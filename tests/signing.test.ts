import { describe, expect, it } from "vitest";
import {
  signCompletion,
  signEvaluation,
  verifyCompletionSignature,
  verifyEvaluationSignature,
} from "../server/signing";
import type { EvaluationV2 } from "../src/shared/schemas";

const sampleEvaluation: EvaluationV2 = {
  rubricVersion: 2,
  score: 82,
  dimensions: {
    relevance: 85,
    technicalAccuracy: 80,
    structure: 80,
    communication: 84,
    impact: 82,
  },
  feedback: "Clear answer with solid tradeoffs.",
  strengths: ["Clear structure"],
  weaknesses: ["Could quantify latency impact"],
  improvementTips: ["Add before/after latency numbers"],
  modelAnswerOutline: ["Context", "Architecture", "Metrics"],
  improvedAnswer: "We reduced p99 latency from 420ms to 95ms by indexing...",
  starMethodCheck: true,
};

describe("HMAC evaluation & completion signing", () => {
  it("verifies untampered evaluation signatures and rejects tampered scores", () => {
    const input = {
      uid: "user-1",
      interviewId: "int-1",
      questionId: "q-1",
      evaluation: sampleEvaluation,
    };
    const sig = signEvaluation(input);
    expect(sig).toMatch(/^[a-f0-9]{64}$/);
    expect(verifyEvaluationSignature(input, sig)).toBe(true);

    // Forged score fails verification
    const forged = { ...input, evaluation: { ...sampleEvaluation, score: 100 } };
    expect(verifyEvaluationSignature(forged, sig)).toBe(false);

    // Replayed under a different user or interview fails verification
    expect(verifyEvaluationSignature({ ...input, uid: "user-2" }, sig)).toBe(false);
    expect(verifyEvaluationSignature({ ...input, interviewId: "int-2" }, sig)).toBe(false);
  });

  it("verifies completion envelopes and rejects tampered overall scores", () => {
    const input = {
      uid: "user-1",
      interviewId: "int-1",
      overallScore: 82,
      evaluatedCount: 4,
    };
    const sig = signCompletion(input);
    expect(verifyCompletionSignature(input, sig)).toBe(true);
    expect(verifyCompletionSignature({ ...input, overallScore: 99 }, sig)).toBe(false);
    expect(verifyCompletionSignature({ ...input, evaluatedCount: 3 }, sig)).toBe(false);
  });
});
