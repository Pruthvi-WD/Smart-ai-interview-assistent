export interface InterviewTrackDefinition {
  id: string;
  name: string;
  category: string;
  defaultTitle: string;
  description: string;
  skills: string[];
}

export const INTERVIEW_TRACKS: readonly InterviewTrackDefinition[] = [
  {
    id: "swe",
    name: "Software Engineering & Architecture",
    category: "Engineering",
    defaultTitle: "Senior Full-Stack Architect",
    description: "System design, distributed concurrency, microservices, and database optimization.",
    skills: ["System Design", "Distributed Systems", "API Architecture", "Performance"],
  },
  {
    id: "ai_ml",
    name: "AI, Data Science & Machine Learning",
    category: "AI / Data",
    defaultTitle: "Lead AI / ML Systems Engineer",
    description: "LLM engineering, model evaluation, MLOps, statistical inference, and vector search.",
    skills: ["LLM Workflows", "MLOps", "Model Fine-Tuning", "Vector DBs"],
  },
  {
    id: "pm",
    name: "Product Management & Strategy",
    category: "Product",
    defaultTitle: "Principal Product Manager",
    description: "Product discovery, KPI metrics, execution roadmaps, monetization, and UX strategy.",
    skills: ["Product Sense", "Execution Metrics", "Trade-Offs", "User Empathy"],
  },
  {
    id: "cloud_devops",
    name: "Cloud, DevOps & Site Reliability",
    category: "Infrastructure",
    defaultTitle: "Senior DevOps / SRE Specialist",
    description: "Kubernetes, CI/CD pipelines, multi-cloud resilience, IAC, and disaster recovery.",
    skills: ["Kubernetes", "AWS / GCP", "Chaos Engineering", "Observability"],
  },
  {
    id: "security",
    name: "Cybersecurity & Cloud Defense",
    category: "Security",
    defaultTitle: "Lead Information Security Engineer",
    description: "Zero Trust architecture, threat modeling, incident triage, cryptography, and compliance.",
    skills: ["Zero Trust", "Threat Modeling", "Pen Testing", "AppSec"],
  },
  {
    id: "finance",
    name: "Finance, FinTech & Quantitative",
    category: "Finance",
    defaultTitle: "Quantitative Financial Analyst",
    description: "Algorithmic risk modeling, valuation frameworks, compliance, and ledger architectures.",
    skills: ["Risk Modeling", "Valuation", "FinTech APIs", "Ledger Design"],
  },
  {
    id: "leadership",
    name: "Executive Leadership & Behavioral",
    category: "Leadership",
    defaultTitle: "Engineering Director / VP",
    description: "Team scaling, cross-functional stakeholder alignment, culture, and conflict resolution.",
    skills: ["STAR Method", "Crisis Management", "Organizational Scaling", "Mentorship"],
  },
] as const;

export const INTERVIEW_TRACK_NAMES = [
  "Software Engineering & Architecture",
  "AI, Data Science & Machine Learning",
  "Product Management & Strategy",
  "Cloud, DevOps & Site Reliability",
  "Cybersecurity & Cloud Defense",
  "Finance, FinTech & Quantitative",
  "Executive Leadership & Behavioral",
] as const;

export type InterviewTrackName = (typeof INTERVIEW_TRACK_NAMES)[number];

export type DifficultyLevel = "easy" | "medium" | "hard";

export const DIFFICULTY_TIME_LIMITS: Record<DifficultyLevel, number> = {
  easy: 90,
  medium: 120,
  hard: 180,
};

export const DEFAULT_QUESTION_COUNTS: Record<DifficultyLevel, number> = {
  easy: 4,
  medium: 5,
  hard: 6,
};

export const FOLLOWUP_TIME_LIMIT_SECONDS = 60;

export const SPEECH_LANGUAGES = [
  { code: "en-US", label: "English (US)" },
  { code: "en-GB", label: "English (UK)" },
  { code: "en-IN", label: "English (India)" },
  { code: "en-AU", label: "English (Australia)" },
  { code: "en-CA", label: "English (Canada)" },
  { code: "es-ES", label: "Spanish (Spain)" },
  { code: "fr-FR", label: "French (France)" },
  { code: "de-DE", label: "German (Germany)" },
] as const;

export type SpeechLanguageCode = (typeof SPEECH_LANGUAGES)[number]["code"];

export const REALTIME_FILLER_REGEX = /\b(um|uh|erm|you know)\b/gi;
const END_OF_ANSWER_CORE_FILLER_REGEX = /\b(um|uh|erm|you know|basically|actually)\b/gi;
// Exclude common non-filler verb/idiom constructions before "like"
const NON_FILLER_LIKE_PREFIX =
  /\b(?:would|looks|look|looked|looking|seems|seem|seemed|feels|feel|felt|sounds|sound|sounded|acts|act|acted|something|anything|nothing|more|much|just\s+doesn't|don't|doesn't|didn't|really|also|to)\s+$/i;

export function extractRealtimeFillers(text: string): string[] {
  if (!text) return [];
  const matches = text.match(REALTIME_FILLER_REGEX);
  return matches ? matches.map((word) => word.toLowerCase()) : [];
}

export function extractEndOfAnswerFillers(text: string): string[] {
  if (!text) return [];
  const found: string[] = [];

  const coreMatches = text.match(END_OF_ANSWER_CORE_FILLER_REGEX);
  if (coreMatches) {
    for (const match of coreMatches) {
      found.push(match.toLowerCase());
    }
  }

  const likeRegex = /\blike\b/gi;
  let likeMatch: RegExpExecArray | null;
  while ((likeMatch = likeRegex.exec(text)) !== null) {
    const prefixWindow = text.slice(Math.max(0, likeMatch.index - 24), likeMatch.index);
    if (!NON_FILLER_LIKE_PREFIX.test(prefixWindow)) {
      found.push("like");
    }
  }

  return found;
}

export function countFillerWords(text: string): number {
  return extractEndOfAnswerFillers(text).length;
}
