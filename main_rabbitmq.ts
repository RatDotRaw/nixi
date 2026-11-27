import { APIFactory, BaseAPI } from "dialogic/api";
import { type Agent, mem, type Participant, Role, Runner, utils } from "dialogic"
import * as amqplib from "amqplib"
import { InMemToolRegistry } from "./src/core/tools/In-mem-registry";
import { RabbitMQConsumer } from "./src/transport/rabbitmq/RabbitMQConsumer";
import { SessionManager } from "./src/core/SessionManager";
import { SessionRunner } from "./src/core/SessionRunner";
import { mergeOperations } from "./src/core/operations";
import { createChatOperations } from "./src/core/operations/chat";
import { createDispatcher } from "./src/core/dispatcher";

const sessionId = "cli";
const defaultExchange = "nixi_topic"
const defaultRoutingKey = 'aireply'

const api = APIFactory.createAPI({
  type: "OpenAI",
  model: process.env.MODEL!,
  baseURL: process.env.OPENAI_URL!,
});

// load core
const toolRegistry = new InMemToolRegistry("./tools/manifest.json");
await toolRegistry.reload();
const defaultRunner = new Runner(api, toolRegistry);
const sessionManager = new SessionManager(defaultRunner);
const sessionRunner = new SessionRunner(defaultRunner);

// assemble operations & dispatcher
const operations = mergeOperations(
  createChatOperations({ sessions: sessionManager, sessionRunner})
)
const dispatcher = createDispatcher(operations)

// loading nixi personality
const user: Participant = { name: "user", role: Role.User };
const agent: Agent = {
  participant: { name: "nixi", role: Role.Assistant },
  systemPrompt: await utils.loadPrompt("persona.md", "./data/prompts"),
  history: "full",
};
await sessionManager.create(sessionId, [agent], [user]);



// Connect to rabbitMQ worker
const connection = await amqplib.connect("amqp://nixi_project_rabMQ_PM:YoulNeverGuessThisPasswordAndIllChangeItIfYouDo@localhost:36675");
console.log("connected!")

const agentTaskConsumer: RabbitMQConsumer = new RabbitMQConsumer(
  connection,
  defaultExchange,
  ['ai.chatCompletion', 'ai.streamchatCompletion'],
  'ai.chatresponse',
  dispatcher
)

agentTaskConsumer.connect()