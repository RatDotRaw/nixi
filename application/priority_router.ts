import type { Message, TurnContext, Role } from "dialogic";
import type { Priority, RPCResponse, Task } from "../types/domain.types";
import type { TaskRouter } from "./task_router";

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
  public isPaused = false; // wether priority queue is/will be paused
  private mustStop = false;
  autostart: boolean;
  autostop: boolean;

  constructor(
    private readonly taskRouter: TaskRouter,
    options?: {
      autostart?: boolean;
      autostop?: boolean;
    },
  ) {
    this.autostart = options?.autostart ?? true;
    this.autostop = options?.autostop ?? true;
  }

  /**
   * Enqueue a task, also handles pause/resume orders
   * @param task
   */
  enqueue(task: Task): void {
    if (task.message.type.toLocaleLowerCase() === "pause") this.stop();
    else if (task.message.type.toLocaleLowerCase() === "resume") this.start();
    else {
      if (task.message.priority) this.queues[task.message.priority].push(task);
      else this.queues["medium" as Priority].push(task);
      
      console.info(`[PriorityConsumer] New Task enqueued`);
      if (this.autostart && !this.isPaused) this.start();
    }
  }

  start(): void {
    this.mustStop = false; // reset stop flag so restart works
    this.isPaused = false;
    if (!this.running) this.poll();
  }

  stop(): void {
    this.isPaused = true;
    this.mustStop = true;
  }

  get isEmpty(): boolean {
    return PRIORITY_ORDER.every((p) => this.queues[p].length === 0);
  }

  private async poll(): Promise<void> {
    if (this.mustStop) {
      this.running = false;
      return;
    }

    this.running = true;
    console.info(`[PriorityConsumer] Starting priority queue polling`);

    do {
      const msg: Task | undefined = this.dequeue();
      if (!msg) continue;
      try {
        console.log(`[PriorityConsumer] Task queue running`);
        let result: RPCResponse | undefined;
        // route message to correct function call
        const msgType = msg.message.type;

        switch (msgType) {
          case "chatCompletion":
            result = await this.chatCompletion(msg);
            break;
          case "chatStreamCompletion":
            await this.chatStreamCompletion(msg, msg.replyTo);
            break;
          default:
            console.warn(
              `[PriorityConsumer] Task with no valid type, received: ${msg.message.type}`,
            );
        }

        // send result back using msg.replyTo
        if (!(typeof result === "undefined") && msg.replyTo)
          await msg.replyTo(result);
      } catch (err) {
        // TODO: dead-letter / retry logic here
        console.error(`[PriorityConsumer] Failed to handle message`, msg, err);
      }
    } while (!this.mustStop && !this.isEmpty);
    if (this.autostop) this.running = false;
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

  // ---

  async chatCompletion(msg: Task): Promise<RPCResponse> {
    // Basic guard: must be a non-null object
    const payload = msg.message.payload;
    if (typeof payload !== "object" || payload === null)
      throw new Error("Missing or invalid parameters: " + String(payload));
    const payloadObj = payload as Record<string, unknown>; // Safe cast for quick access

    let respMsg: TurnContext;
    if (payloadObj.content === undefined && payloadObj.role === undefined) {
      respMsg = await this.agent.act(); // no imput, trigger only
    } else {
      if (
        payloadObj.content === undefined ||
        typeof payloadObj.content !== "string"
      )
        throw new Error("Content is not set correctly");
      if (payloadObj.role === undefined || typeof payloadObj.role !== "string")
        throw new Error("Role is not set correctly");
      const queryMsg: Message = {
        content: payloadObj.content,
        staticRole: payloadObj.role as Role,
      };

      respMsg = await this.agent.act(queryMsg); // with user message
    }

    const rpcResponse: RPCResponse = {
      success: true,
      done: true,
      result: respMsg,
    };

    return rpcResponse;
  }

  async chatStreamCompletion(
    msg: Task,
    replyTo: (response: RPCResponse) => Promise<void>,
  ) {
    // Basic guard: must be a non-null object
    const payload = msg.message.payload;
    if (typeof payload !== "object" || payload === null)
      throw new Error("Missing or invalid parameters: " + String(payload));
    const payloadObj = payload as Record<string, unknown>; // Safe cast for quick access

    const rpcResponse: RPCResponse = {
      success: true,
      done: false,
    };

    if (payloadObj.content === undefined && payloadObj.role === undefined) {
      for await (const resp of this.agent.actStream()) {
        // no imput, trigger only
        rpcResponse.done = resp.isComplete;
        rpcResponse.result = resp;
        replyTo(rpcResponse);
      }
    } else {
      if (
        payloadObj.content === undefined ||
        typeof payloadObj.content !== "string"
      )
        throw new Error("Content is not set correctly");
      if (payloadObj.role === undefined || typeof payloadObj.role !== "string")
        throw new Error("Role is not set correctly");
      const queryMsg: Message = {
        content: payloadObj.content,
        staticRole: payloadObj.role as Role,
      };

      for await (const resp of this.agent.actStream(queryMsg)) {
        // with user message
        rpcResponse.done = resp.isComplete;
        rpcResponse.result = resp;
        replyTo(rpcResponse);
      }
    }
  }
}
