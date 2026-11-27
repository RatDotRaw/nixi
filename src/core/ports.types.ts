// PORTS = a "shopping list" of what your app needs
//
// A port is NOT real code. It's just a list that says:
//   "To use me, you MUST have these methods with these shapes."
//
// Think of it like a USB charger port on a wall:
//   - The port shape says "any plug that fits here gives power"
//   - The port doesn't MAKE power — something behind the wall does
//   - You can plug many things in (phone, lamp, fan) as long as they fit
//
// In this project:
//   IMessageConsumer = "I need something that can connect, disconnect, and handle messages"
//   IMessageProducer = "I need something that can send responses somewhere"
//
// The real code that DOES these things lives in adapters/:
//   - RabbitMQConsumer → sends to a RabbitMQ queue
//   - CLIMessageAdapter → prints to the terminal
//
// Both say "I implement IMessageProducer" — meaning they both have a send()
// method. The PriorityConsumer doesn't care WHICH one. It just calls send().
//
// This is useful because:
//   - You can swap RabbitMQ for CLI (or HTTP, or files) without touching
//     the business logic in application/
//   - You can test your app by making a fake "test adapter" that
//     implements the same port
//
// ── The simple rule ─────────────────────────────────────────────────────────
//   DOMAIN = the DATA itself         → domain.types.ts
//   PORT   = the REQUIREMENT list    → ports.types.ts  ← YOU ARE HERE
//   ADAPTER = the REAL implementation → adapters/
//
//   Application code (PriorityConsumer, etc.) should only know about PORTS.
//   It should NEVER import adapters/ directly.

import type {
  Agent,
  Message,
  Participant,
  Runner,
  TurnEvent,
} from "dialogic";
import type { ChatSession } from "dialogic/memory";
import type { RpcResponse } from "../domain/domain.types";

// Any message receiver must have these 3 methods.
// RabbitMQConsumer has them. CLIMessageAdapter has them.
// If you write a new adapter (e.g. HTTP), it must have them too.
export interface JsonRpcConsumer {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  onMessage(message: any): void;
}

// Any message sender must have this 1 method.
// RabbitMQConsumer.send() publishes to a queue.
// CLIMessageAdapter.send() prints to the console.
export interface JsonRpcProducer {
  send(target: string, payload: RpcResponse): Promise<void>;
}

/** Holds all ChatMessage sessions */
export interface ChatSessionManagerPort {
  create(
    id: string,
    agents: Iterable<Agent>,
    users?: Iterable<Participant>,
    runner?: Runner,
  ): Promise<ChatSession>;
  add(id: string, session: ChatSession, runner: Runner): void;
  get(id: string): ChatSession;
  delete(id: string): void;
  getRunner(id: string): Runner | undefined;
  setRunner(id: string, runner?: Runner): void;
}

export interface ChatSessionRunnerPort {
  runAct(
    session: ChatSession,
    message?: Message,
    agent?: Agent,
    runner?: Runner
  ): Promise<TurnEvent[]>;
  runActStream(
    session: ChatSession,
    message?: Message,
    agent?: Agent,
  ): AsyncGenerator<TurnEvent>;
}
