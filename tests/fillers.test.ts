import { describe, expect, it } from "vitest";
import {
  countFillerWords,
  extractEndOfAnswerFillers,
  extractRealtimeFillers,
} from "../src/shared/tracks";
import { evaluateIncrementalFillerHint } from "../src/hooks/useFillerHint";

describe("Filler word detection", () => {
  it("uses only unambiguous fillers in real-time mode", () => {
    expect(extractRealtimeFillers("Um, I would like to actually build this, uh, fast.")).toEqual([
      "um",
      "uh",
    ]);
    expect(extractRealtimeFillers("I really like TypeScript and basically use it daily.")).toEqual(
      []
    );
  });

  it("does not match substrings inside normal words like number or summer", () => {
    expect(extractRealtimeFillers("The number of summer interns grew steadily.")).toEqual([]);
    expect(countFillerWords("The number of summer interns grew steadily.")).toBe(0);
  });

  it("excludes 'would like' and 'looks like' while counting standalone filler 'like' at end of answer", () => {
    const text =
      "I would like to explain how this looks like a graph, and like, basically we used Redis.";
    const matches = extractEndOfAnswerFillers(text);
    expect([...matches].sort()).toEqual(["basically", "like"]);
    expect(countFillerWords(text)).toBe(2);
  });
});

describe("Incremental real-time filler hints", () => {
  it("inspects only newly appended transcript text, enforces 8s cooldown, and suppresses consecutive repeats", () => {
    const initialState = { lastAnalyzedLength: 0, lastHintAt: 0, lastSignature: "" };

    const t1 = "Um I designed the cache layer uh with Redis";
    const first = evaluateIncrementalFillerHint(t1, initialState, 10_000);
    expect(first.hint).toContain("uh");
    expect(first.hint).toContain("um");
    expect(first.nextState.lastAnalyzedLength).toBe(t1.length);

    // Within 8s cooldown -> no hint even if more fillers arrive
    const t2 = `${t1} erm you know sharding`;
    const cooled = evaluateIncrementalFillerHint(t2, first.nextState, 15_000);
    expect(cooled.hint).toBeNull();

    // After 8s cooldown with a different filler set -> triggers fresh hint without stale earlier words
    const t3 = `${t2} erm and you know partitioning`;
    const afterCooldown = evaluateIncrementalFillerHint(t3, cooled.nextState, 19_000);
    expect(afterCooldown.hint).toContain("erm");
    expect(afterCooldown.hint).not.toContain("um");

    // Repeating the exact same filler set immediately after cooldown is suppressed
    const t4 = `${t3} erm and you know replication`;
    const duplicate = evaluateIncrementalFillerHint(t4, afterCooldown.nextState, 28_000);
    expect(duplicate.hint).toBeNull();
  });
});
