// dispatch/priority_consumer.ts

import { matchesGlob } from "node:path";
import { Message, MessageContext, Role } from "../deps/dialogic/mod.ts";
import type { Nixi } from "../nixi/nixi_agent.ts";
import { Priority, RPCRequest, RPCResponse, Task } from "../types/domain.types.ts";
import { IMessageProducer } from "../types/ports.types.ts";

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
    task.message.priority
    this.queues[task.message.priority].push(task);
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

    const msg: Task | undefined = this.dequeue();

    if (msg) {
      try {
        let result: RPCResponse | undefined
        if (msg.message.type == 'chatCompletion')
          result = await this.chatCompletion(msg);

        if (!(typeof result === 'undefined') && msg.replyTo)
          await msg.replyTo(result);
      } catch (err) {
        // TODO: dead-letter / retry logic here
        console.error(`[PriorityConsumer] Failed to handle message`, msg, err);
      }

      // More work may have arrived, keep going immediately
      setTimeout(() => this.poll(), 0);
    } else {
      // Queue is empty
      if (this.autostop) {
        this.running = false; // drain complete, go idle
      } else {
        // Keep polling for new messages
        setTimeout(() => this.poll(), 0);
      }
    }
  }

  private dequeue(): Task | undefined {
    for (const p of PRIORITY_ORDER) {
      const next = this.queues[p].shift();
      if (next) return next;
    }
  }

  // ---

  async chatCompletion(msg: Task): Promise<RPCResponse> {
    // Basic guard: must be a non-null object
    const payload = msg.message.payload;
    if (typeof payload !== "object" || payload === null)
      throw new Error("Missing or invalid parameters: " + String(payload));
    const payloadObj = payload as Record<string, unknown>; // Safe cast for quick access

    if (payloadObj.content === undefined || typeof payloadObj.content !== "string")
      throw new Error("Content is not set")
    const content = payloadObj.content;
    const role = payloadObj.role as Role

    const queryMsg: Message = { content, roleOverride: role };
    const respMsg: MessageContext = await this.agent.act(queryMsg);

    const rpcResponse: RPCResponse = {
      success: true,
      done: true,
      result: respMsg,
    };

    return rpcResponse
  }
}
