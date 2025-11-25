// src/agent/AgentWorker.ts
import { RpcWorker } from "../rabbitmq/TopicWorker.ts";
import { AIAgent } from "./AIAgent.ts";

export class AgentWorker {
  private worker: RpcWorker;
  private agent: AIAgent;

  constructor(agent: AIAgent, rabbitUrl: string = "amqp://localhost") {
    this.agent = agent;
    this.worker = new RpcWorker(rabbitUrl);

    // Auto-register all agent methods
    for (const method of Object.getOwnPropertyNames(Object.getPrototypeOf(agent))) {
      if (method !== 'constructor' && typeof agent[method] === 'function') {
        this.worker.register(method, (params) => agent[method](params));
      }
    }
  }

  async start() {
    await this.worker.connect();
    console.log(`✅ Agent Worker started for: ${this.agent['name'] || 'Anonymous Agent'}`);
  }

  async stop() {
    await this.worker.close();
  }
}