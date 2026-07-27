// dispatch/priority_consumer.ts

import { matchesGlob } from "node:path";
import { Message, MessageContext, Role } from "../deps/dialogic/mod.ts";
import type { Nixi } from "../nixi/nixi_agent.ts";
import { Priority, RPCResponse, Task } from "../types/domain.types.ts";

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
  private running = false;
  private mustStop = false;
  autostart: boolean;
  autostop: boolean;

  constructor(
    private readonly agent: Nixi,
    options?: {
      autostart?: boolean;
      autostop?: boolean;
    },
  ) {
    this.autostart = options?.autostart ?? true;
    this.autostop = options?.autostop ?? true;
  }

  enqueue(task: Task): void {
    console.log(`new Task enqueued`)
    if (task.message.priority)
      this.queues[task.message.priority].push(task);
    else
      this.queues['medium' as Priority].push(task)

    if (this.autostart) this.start();
  }

  start(): void {
    this.mustStop = false; // reset stop flag so restart works
    if (!this.running) this.poll();
  }

  stop(): void {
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
    console.log(`Starting priority queue polling`)

    do {
      const msg: Task | undefined = this.dequeue();
      if (msg) {
        try {
          console.log(`Task: running`)
          let result: RPCResponse | undefined;
          // route message to correct function call
          if (msg.message.type == "chatCompletion")
            result = await this.chatCompletion(msg);
          else
            console.info(`Task with no valid type, received: ${msg.message.type}`)

          // send result back using msg.replyTo 
          if (!(typeof result === "undefined") && msg.replyTo)
            await msg.replyTo(result);
        } catch (err) {
          // TODO: dead-letter / retry logic here
          console.error(`[PriorityConsumer] Failed to handle message`, msg, err);
        }
      }
    } while (!this.mustStop && !this.isEmpty);
    if (this.autostop) 
      this.running = false;
  }

  private dequeue(): Task | undefined {
    for (const p of PRIORITY_ORDER) {
      const next = this.queues[p].shift();
      if (next) return next;
    }
  }

  awaitUntilIdle(): Promise<void> {
    return new Promise(resolve => {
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

    let respMsg: MessageContext
    if (payloadObj.config === undefined && payloadObj.role === undefined) {
      respMsg = await this.agent.act() // no imput, trigger only
    } else {
      if (payloadObj.content === undefined || typeof payloadObj.content !== "string" ) throw new Error("Content is not set correctly")
      if (payloadObj.role === undefined || typeof payloadObj.role !== "string") throw new Error("Role is not set correctly")
      const content = payloadObj.content;
      const role = payloadObj.role as Role
      const queryMsg: Message = { content, staticRole: role };
      respMsg = await this.agent.act(queryMsg); // with user message
    }

    const rpcResponse: RPCResponse = {
      success: true,
      done: true,
      result: respMsg,
    };

    return rpcResponse
  }
}
