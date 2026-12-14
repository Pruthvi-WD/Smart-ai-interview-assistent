import type { Evaluation, QuestionItem } from "./schemas";

export interface StudyTopic {
  id: string;
  topic: string;
  category: string;
  priority: "High" | "Medium" | "Low";
  currentScore: number | null;
  reason: string;
  tips: string[];
  completed: boolean;
}

export interface StudyMilestone {
  horizon: "24 Hours" | "48 Hours" | "1 Week";
  tasks: string[];
}

export interface StudyPlan {
  title: string;
  generatedAt: string;
  targetRole: string;
  subject: string;
  difficulty: string;
  overallScore: number | null;
  summary: string;
  prioritizedTopics: StudyTopic[];
  tips: string[];
  milestones: StudyMilestone[];
  privacyNote: string;
}

export interface StudyPlanQuestionInput {
  id: string;
  text: string;
  type: QuestionItem["type"];
  skill?: string;
  answer?: string;
  evaluation?: Evaluation;
}

function toStringArray(value: string[] | string | undefined): string[] {
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      .map((item) => item.trim());
  }
  if (typeof value === "string" && value.trim().length > 0) {
    return [value.trim()];
  }
  return [];
}

export function generateStudyPlan(
  jobTitle: string,
  subject: string,
  difficulty: string,
  overallScore: number | null,
  questions: StudyPlanQuestionInput[]
): StudyPlan {
  const scoredQuestions = questions
    .map((q) => ({
      question: q,
      score: typeof q.evaluation?.score === "number" ? q.evaluation.score : null,
    }))
    .sort((a, b) => {
      if (a.score === null && b.score === null) return 0;
      if (a.score === null) return 1;
      if (b.score === null) return -1;
      return a.score - b.score;
    });

  const prioritizedTopics: StudyTopic[] = [];
  const allTips: string[] = [];

  for (const { question, score } of scoredQuestions) {
    const weaknesses = toStringArray(question.evaluation?.weaknesses);
    const tips = toStringArray(question.evaluation?.improvementTips);

    for (const tip of tips) {
      if (!allTips.includes(tip)) {
        allTips.push(tip);
      }
    }

    const priority: StudyTopic["priority"] =
      score === null || score < 60 ? "High" : score < 80 ? "Medium" : "Low";

    const topicLabel = question.skill?.trim() || `${question.type} Fundamentals`;
    const reason =
      weaknesses[0] ||
      (score === null
        ? "This question has not been scored yet."
        : score < 70
        ? `Scored ${score}% — needs stronger depth and structure.`
        : `Scored ${score}% — reinforce edge cases and measurable impact.`);

    prioritizedTopics.push({
      id: `topic-${question.id}`,
      topic: topicLabel,
      category: question.type,
      priority,
      currentScore: score,
      reason,
      tips: tips.slice(0, 3),
      completed: false,
    });
  }

  const highTopics = prioritizedTopics.filter((t) => t.priority === "High");
  const mediumTopics = prioritizedTopics.filter((t) => t.priority === "Medium");

  const milestones: StudyMilestone[] = [
    {
      horizon: "24 Hours",
      tasks:
        highTopics.length > 0
          ? highTopics
              .slice(0, 3)
              .map(
                (t) =>
                  `Review feedback and model answer outline for "${t.topic}" (${t.category}).`
              )
          : [
              "Review every question's evaluator notes and improved answer comparison.",
              "Note 2–3 concrete metrics or project stories you can reuse.",
            ],
    },
    {
      horizon: "48 Hours",
      tasks:
        allTips.length > 0
          ? allTips.slice(0, 3).map((tip) => `Practice aloud: ${tip}`)
          : mediumTopics.length > 0
          ? mediumTopics
              .slice(0, 2)
              .map((t) => `Draft a concise 90-second STAR outline for "${t.topic}".`)
          : ["Re-record your lowest-scoring answers with a target pace of 120–160 WPM."],
    },
    {
      horizon: "1 Week",
      tasks: [
        `Use "Retry Weakest Questions" to re-test your bottom 3 areas for ${jobTitle}.`,
        `Run a full ${difficulty.toUpperCase()} mock session in ${subject} and compare dimension scores.`,
      ],
    },
  ];

  const evaluatedCount = scoredQuestions.filter((item) => item.score !== null).length;
  const summary =
    evaluatedCount > 0
      ? `Built from ${evaluatedCount} evaluated response${evaluatedCount === 1 ? "" : "s"} for ${jobTitle} (${subject}, ${difficulty.toUpperCase()}). ${
          highTopics.length > 0
            ? `Focus first on ${highTopics.length} high-priority gap${highTopics.length === 1 ? "" : "s"}.`
            : "Your baseline is solid; concentrate on tightening delivery and edge cases."
        }`
      : `No answers have been evaluated yet for ${jobTitle}. Evaluate your recorded responses to populate a tailored study plan.`;

  return {
    title: `${jobTitle} Personalised Study Plan`,
    generatedAt: new Date().toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    }),
    targetRole: jobTitle,
    subject,
    difficulty,
    overallScore,
    summary,
    prioritizedTopics,
    tips: allTips.slice(0, 8),
    milestones,
    privacyNote:
      "Generated in your browser from your saved Gemini evaluations. Camera video stays in your browser.",
  };
}

export function formatStudyPlanAsText(plan: StudyPlan): string {
  const lines: string[] = [
    plan.title,
    `Role: ${plan.targetRole} | Track: ${plan.subject} | Difficulty: ${plan.difficulty.toUpperCase()}`,
    `Overall Score: ${plan.overallScore !== null ? `${plan.overallScore}%` : "Not scored"}`,
    "",
    "SUMMARY",
    plan.summary,
    "",
    "PRIORITISED TOPICS",
  ];

  if (plan.prioritizedTopics.length === 0) {
    lines.push("  - No topics recorded yet.");
  } else {
    for (const topic of plan.prioritizedTopics) {
      const scoreText = topic.currentScore !== null ? ` (${topic.currentScore}%)` : "";
      lines.push(`  - [${topic.priority.toUpperCase()}] ${topic.topic}${scoreText}: ${topic.reason}`);
      for (const tip of topic.tips) {
        lines.push(`      * ${tip}`);
      }
    }
  }

  lines.push("", "SCHEDULED MILESTONES");
  for (const milestone of plan.milestones) {
    lines.push(`  ${milestone.horizon}:`);
    for (const task of milestone.tasks) {
      lines.push(`    - ${task}`);
    }
  }

  return lines.join("\n");
}
