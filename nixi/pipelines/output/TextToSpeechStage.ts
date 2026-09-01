import {
  MessageContext,
  PipelineStage,
} from "../../../deps/dialogic/types/index.ts";
import { MessageBuffer } from "../../../deps/dialogic/memory/mod.ts";

export default class TextToSpeechStage implements PipelineStage {
  name: string = "textToSpeech";

  constructor(
    public MODEL: string = "kokoro-v1",
    public SPEED: number = 0.9,
    public VOICE: string = "",
    public TTS_URL = "http://localhost:13305/v1/audio/speech",
  ) {}

  async run(ctx: MessageContext): Promise<MessageContext> {
    if (!ctx.response?.content) return Promise.resolve(ctx);

    await this.playAudio(await this.fetchTTS(ctx.response.content));

    return Promise.resolve(ctx);
  }

  runStream(ctx: MessageContext): Promise<MessageContext> {
    return this.run(ctx);
  }

  async fetchTTS(text: string): Promise<Uint8Array> {
    const body: Record<string, unknown> = {
      model: this.MODEL,
      input: text,
      speed: this.SPEED,
      response_format: "wav",
    };
    if (this.VOICE) body.voice = this.VOICE;

    const res = await fetch(this.TTS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      console.error("TTS error:", res.status, await res.text());
      Deno.exit(1);
    }

    const audio = new Uint8Array(await res.arrayBuffer());
    return audio
  }

  async playAudio(audio: Uint8Array) {
    const PLAY_CMD = Deno.env.get("TTS_PLAYER") ?? "ffplay -autoexit -i -nodisp -loglevel quiet -";


    const [cmd, ...cmdArgs] = PLAY_CMD.split(/\s+/);
    const proc = new Deno.Command(cmd, { args: cmdArgs, stdin: "piped" }).spawn();
    const writer = proc.stdin.getWriter();
    await writer.write(audio);
    await writer.close();
    await proc.status;
  }
}
