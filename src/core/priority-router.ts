import type { Message, Role } from "dialogic";
import type { Priority } from "../domain/domain.types";
import type { Dispatcher } from "./dispatcher";

const PRIORITY_ORDER: Priority[] = [
  "critical",
  "high",
  "medium",
  "low",
  "lowest",
];

export class PriorityConsumer {
  private queues: Record<Priority, Task[]> = {
    critical: [],
    high: [],
    medium: [],
    low: [],
    lowest: [],
  };
  public running = false; // wether priority queue is still running
  autostart: boolean;

  constructor(
    private readonly dispatcher: Dispatcher,
    options?: {
      autostart?: boolean;
    },
  ) {
    this.autostart = options?.autostart ?? true;
  }

  /**
   * Enqueue a task, also handles pause/resume orders
   * @param task
   */
  enqueue(task: Task): void {
    if (task.message.priority) this.queues[task.message.priority].push(task);
    else this.queues["medium" as Priority].push(task);
    
    console.info(`[PriorityConsumer] New Task enqueued`);
    if (this.autostart && !this.isPaused) this.start();
  }

  start(): void {
    if (!this.running) this.poll();
  }

  get isEmpty(): boolean {
    return PRIORITY_ORDER.every((p) => this.queues[p].length === 0);
  }

  private async poll(): Promise<void> {
    this.running = true;
    console.info(`[PriorityConsumer] Starting priority queue polling`);

    do {
      const msg: Task | undefined = this.dequeue();
      if (!msg) continue;
      try {
        console.log(`[PriorityConsumer] Task queue running`);

        // TODO: make the call
        // this.dispatcher()
      } catch (err) {
        // TODO: dead-letter / retry logic here
        console.error(`[PriorityConsumer] Failed to handle message`, msg, err);
      }
    } while (!this.isEmpty);
    this.running = false;
  }

  private dequeue(): Task | undefined {
    for (const p of PRIORITY_ORDER) {
      const next = this.queues[p].shift();
      if (next) return next;
    }
  }

  /** Wait for priority queue to be done entirely
   * Can be used to wait a response
   */
  awaitUntilIdle(): Promise<void> {
    return new Promise((resolve) => {
      const check = setInterval(() => {
        if (!this.running && this.isEmpty) {
          clearInterval(check);
          resolve();
        }
      }, 40); // check every 10ms
    });
  }
}
