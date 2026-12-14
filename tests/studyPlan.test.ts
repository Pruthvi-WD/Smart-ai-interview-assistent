import { describe, expect, it } from "vitest";
import { formatStudyPlanAsText, generateStudyPlan } from "../src/shared/studyPlan";

describe("Personalised Study Plan generator", () => {
  it("prioritizes weakest topics first and builds 24h, 48h, and 1-week milestones", () => {
    const plan = generateStudyPlan(
      "Staff Backend Engineer",
      "Software Engineering & Architecture",
      "hard",
      66,
      [
        {
          id: "q-1",
          text: "Explain distributed locks",
          type: "System/Architecture",
          skill: "Distributed Consensus",
          evaluation: {
            score: 48,
            feedback: "Covered basics but missed fencing tokens.",
            strengths: ["Mentioned TTL expiration"],
            weaknesses: ["Missed fencing tokens and split-brain behavior"],
            improvementTips: ["Explain Redlock limitations and fencing tokens"],
            starMethodCheck: false,
          },
        },
        {
          id: "q-2",
          text: "Tell me about a production incident",
          type: "Behavioral",
          skill: "Incident Response",
          evaluation: {
            score: 85,
            feedback: "Strong incident response narrative.",
            strengths: ["Clear timeline and root cause"],
            weaknesses: ["Could tighten timeline"],
            improvementTips: ["Quantify MTTR reduction"],
            starMethodCheck: true,
          },
        },
      ]
    );

    expect(plan.prioritizedTopics).toHaveLength(2);
    expect(plan.prioritizedTopics[0].topic).toBe("Distributed Consensus");
    expect(plan.prioritizedTopics[0].priority).toBe("High");
    expect(plan.prioritizedTopics[1].priority).toBe("Low");
    expect(plan.milestones.map((m) => m.horizon)).toEqual(["24 Hours", "48 Hours", "1 Week"]);

    const formatted = formatStudyPlanAsText(plan);
    expect(formatted).toContain("Staff Backend Engineer Personalised Study Plan");
    expect(formatted).toContain("[HIGH] Distributed Consensus (48%)");
  });
});
