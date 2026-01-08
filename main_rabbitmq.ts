import { json } from "node:stream/consumers";
import { APIFactory } from "./deps/dialogic/api/APIFactory.ts";
import { BaseAPI } from "./deps/dialogic/api/BaseAPI.ts";
import { mem, MessageJSONOptions } from "./deps/dialogic/mod.ts"
import { Nixi } from "./nixi/nixi_agent.ts";
import { TopicWorker } from "./rabbitmq/TopicWorker.ts";
import { privateEncrypt } from "node:crypto";

// Create api
const api: BaseAPI = APIFactory.createAPI({ 
  type: 'Ollama', 
  model: 'qwen3:8b', 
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
// and assign callback
const topicWorker: TopicWorker = new TopicWorker(
  "amqp://nixi_project_rabMQ_PM:YoulNeverGuessThisPasswordAndIllChangeItIfYouDo@localhost:36675", 
  "nixi_topic", 
  "topic")
await topicWorker.connect()
topicWorker.bind("ai.chatcompletion")
// topicWorker.bind("*")

// Bind agent to method in topicWorker
// create worker func to convert params to correct format
topicWorker.register("chatcompletion", 
  async (params: unknown) => {
    console.log("params:", typeof params, params)
    if (typeof params != "object" || params === null) 
      throw Error("Missing parameters")

    const queryMsg = chatRegistry.deserializeMessage(params as MessageJSONOptions)
    const respMsg = await nixi.process(queryMsg)
    return Promise.resolve(respMsg.toJSON())
  }
)
topicWorker.listen()