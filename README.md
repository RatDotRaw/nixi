# nixi

Voice- and chat-driven AI assistant agent. Runs locally with Ollama, integrates with a
Godot frontend via RabbitMQ. Follows a hexagonal architecture (types → application → adapters).

## Modes

- **CLI** (`main_cmd.ts`) — interactive chat loop
- **RabbitMQ** (`main_rabbitmq.ts`) — message-queue driven, paired with a Godot client
- **Voice** (`main_voice.ts`) — streaming STT via Lemonade WebSocket + TTS output pipeline

## TODO

### General

- [x] **Pause protocol.**
  Nixi is unaware of Godot's rendering state, new messages get processed immediately
  even if Godot is still rendering the previous one. Implement a signal so Nixi knows
  when it's safe to compute the next response.
  - [ ] Implement pause signal in Godot
  - [ ] **Accumulate responses:**
    While waiting, responses should be buffered/combined. STT should keep accumulating
    until Nixi is ready.

### Voice (TTS)

- [x] Process per sentence and enqueue for playback
- [x] Filter out emotions, BBCode, or other XML tags from speech output
- [x] Send speech over RabbitMQ correctly
  - [x] Godot: Read, enqueue, and play received speech

### Speech recognition (STT)

- [ ] On load, request Lemonade server to load the model
- [ ] Add small delay before considering speech done
  Currently any pause in speaking triggers a new request, no room to breathe.

### Tools

- [x] Tool calls for AIAgent `act()`
- [x] Tool calls for AIAgent `actStream()`
- [ ] **Conditional enable v1** only enable tools on keyword match to save tokens
- [ ] **Conditional enable v2** tools that depend on external services (e.g. OBS
  WebSocket) disable themselves if the endpoint is unavailable

### LLM API

- [x] Ollama API support
- [x] OpenAI-compatible API support
- [ ] LLM Expose parameter for enabling or disabling thinking