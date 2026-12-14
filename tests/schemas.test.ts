import { describe, expect, it } from "vitest";
import {
  clampDimensions,
  computeJdKeywordCoverage,
  computeWeightedScore,
  evaluateAnswerRequestSchema,
  generateQuestionsRequestSchema,
} from "../src/shared/schemas";
import { INTERVIEW_TRACK_NAMES } from "../src/shared/tracks";

describe("Request Zod schemas", () => {
  it("accepts a valid preset track questions request", () => {
    const parsed = generateQuestionsRequestSchema.safeParse({
      jobTitle: "Backend Engineer",
      jobDescription: "Build distributed APIs in Node.js and PostgreSQL.",
      subject: INTERVIEW_TRACK_NAMES[0],
      isCustomTrack: false,
      difficulty: "hard",
      questionCount: 6,
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects an unknown preset track when isCustomTrack is false", () => {
    const parsed = generateQuestionsRequestSchema.safeParse({
      jobTitle: "Backend Engineer",
      subject: "Made Up Track",
      isCustomTrack: false,
      difficulty: "medium",
    });
    expect(parsed.success).toBe(false);
  });

  it("accepts a custom track when isCustomTrack is true", () => {
    const parsed = generateQuestionsRequestSchema.safeParse({
      jobTitle: "Bioinformatics Engineer",
      subject: "Computational Genomics & Pipelines",
      isCustomTrack: true,
      difficulty: "medium",
      questionCount: 5,
    });
    expect(parsed.success).toBe(true);
  });

  it("enforces max length limits on evaluateAnswerRequestSchema", () => {
    const parsed = evaluateAnswerRequestSchema.safeParse({
      question: "Explain CAP theorem",
      questionType: "Technical",
      answer: "a".repeat(5001),
      jobTitle: "Engineer",
      subject: INTERVIEW_TRACK_NAMES[0],
      difficulty: "hard",
    });
    expect(parsed.success).toBe(false);
  });
});

describe("Weighted Rubric v2 scoring", () => {
  it("weights technicalAccuracy higher for Technical questions than Behavioral", () => {
    const dims = {
      relevance: 80,
      technicalAccuracy: 100,
      structure: 60,
      communication: 60,
      impact: 60,
    };
    const techScore = computeWeightedScore(dims, "Technical");
    const behavioralScore = computeWeightedScore(dims, "Behavioral");
    expect(techScore).toBeGreaterThan(behavioralScore);
  });

  it("weights structure and impact higher for Behavioral questions", () => {
    const dims = {
      relevance: 80,
      technicalAccuracy: 50,
      structure: 100,
      communication: 90,
      impact: 100,
    };
    const behavioralScore = computeWeightedScore(dims, "Behavioral");
    const techScore = computeWeightedScore(dims, "Technical");
    expect(behavioralScore).toBeGreaterThan(techScore);
  });

  it("clamps out-of-range dimension scores safely into 0..100", () => {
    const clamped = clampDimensions({
      relevance: 150,
      technicalAccuracy: -20,
      structure: 74.6,
      communication: Number.NaN,
      impact: 88,
    });
    expect(clamped).toEqual({
      relevance: 100,
      technicalAccuracy: 0,
      structure: 75,
      communication: 0,
      impact: 88,
    });
  });
});

describe("JD keyword coverage", () => {
  it("measures overlap between job description keywords and answers", () => {
    const jd = "Design resilient Kubernetes microservices with PostgreSQL, Redis, and Terraform.";
    const answers = ["I deployed microservices on Kubernetes and tuned PostgreSQL queries."];
    const coverage = computeJdKeywordCoverage(jd, answers);
    expect(coverage.matched).toContain("kubernetes");
    expect(coverage.matched).toContain("postgresql");
    expect(coverage.missing).toContain("terraform");
    expect(coverage.coveragePct).toBeGreaterThan(0);
    expect(coverage.coveragePct).toBeLessThan(100);
  });
});
