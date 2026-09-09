import { APIFactory } from "./deps/dialogic/api/APIFactory.ts";
import { BaseAPI } from "./deps/dialogic/api/BaseAPI.ts";
import { mem, Participant, Role } from "./deps/dialogic/mod.ts"
import { Nixi } from "./nixi/nixi_agent.ts";
import * as amqplib from "amqplib"
import { RabbitMQConsumer } from "./adapters/rabbitmq/RabbitMQConsumer.ts";
import { PriorityConsumer } from "./application/priority_router.ts";
import { Task } from "./types/domain.types.ts";
import { InMemToolRegistry } from "./application/InMemToolRegistry.ts";

const defaultExchange = "nixi_topic"
const defaultRoutingKey = 'aireply'

//#region nixi
// Create api
const api: BaseAPI = APIFactory.createAPI({
  type: 'OpenAI',
  model: Deno.env.get("MODEL")!,
  baseURL: Deno.env.get("OPENAI_URL")!,
});
const toolRegistry: InMemToolRegistry = new InMemToolRegistry('./tools/manifest.json')
await toolRegistry.reload()
const participants: Set<Participant> = new Set([ // create participant set, chatRegistry and agent. This allows us to use these seperately later. 
  {name: "nixi", role: Role.Assistant}
])
const chatRegistry = new mem.ChatRegistry(participants)
const nixi = new Nixi(
  "nixi", 
  api,
  participants,
  chatRegistry
);
await nixi.initialize()
//#endregion

// Connect to rabbitMQ worker
const connection = await amqplib.connect("amqp://nixi_project_rabMQ_PM:YoulNeverGuessThisPasswordAndIllChangeItIfYouDo@localhost:36675");
console.log("connected!")

const priorityQueue = new PriorityConsumer(nixi)
const agentTaskConsumer: RabbitMQConsumer = new RabbitMQConsumer(
  connection,
  defaultExchange,
  ['ai.chatCompletion', 'ai.streamchatCompletion'],
  'ai.chatresponse',
  (task: Task) => priorityQueue.enqueue(task)
)

agentTaskConsumer.connect()