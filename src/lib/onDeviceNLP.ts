/**
 * Browser-Side Meeting Minutes & Follow-Up Email Draft Generator
 *
 * Generates meeting minutes, action items, and follow-up email drafts in the browser
 * strictly from the saved interview questions and Gemini evaluation results.
 */

export interface ActionItem {
  id: string;
  task: string;
  category: "Technical" | "Behavioral" | "Architecture" | "Follow-up" | "Strategic";
  priority: "High" | "Medium" | "Low";
  assignee: string;
  completed: boolean;
}

export interface MeetingMinutes {
  title: string;
  timestamp: string;
  subject: string;
  difficulty: string;
  executiveSummary: string;
  keyDiscussionPoints: string[];
  demonstratedCompetencies: string[];
  actionItems: ActionItem[];
  followUpDeadlines: string[];
  confidentialityNotice: string;
}

export interface EmailTemplate {
  id: "candidate_thank_you" | "interviewer_debrief" | "action_items";
  name: string;
  description: string;
  subject: string;
  body: string;
}

interface QuestionSummaryInput {
  text: string;
  answer?: string;
  type?: string;
  evaluation?: {
    score?: number;
    feedback?: string;
    strengths?: string[] | string;
    weaknesses?: string[] | string;
    improvementTips?: string[] | string;
    starMethodCheck?: boolean;
  };
}

function toStringList(value: string[] | string | undefined): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
  if (typeof value === "string" && value.trim().length > 0) return [value.trim()];
  return [];
}

/**
 * Generates meeting minutes and action items in the browser from saved session results.
 */
export function generateLocalMinutes(
  jobTitle: string,
  subject: string,
  difficulty: string,
  questions: QuestionSummaryInput[]
): MeetingMinutes {
  const actionItems: ActionItem[] = [];
  const keyDiscussionPoints: string[] = [];
  const demonstratedCompetencies: string[] = [];

  const evaluatedQuestions = questions.filter((q) => q.evaluation !== undefined);

  questions.forEach((q, idx) => {
    const scoreText =
      typeof q.evaluation?.score === "number" ? ` (Score: ${q.evaluation.score}%)` : "";

    if (q.evaluation?.feedback) {
      keyDiscussionPoints.push(
        `Q${idx + 1} (${q.type || "General"})${scoreText}: ${q.text} — ${q.evaluation.feedback}`
      );
    } else if (q.answer && q.answer.trim().length > 0) {
      keyDiscussionPoints.push(`Q${idx + 1} (${q.type || "General"}): ${q.text}`);
    } else {
      keyDiscussionPoints.push(`Q${idx + 1} (${q.type || "General"}): ${q.text} (No answer recorded)`);
    }

    for (const strength of toStringList(q.evaluation?.strengths)) {
      if (!demonstratedCompetencies.includes(strength)) {
        demonstratedCompetencies.push(strength);
      }
    }

    const tips = toStringList(q.evaluation?.improvementTips);
    const weaknesses = toStringList(q.evaluation?.weaknesses);
    const sourceItems = tips.length > 0 ? tips : weaknesses;

    sourceItems.slice(0, 2).forEach((tip, tipIdx) => {
      if (actionItems.length < 8) {
        const category: ActionItem["category"] =
          q.type === "Behavioral"
            ? "Behavioral"
            : q.type === "System/Architecture"
            ? "Architecture"
            : "Technical";
        actionItems.push({
          id: `act-${idx + 1}-${tipIdx + 1}`,
          task: tip,
          category,
          priority:
            typeof q.evaluation?.score === "number" && q.evaluation.score < 70 ? "High" : "Medium",
          assignee: "Candidate",
          completed: false,
        });
      }
    });
  });

  if (demonstratedCompetencies.length === 0) {
    demonstratedCompetencies.push("No evaluated answers yet.");
  }

  if (actionItems.length === 0) {
    actionItems.push({
      id: "act-empty",
      task: "No evaluated answers yet. Complete and evaluate interview questions to populate specific action items.",
      category: "Follow-up",
      priority: "Low",
      assignee: "Candidate",
      completed: false,
    });
  }

  const scoredValues = evaluatedQuestions
    .map((q) => q.evaluation?.score)
    .filter((s): s is number => typeof s === "number");

  const avgScoreText =
    scoredValues.length > 0
      ? `Average evaluated score across ${scoredValues.length} question(s): ${Math.round(
          scoredValues.reduce((a, b) => a + b, 0) / scoredValues.length
        )}%.`
      : "No evaluated answers yet.";

  const executiveSummary =
    evaluatedQuestions.length > 0
      ? `Mock interview summary for the ${jobTitle} role in the ${subject} track (${difficulty.toUpperCase()} tier). ${avgScoreText} Drafted in your browser from saved question evaluations.`
      : `Mock interview record for the ${jobTitle} role in the ${subject} track (${difficulty.toUpperCase()} tier). No evaluated answers yet.`;

  return {
    title: `${jobTitle} Interview Notes & Action Items`,
    timestamp: new Date().toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    }),
    subject,
    difficulty,
    executiveSummary,
    keyDiscussionPoints,
    demonstratedCompetencies: demonstratedCompetencies.slice(0, 6),
    actionItems,
    followUpDeadlines: [
      "Within 24 Hours: Review itemized question feedback",
      "Within 48 Hours: Practice any low-scoring topics listed in action items",
      "Within 1 Week: Retake a timed session to measure progress",
    ],
    confidentialityNotice:
      "Drafted in your browser from saved results. Camera video stays in your browser; answer text was sent to our server and Google Gemini for scoring.",
  };
}

/**
 * Generates follow-up email drafts in the browser from saved session results.
 */
export function generateFollowUpEmails(
  candidateName: string,
  interviewerName: string,
  jobTitle: string,
  subject: string,
  difficulty: string,
  overallScore: number | null,
  strengths: string[],
  weaknesses: string[],
  actionItems: ActionItem[]
): EmailTemplate[] {
  const scoreDisplay = overallScore !== null ? `${overallScore}%` : "Not scored";
  const topStrength = strengths[0] || null;
  const formattedActions = actionItems
    .map((a) => `  • [${a.priority.toUpperCase()}] ${a.task} (Assignee: ${a.assignee})`)
    .join("\n");

  const strengthsSection =
    strengths.length > 0
      ? strengths.slice(0, 3).map((s) => `• ${s}`).join("\n")
      : "• No evaluated answers yet.";

  const weaknessesSection =
    weaknesses.length > 0
      ? weaknesses.slice(0, 3).map((w) => `• ${w}`).join("\n")
      : "• No evaluated answers yet.";

  const recommendationLine =
    overallScore === null
      ? "NOT SCORED YET"
      : overallScore >= 75
      ? "STRONG PROGRESS"
      : overallScore >= 60
      ? "SOLID FOUNDATION — REVIEW FEEDBACK AREAS"
      : "NEEDS FURTHER PRACTICE";

  return [
    {
      id: "candidate_thank_you",
      name: "Candidate Thank You Note",
      description: "Send within 24 hours to thank your interviewer and recap next steps.",
      subject: `Thank You – ${jobTitle} Interview Follow-up | ${candidateName || "Candidate"}`,
      body: `Hi ${interviewerName || "Interview Team"},

Thank you for taking the time to speak with me regarding the ${jobTitle} position (${subject}).

${
  topStrength
    ? `I appreciated the opportunity to discuss areas where my background aligns, including ${topStrength}.`
    : `I appreciated the opportunity to walk through the role expectations and technical topics.`
}

Key follow-up items I noted from our conversation:
${formattedActions}

Please let me know if I can share any additional details or work samples. I look forward to hearing from you.

Best regards,
${candidateName || "Candidate"}`,
    },
    {
      id: "interviewer_debrief",
      name: "Session Debrief Summary",
      description: "Structured summary of your saved score, strengths, and focus areas.",
      subject: `Interview Practice Summary: ${candidateName || "Candidate"} – ${jobTitle} (${scoreDisplay})`,
      body: `Practice Session Summary

Candidate: ${candidateName || "Candidate"}
Role: ${jobTitle} (${subject} — ${difficulty.toUpperCase()} tier)
Overall Score: ${scoreDisplay}

STRENGTHS NOTED IN EVALUATIONS:
${strengthsSection}

AREAS FOR IMPROVEMENT:
${weaknessesSection}

ACTION ITEMS:
${formattedActions}

SUMMARY STATUS: ${recommendationLine}`,
    },
    {
      id: "action_items",
      name: "Study Plan & Action Checklist",
      description: "Self-study checklist generated from your evaluated answers.",
      subject: `Study Action Plan – ${jobTitle} [${subject}]`,
      body: `Practice Study Plan (${new Date().toLocaleDateString()})

Target Role: ${jobTitle} (${difficulty.toUpperCase()} tier)
Track: ${subject}
Overall Score: ${scoreDisplay}

ACTION ITEMS FROM EVALUATED ANSWERS:
${formattedActions}

SUGGESTED NEXT STEPS:
• Review each question transcript and evaluator note
• Re-practice weaker answers using the STAR framework
• Run another timed session to track improvement`,
    },
  ];
}
