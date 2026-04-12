import { APIFactory } from "./deps/dialogic/api/APIFactory.ts";
import { BaseAPI } from "./deps/dialogic/api/BaseAPI.ts";
import { mem, Participant } from "./deps/dialogic/mod.ts"
import { Nixi } from "./nixi/nixi_agent.ts";
import * as amqplib from "amqplib"
import { RabbitMQConsumer } from "./adapters/rabbitmq/RabbitMQConsumer.ts";
import { PriorityConsumer } from "./application/priority_router.ts";

const defaultExchange = "nixi_topic"
const defaultRoutingKey = 'aireply'

//#region nixi
// Create api
const api: BaseAPI = APIFactory.createAPI({ 
  type: 'Ollama', 
  // model: 'ministral-3:14b', 
  model: 'qwen3.5:9b', 

  baseURL: 'http://127.0.0.1:11434'
});
// create participant set, chatRegistry and agent. This allows us to use these seperately later. 
const participants: Set<Participant> = new Set([
  {name: "nixi", role: "assistant"}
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
  ['ai.chatcompletion', 'ai.steamchatcompletion'],
  'ai.chatresponse',
  priorityQueue.enqueue
)

agentTaskConsumer.connect()