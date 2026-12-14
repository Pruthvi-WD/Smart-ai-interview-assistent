export type QueueItemStatus = "submitted" | "evaluating" | "done" | "failed";

export interface QueueTask<T> {
  id: string;
  run: () => Promise<T>;
}

export interface EvaluationQueueOptions<T> {
  concurrency?: number;
  maxRetries?: number;
  baseDelayMs?: number;
  onStatusChange?: (id: string, status: QueueItemStatus, result?: T, error?: Error) => void;
}

export class AsyncEvaluationQueue<T> {
  private readonly concurrency: number;
  private readonly maxRetries: number;
  private readonly baseDelayMs: number;
  private readonly onStatusChange?: (
    id: string,
    status: QueueItemStatus,
    result?: T,
    error?: Error
  ) => void;

  private activeCount = 0;
  private pending: QueueTask<T>[] = [];
  private tasksById = new Map<string, QueueTask<T>>();
  private statusById = new Map<string, QueueItemStatus>();
  private idleResolvers: Array<() => void> = [];

  constructor(options: EvaluationQueueOptions<T> = {}) {
    this.concurrency = options.concurrency ?? 2;
    this.maxRetries = options.maxRetries ?? 2;
    this.baseDelayMs = options.baseDelayMs ?? 800;
    this.onStatusChange = options.onStatusChange;
  }

  enqueue(task: QueueTask<T>): void {
    this.tasksById.set(task.id, task);
    this.statusById.set(task.id, "submitted");
    this.onStatusChange?.(task.id, "submitted");
    this.pending = this.pending.filter((t) => t.id !== task.id);
    this.pending.push(task);
    this.drain();
  }

  retry(id: string): boolean {
    const task = this.tasksById.get(id);
    if (!task) return false;
    this.enqueue(task);
    return true;
  }

  getStatus(id: string): QueueItemStatus | undefined {
    return this.statusById.get(id);
  }

  isIdle(): boolean {
    return this.activeCount === 0 && this.pending.length === 0;
  }

  waitForIdle(): Promise<void> {
    if (this.isIdle()) return Promise.resolve();
    return new Promise<void>((resolve) => {
      this.idleResolvers.push(resolve);
    });
  }

  private drain(): void {
    while (this.activeCount < this.concurrency && this.pending.length > 0) {
      const next = this.pending.shift();
      if (!next) break;
      this.activeCount++;
      void this.executeTask(next);
    }

    if (this.isIdle()) {
      const resolvers = this.idleResolvers.splice(0);
      for (const resolve of resolvers) resolve();
    }
  }

  private async executeTask(task: QueueTask<T>): Promise<void> {
    this.statusById.set(task.id, "evaluating");
    this.onStatusChange?.(task.id, "evaluating");

    let lastError: Error = new Error("Evaluation failed");

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const result = await task.run();
        this.statusById.set(task.id, "done");
        this.onStatusChange?.(task.id, "done", result);
        this.activeCount--;
        this.drain();
        return;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        if (attempt < this.maxRetries) {
          const delay = this.baseDelayMs * Math.pow(2, attempt);
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
      }
    }

    this.statusById.set(task.id, "failed");
    this.onStatusChange?.(task.id, "failed", undefined, lastError);
    this.activeCount--;
    this.drain();
  }
}
