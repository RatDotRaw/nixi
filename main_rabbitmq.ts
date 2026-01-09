import { APIFactory } from "./deps/dialogic/api/APIFactory.ts";
import { BaseAPI } from "./deps/dialogic/api/BaseAPI.ts";
import { mem } from "./deps/dialogic/mod.ts"
import { Nixi } from "./nixi/nixi_agent.ts";
import * as amqplib from "amqplib"
import { AgentTaskConsumer } from "./nixi/AgentTaskConsumer.ts";


// Create api
const api: BaseAPI = APIFactory.createAPI({ 
  type: 'Ollama', 
  model: 'ministral-3:8b', 
  baseURL: 'http://127.0.0.1:11434'
});

// create participant set, chatRegistry and agent. This allows us to use these seperately later. 
const participants: Set<mem.Participant> = new Set([
  new mem.Participant("nixi", "assistant")
])
const chatRegistry = new mem.ChatRegistry(participants)
const nixi = new Nixi(
  "nixi", 
  api,
  participants,
  chatRegistry
);
await nixi.initialize()

// Connect to rabbitMQ worker
const connection = await amqplib.connect("amqp://nixi_project_rabMQ_PM:YoulNeverGuessThisPasswordAndIllChangeItIfYouDo@localhost:36675");
console.log("connected!")

const agentTaskConsumer: AgentTaskConsumer = new AgentTaskConsumer(
  nixi,
  connection,
  "nixi_topic"
)

agentTaskConsumer.connect(["ai.chatcompletion"])