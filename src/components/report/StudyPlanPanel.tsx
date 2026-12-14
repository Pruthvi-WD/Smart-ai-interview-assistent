import { useState } from "react";
import { Button } from "@/components/ui/button";
import { BookOpen, Check, Copy, Printer } from "lucide-react";
import { formatStudyPlanAsText, type StudyPlan, type StudyTopic } from "@/shared/studyPlan";
import { toast } from "sonner";

interface StudyPlanPanelProps {
  studyPlan: StudyPlan;
}

export default function StudyPlanPanel({ studyPlan }: StudyPlanPanelProps) {
  const [topics, setTopics] = useState<StudyTopic[]>(studyPlan.prioritizedTopics);
  const [copied, setCopied] = useState(false);

  const toggleTopic = (id: string) => {
    setTopics((prev) =>
      prev.map((item) => (item.id === id ? { ...item, completed: !item.completed } : item))
    );
  };

  const handleCopy = () => {
    const text = formatStudyPlanAsText({ ...studyPlan, prioritizedTopics: topics });
    void navigator.clipboard.writeText(text);
    setCopied(true);
    toast.success("Study plan copied to clipboard!");
    setTimeout(() => setCopied(false), 2500);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="editorial-card rounded-2xl p-7 sm:p-10 space-y-8">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-5 border-b border-[#1F2222] pb-6">
        <div className="space-y-1.5">
          <div className="index-label">PERSONALISED STUDY PLAN</div>
          <h2 className="text-3xl font-editorial text-[#F5F3EF]">{studyPlan.title}</h2>
          <p className="text-xs text-[#CBC8C1]">{studyPlan.privacyNote}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 no-print shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleCopy}
            className="editorial-btn-subtle rounded-full text-xs font-medium h-9 px-4 cursor-pointer"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 mr-1.5 text-[#C8FF00]" />
            ) : (
              <Copy className="w-3.5 h-3.5 mr-1.5" />
            )}
            {copied ? "Copied!" : "Copy Plan"}
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handlePrint}
            className="editorial-btn-primary rounded-full text-xs font-semibold h-9 px-4 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 mr-1.5" />
            Print / Save PDF
          </Button>
        </div>
      </div>

      <div className="space-y-2.5">
        <div className="index-label">FOCUS SUMMARY</div>
        <p className="text-xs sm:text-sm text-[#F5F3EF] leading-relaxed bg-[#050606] p-5 rounded-xl border border-[#1F2222]">
          {studyPlan.summary}
        </p>
      </div>

      {/* Prioritized Topics */}
      <div className="space-y-3.5">
        <div className="flex items-center justify-between">
          <h3 className="index-label flex items-center gap-2">
            <BookOpen className="w-3.5 h-3.5 text-[#C8FF00]" />
            Prioritised Weak Topics ({topics.length})
          </h3>
          <span className="text-[11px] text-[#9A9891] font-mono">Click to check off</span>
        </div>

        <div className="space-y-3">
          {topics.map((topic) => (
            <button
              type="button"
              key={topic.id}
              onClick={() => toggleTopic(topic.id)}
              className={`w-full text-left p-5 rounded-xl border transition-colors flex items-start justify-between gap-4 cursor-pointer print-break-avoid ${
                topic.completed
                  ? "bg-[#C8FF00]/10 border-[#C8FF00]/50 opacity-90"
                  : "bg-[#050606] border-[#1F2222] hover:bg-[#151818] hover:border-[#C8FF00]/60"
              }`}
            >
              <div className="flex items-start gap-3.5">
                <div
                  className={`w-5 h-5 mt-0.5 rounded-md flex items-center justify-center border shrink-0 transition-colors ${
                    topic.completed
                      ? "bg-[#C8FF00] border-[#B5E600] text-[#050606]"
                      : "border-[#2E3333] bg-[#0E1010]"
                  }`}
                >
                  {topic.completed && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                </div>
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`text-sm font-semibold ${
                        topic.completed ? "line-through text-[#9A9891]" : "text-[#F5F3EF]"
                      }`}
                    >
                      {topic.topic}
                    </span>
                    <span className="text-[10px] py-0.5 px-2 rounded-full bg-[#0E1010] border border-[#2E3333] text-[#F5F3EF] font-mono">
                      {topic.category}
                    </span>
                    {topic.currentScore !== null && (
                      <span className="text-[11px] font-mono text-[#9A9891] tabular-nums">
                        Score: {topic.currentScore}%
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#CBC8C1] leading-relaxed">{topic.reason}</p>
                  {topic.tips.length > 0 && (
                    <ul className="text-[11px] text-[#CBC8C1] list-disc pl-4 space-y-1 pt-1">
                      {topic.tips.map((tip, idx) => (
                        <li key={idx}>{tip}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <span
                className={`text-[10px] font-mono uppercase px-2.5 py-0.5 rounded-full shrink-0 border ${
                  topic.priority === "High"
                    ? "bg-[#FF5A4E]/12 text-[#FF7B72] border-[#FF5A4E]/40"
                    : topic.priority === "Medium"
                    ? "bg-[#F5F3EF]/10 text-[#F5F3EF] border-[#F5F3EF]/30"
                    : "bg-[#C8FF00]/12 text-[#C8FF00] border-[#C8FF00]/40"
                }`}
              >
                {topic.priority}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* 24h / 48h / 1 Week Practice Goals */}
      <div className="space-y-3.5 pt-2">
        <div className="index-label">24-HOUR, 48-HOUR &amp; 1-WEEK PRACTICE GOALS</div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {studyPlan.milestones.map((milestone) => (
            <div
              key={milestone.horizon}
              className="p-5 rounded-xl bg-[#050606] border border-[#1F2222] space-y-3 print-break-avoid"
            >
              <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#C8FF00] text-[#050606] font-semibold font-mono text-[10px] uppercase tracking-[0.08em]">
                {milestone.horizon}
              </span>
              <ul className="space-y-2 text-xs text-[#CBC8C1] list-disc pl-4 leading-relaxed">
                {milestone.tasks.map((task, idx) => (
                  <li key={idx}>{task}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
