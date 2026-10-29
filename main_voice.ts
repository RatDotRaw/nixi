// To run: arecord -f S16_LE -r 16000 -c 1 | npx tsx main_voice.ts

import { readSync } from "node:fs";
import { InMemToolRegistry } from "./application/InMemToolRegistry";
import { APIFactory } from "./deps/dialogic/api/APIFactory";
import { BaseAPI } from "./deps/dialogic/api/BaseAPI";
import { mem, type Participant, Role } from "./deps/dialogic/mod";
import { Nixi } from "./nixi/nixi_agent";

const LEMONADE_WS =
  "ws://localhost:13305/realtime?model=Moonshine-Small-Streaming";
const SAMPLE_RATE = 16000;
const CHUNK_MS = 100;
const CHUNK_BYTES = (SAMPLE_RATE * 2 * CHUNK_MS) / 1000;

let AI_bussy = false;

const api: BaseAPI = APIFactory.createAPI({
  type: "Ollama",
  model: process.env.MODEL!,
  baseURL: process.env.OLLAMA_URL!,
});

const toolRegistry: InMemToolRegistry = new InMemToolRegistry(
  "./tools/manifest.json",
);
await toolRegistry.reload();
const participants: Set<Participant> = new Set([
  { name: "nixi", role: Role.Assistant },
]);
const chatRegistry = new mem.ChatRegistry(participants);
const nixi = new Nixi(
  "nixi", 
  api, 
  participants, 
  chatRegistry, 
  toolRegistry
);
await nixi.initialize();


//#region websocket
const ws = new WebSocket(LEMONADE_WS);

ws.onopen = () => {
  console.error("connected to", LEMONADE_WS);
  streamAudio();
};

ws.onmessage = async (e) => {
  const m = JSON.parse(e.data);
  switch (m.type) {
    case "conversation.item.input_audio_transcription.delta":
      //   console.log("\u2502  " + m.delta);
      break;
    case "conversation.item.input_audio_transcription.completed":
      console.log("\u2514\u2500 " + m.transcript);
      console.log();
      if (!AI_bussy) {
        AI_bussy = true;
        const Ai_response = await nixi.act({
          content: m.transcript,
          staticRole: Role.User,
        });
        console.log(`${Ai_response.response?.content}\n=== ===`);
        AI_bussy = false;
      }
      break;
    case "input_audio_buffer.speech_started":
      console.error("(listening...)");
      break;
    case "input_audio_buffer.speech_stopped":
      break;
    case "error":
      console.error("error:", m.error);
      break;
    default:
      console.error("unhandled event:", m.type);
  }
};

ws.onerror = (e) => console.error("ws error:", e);
ws.onclose = () => {
  console.error("disconnected");
  process.exit(0);
};
//#endregion

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

async function streamAudio() {
  const buf = new Uint8Array(65536);
  let offset = 0;

  while (true) {
    const n = readSync(0, buf, offset, buf.length - offset, null);
    if (n === 0) break;
    offset += n;

    let pos = 0;
    while (pos + CHUNK_BYTES <= offset) {
      ws.send(
        JSON.stringify({
          type: "input_audio_buffer.append",
          audio: toBase64(buf.slice(pos, pos + CHUNK_BYTES)),
        }),
      );
      pos += CHUNK_BYTES;
    }

    const rem = offset - pos;
    if (rem > 0 && pos > 0) buf.copyWithin(0, pos, pos + rem);
    offset = rem;
  }

  if (offset > 0) {
    ws.send(
      JSON.stringify({
        type: "input_audio_buffer.append",
        audio: toBase64(buf.subarray(0, offset)),
      }),
    );
  }
  ws.send(JSON.stringify({ type: "input_audio_buffer.commit" }));
}
