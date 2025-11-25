import { APIFactory } from "./deps/dialogic/api/APIFactory.ts";
import { BaseAPI } from "./deps/dialogic/api/BaseAPI.ts";
import { Nixi } from "./nixi/nixi_agent.ts";

const api: BaseAPI = APIFactory.createAPI({ 
  type: 'Ollama', 
  model: 'qwen3:8b', 
  baseURL: 'http://127.0.0.1:11434'
});

const nixi = new Nixi("nixi", api);
await nixi.initialize()

while (true) {
  const input = await prompt("> ")
  await nixi.process(input!)
}