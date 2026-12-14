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

export const FILLER_WORD_REGEX = /\b(um|uh|erm|like|you know|basically|actually)\b/gi;

export function countFillerWords(text: string): number {
  if (!text) return 0;
  const matches = text.match(FILLER_WORD_REGEX);
  return matches ? matches.length : 0;
}
