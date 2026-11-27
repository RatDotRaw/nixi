// CLI entrypoint for the refactored core: reads stdin, dispatches chat.message
// requests, and keeps the prompt closed until the terminal `finished`/`error` event.

import readline from "node:readline";
import { APIFactory, type BaseAPI } from "dialogic/api";
import {
  Role,
  Runner,
  utils,
  type Agent,
  type Participant,
  type TurnEvent,
} from "dialogic";
import { InMemToolRegistry } from "./src/core/tools/In-mem-registry";
import { SessionManager } from "./src/core/SessionManager";
import { SessionRunner } from "./src/core/SessionRunner";
import { createDispatcher, type Dispatcher } from "./src/core/dispatcher";
import { mergeOperations } from "./src/core/operations";
import { createChatOperations } from "./src/core/operations/chat";
import type { EventSink } from "./src/core/operations/types";
import type { JsonRpcProducer } from "./src/core/ports.types";
import type { RpcRequest, RpcResponse } from "./src/domain/domain.types";

interface CLIAdapterConfig {
  dispatcher: Dispatcher;
  sessionId: string;
  participant: string;
}

/** Terminal adapter that turns stdin lines into chat.message RPC requests. */
class CLIMessageAdapter implements JsonRpcProducer {
  private rl: readline.Interface | null = null;
  private running = false;
  private inputClosed = false;
  private resolvePrompt: ((line: string | undefined) => void) | undefined;
  private resolveTurn: () => void = () => {};
  private sawTerminal = false;
  private requestId = 0;

  constructor(private readonly config: CLIAdapterConfig) {}

  async connect(): Promise<void> {
    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    this.rl.on("close", () => {
      this.inputClosed = true;
      this.resolvePrompt?.(undefined);
    });
    this.running = true;
    console.log("CLI adapter connected. Type 'quit' to exit.\n");
  }

  async disconnect(): Promise<void> {
    this.running = false;
    this.inputClosed = true;
    this.resolvePrompt?.(undefined);
    this.rl?.close();
    this.rl = null;
  }

  /** Write the turn's events to the terminal and unblock input on a terminal event. */
  async send(_target: string, payload: RpcResponse): Promise<void> {
    if ("error" in payload) {
      console.error(`Error ${payload.error.code}: ${payload.error.message}`);
      this.resolveTurn();
      return;
    }

    const events = Array.isArray(payload.result)
      ? (payload.result as TurnEvent[])
      : [payload.result as TurnEvent];

    for (const event of events) {
      if (event.type === "complete" && event.response.content.trim()) {
        console.log(`\n${event.response.content}\n`);
      } else if (event.type === "halted") {
        console.log(`\n[Stopped: ${event.reason}]\n`);
      } else if (event.type === "error") {
        console.error("Turn error:", event.error.message);
      }
      if (event.type === "finished" || event.type === "error") {
        this.sawTerminal = true;
      }
    }

    if (this.sawTerminal) this.resolveTurn();
  }

  async runChatLoop(): Promise<void> {
    await this.connect();

    while (this.running) {
      const input = await this.prompt();
      if (input === undefined) break;
      if (input.toLowerCase() === "quit" || input.toLowerCase() === "exit") break;
      if (input.trim() === "") continue;

      const turnReady = new Promise<void>((resolve) => {
        this.resolveTurn = resolve;
      });
      this.sawTerminal = false;
      // Keystrokes are ignored until the turn reports a terminal event.
      this.rl?.pause();

      const request: RpcRequest = {
        id: ++this.requestId,
        method: "chat.message",
        params: {
          sessionId: this.config.sessionId,
          participant: this.config.participant,
          message: input,
        },
      };

      await this.config.dispatcher(request, this.createSink(request.id));
      await turnReady;
    }

    await this.disconnect();
    console.log("Goodbye!");
  }

  private prompt(): Promise<string | undefined> {
    const rl = this.rl;
    if (!rl || this.inputClosed) return Promise.resolve(undefined);

    return new Promise((resolve) => {
      this.resolvePrompt = resolve;
      rl.question("> ", (line) => {
        this.resolvePrompt = undefined;
        resolve(line);
      });
      if (!this.inputClosed) rl.resume();
    });
  }

  private createSink(id: number | string): EventSink {
    return {
      emit: (_event, data) => {
        void this.send("cli", { id, result: data });
      },
      emitError: (code, message) => {
        void this.send("cli", { id, error: { code, message } });
      },
    };
  }
}

const api: BaseAPI = APIFactory.createAPI({
  type: "OpenAI",
  model: process.env.MODEL!,
  baseURL: process.env.OPENAI_URL!,
});
// api = new MockAPI({ type: "Custom", model: "Mock" })

const toolRegistry = new InMemToolRegistry("./src/modules/tools/manifest.json");
await toolRegistry.reload();
const runner = new Runner(api, toolRegistry);
const sessionManager = new SessionManager(runner);
const sessionRunner = new SessionRunner(runner);

const operations = mergeOperations(
  createChatOperations({ sessions: sessionManager, sessionRunner }),
);
const dispatcher = createDispatcher(operations);

const sessionId = "cli";
const user: Participant = { name: "user", role: Role.User };
const agent: Agent = {
  participant: { name: "nixi", role: Role.Assistant },
  systemPrompt: await utils.loadPrompt("persona.md", "./data/prompts"),
  history: "full",
};
await sessionManager.create(sessionId, [agent], [user]);

const adapter = new CLIMessageAdapter({
  dispatcher,
  sessionId,
  participant: user.name,
});
await adapter.runChatLoop();
