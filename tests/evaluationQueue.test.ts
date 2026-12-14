import { describe, expect, it } from "vitest";
import { AsyncEvaluationQueue } from "../src/lib/evaluationQueue";
import type { AnswerStatus } from "../src/shared/schemas";

describe("AsyncEvaluationQueue", () => {
  it("caps concurrency at 2 and processes queued items to done", async () => {
    let active = 0;
    let peakActive = 0;
    const completedResults: Record<string, number> = {};
    const transitions: Array<{ id: string; status: AnswerStatus }> = [];

    const queue = new AsyncEvaluationQueue<number>({
      concurrency: 2,
      maxRetries: 1,
      baseDelayMs: 5,
      onStatusChange: (id, status, result) => {
        transitions.push({ id, status });
        if (status === "done" && typeof result === "number") {
          completedResults[id] = result;
        }
      },
    });

    const makeTask = (id: string, value: number) => ({
      id,
      run: async () => {
        active += 1;
        peakActive = Math.max(peakActive, active);
        await new Promise((r) => setTimeout(r, 15));
        active -= 1;
        return value;
      },
    });

    queue.enqueue(makeTask("q-1", 10));
    queue.enqueue(makeTask("q-2", 20));
    queue.enqueue(makeTask("q-3", 30));
    queue.enqueue(makeTask("q-4", 40));

    await queue.waitForIdle();
    expect(completedResults).toEqual({ "q-1": 10, "q-2": 20, "q-3": 30, "q-4": 40 });
    expect(peakActive).toBeLessThanOrEqual(2);
    expect(transitions.filter((t) => t.status === "done")).toHaveLength(4);
  });

  it("retries up to maxRetries and allows manual retry after failure", async () => {
    let attempts = 0;
    const statuses: AnswerStatus[] = [];

    const queue = new AsyncEvaluationQueue<string>({
      concurrency: 2,
      maxRetries: 2,
      baseDelayMs: 5,
      onStatusChange: (_id, status) => statuses.push(status),
    });

    queue.enqueue({
      id: "q-flaky",
      run: async () => {
        attempts += 1;
        if (attempts <= 3) {
          throw new Error("Transient AI error");
        }
        return "ok";
      },
    });

    await queue.waitForIdle();
    expect(attempts).toBe(3); // 1 initial + 2 retries
    expect(statuses[statuses.length - 1]).toBe("failed");
    expect(queue.getStatus("q-flaky")).toBe("failed");

    // Manual retry succeeds on attempt 4
    expect(queue.retry("q-flaky")).toBe(true);
    await queue.waitForIdle();
    expect(attempts).toBe(4);
    expect(queue.getStatus("q-flaky")).toBe("done");
  });
});
