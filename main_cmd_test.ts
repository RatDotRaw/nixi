import readline from "node:readline";
import { APIFactory } from "dialogic/api";
import { Role, Runner, utils, type Agent, type Participant } from "dialogic";
import { InMemToolRegistry } from "./application/InMemToolRegistry";
import { SessionManager } from "./nixi/SessionManager";
import { SessionRunner } from "./nixi/SessionRunner";

const api = APIFactory.createAPI({
  type: "OpenAI",
  model: process.env.MODEL!,
  baseURL: process.env.OPENAI_URL!,
});

const toolRegistry = new InMemToolRegistry("./tools/manifest.json");
await toolRegistry.reload();

const runner = new Runner(api, toolRegistry);
const sessionManager = new SessionManager(runner);
const sessionRunner = new SessionRunner(sessionManager, runner);

const persona = await utils.loadPrompt("persona.md", "./data/prompts");

const user: Participant = { name: "user", role: Role.User };
const agent: Agent = {
  participant: { name: "nixi", role: Role.Assistant },
  systemPrompt: persona,
  history: "full",
};

const sessionId = "cli";
await sessionManager.create(sessionId, [agent], [user]);

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

let inputClosed = false;
rl.on("close", () => {
  inputClosed = true;
});

const prompt = (): Promise<string | undefined> =>
  new Promise((resolve) => {
    if (inputClosed) {
      resolve(undefined);
      return;
    }
    rl.question("> ", (line) => resolve(line));
  });

console.log("CLI (SessionRunner) ready. Type 'quit' to exit.\n");

let skipUserTurn = false;
while (!inputClosed) {
  let input: string | undefined;
  if (skipUserTurn) {
    // A tool asked for another turn; continue on history without new input.
    skipUserTurn = false;
  } else {
    input = await prompt();
    if (input === undefined) break;
    if (input.toLowerCase() === "quit" || input.toLowerCase() === "exit") break;
    if (input.trim() === "") continue;
  }

  // SessionRunner owns input posting and returns the turn's events; the
  // `complete` event carries the assembled assistant reply. Follow-up turns
  // pass no message, so runAct acts on the history left by the tool results.
  const events = sessionRunner.runActStream(
    sessionId,
    input === undefined ? undefined : { content: input, participant: user },
    agent,
  );
  for await (const event of events) {
    if (event.type === "requires_follow_up") skipUserTurn = true;
    if (event.type === "complete" && event.response.content.trim()) {
      console.log(`\n${event.response.content}\n`);
    }
    if (event.type === "chunk") {
      console.log(`Chunk: ${event.text}`)
    }
  }
}

if (!inputClosed) rl.close();
console.log("Goodbye!");
