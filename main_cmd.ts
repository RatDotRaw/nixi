import { APIFactory } from "./deps/dialogic/api/APIFactory";
import { BaseAPI } from "./deps/dialogic/api/BaseAPI";
import { mem, type MessageContext, type Participant, Role } from "./deps/dialogic/mod"
import { Nixi } from "./nixi/nixi_agent";
import { PriorityConsumer } from "./application/priority_router";
import type { IMessageConsumer, IMessageProducer } from "./types/ports.types";
import type { RPCResponse, Task } from "./types/domain.types";
import { InMemToolRegistry } from "./application/InMemToolRegistry";

interface CLIAdapterConfig {
  api: BaseAPI;
}

class CLIMessageAdapter implements IMessageConsumer, IMessageProducer {
  private priorityConsumer: PriorityConsumer;
  private running = false;

  private skipUserTurn: boolean = false

  sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

  constructor(private nixi: Nixi, private config: CLIAdapterConfig) {
    this.priorityConsumer = new PriorityConsumer(this.nixi);
  }

  async connect(): Promise<void> {
    await this.nixi.initialize();
    this.running = true;
    console.log("CLI adapter connected. Type 'quit' to exit.\n");
  }

  async disconnect(): Promise<void> {
    this.running = false;
    this.priorityConsumer.stop();
  }

  onMessage(message: undefined): void {
    throw new Error("CLI adapter does not use onMessage. Use runChatLoop instead.");
  }

  /** Write Agent response to terminal */
  async send(target: string, payload: RPCResponse): Promise<void> {
    if (payload.result) {
      const result: MessageContext = payload.result;
      const response = result.response?.content
      if (result.isComplete && response && response.trim() !== '') {
        console.log("\n-=-=-=-=-=-\n" + response + "\n");
      }

      if (result.needsFollowUp) this.skipUserTurn = true

    } else if (payload.error) {
      console.error("Error:", payload.error.message);
    }
  }

  async runChatLoop(): Promise<void> {
    await this.connect();

    while (this.running) {
      let input: string = ''
      if (this.skipUserTurn === false) {
        input = await prompt("> ") ?? '';
      }
      this.skipUserTurn = false

      if (input.toLowerCase() === "quit" || input.toLowerCase() === "exit") {
        await this.disconnect();
        break;
      }

      const task: Task = {
        message: {
          type: "chatStreamCompletion", // chatCompletion, chatStreamCompletion
          priority: "medium",
          ephemeral: true,
          payload: {}
        },
        replyTo: (resp: RPCResponse) => this.send("cli", resp)
      };

      if (input != '') task.message.payload = {
        content: input,
        role: 'user'
      }

      this.priorityConsumer.enqueue(task);
      await this.priorityConsumer.awaitUntilIdle();
      await this.sleep(500)
    }

    console.log("Goodbye!");
  }
}

const api: BaseAPI = APIFactory.createAPI({
  type: 'OpenAI',
  model: process.env.MODEL!,
  baseURL: process.env.OPENAI_URL!,
});

const toolRegistry: InMemToolRegistry = new InMemToolRegistry('./tools/manifest.json')
await toolRegistry.reload()
const participants: Set<Participant> = new Set([
  { name: "nixi", role: Role.Assistant},
  { name: "user", role: Role.User}
]);
const chatRegistry = new mem.ChatRegistry(participants);
const nixi = new Nixi(
  "nixi",
  api,
  participants,
  chatRegistry,
  toolRegistry
);


const adapter = new CLIMessageAdapter(nixi, { api });
await adapter.runChatLoop();
