// app/task-queue.ts
type Task = () => Promise<void>;
type Entry = { task: Task; priority: number; seq: number };

export class TaskQueue {
  private entries: Entry[] = [];
  private running = 0;
  private seq = 0;

  constructor(private concurrency = 1) {}

  enqueue(task: Task, priority = 0): void {
    this.entries.push({ task, priority, seq: this.seq++ });
    // higher priority first, then FIFO
    this.entries.sort((a, b) => b.priority - a.priority || a.seq - b.seq);
    this.pump();
  }

  private pump(): void {
    while (this.running < this.concurrency && this.entries.length > 0) {
      const { task } = this.entries.shift()!;
      void this.run(task);
    }
  }

  private async run(task: Task): Promise<void> {
    this.running++;
    try {
      await task();
    } catch (err) {
      console.error("queue task failed", err); // last resort, tasks should handle their own errors
    } finally {
      this.running--;
      this.pump();
    }
  }
}