import { APIFactory } from "./deps/dialogic/api/APIFactory.ts";
import { BaseAPI } from "./deps/dialogic/api/BaseAPI.ts";
import { Nixi } from "./nixi/nixi_agent.ts";
import { TopicWorker } from "./rabbitmq/TopicWorker.ts";

// set up agent
const api: BaseAPI = APIFactory.createAPI({ 
  type: 'Ollama', 
  model: 'qwen3:8b', 
  baseURL: 'http://127.0.0.1:11434'
});
const nixi = new Nixi("nixi", api);
await nixi.initialize()

// Connect to rabbitMQ and assign callback
const topicWorker: TopicWorker = new TopicWorker("amqp://user:changeme@localhost", "nixi_topic", "topic")
await topicWorker.connect()
topicWorker.bind("ai.chatcompletion")
// topicWorker.bind("*")
// Bind agent to method in topicWorker
topicWorker.register("chatcompletion", (params) => {
  // parse json into Message class
  
  if (typeof params != "string") throw Error("Expected String")
  return nixi.process(params)
})
topicWorker.listen()