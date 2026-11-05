import fs from 'node:fs';
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import type {
  TurnContext,
  TurnPipelineStage,
} from "dialogic/types";
import { stripXMLTags, stripEmotionTags, splitSentence } from "../../helpers";

export default class TextToSpeechStage implements TurnPipelineStage {
  name: string = "textToSpeech";
  last_played_sentence: string = "";

  constructor(
    public MODEL: string = "kokoro-v1",
    public SPEED: number = 0.9,
    public VOICE: string = "",
    public TTS_URL = process.env.TTS_URL,
    public options = {
      PLAY_AUDIO: false,
    },
    public CHANNELS: number = 1,
  ) {}

  async run(ctx: TurnContext): Promise<TurnContext> {
    if (!ctx.response?.content) return Promise.resolve(ctx);

    // flush old bytes
    ctx.AudioMessage = undefined

    let filteredText = this.stripTags(ctx.response.content);
    if (ctx.isStreaming) {
      filteredText = splitSentence(filteredText, ctx.isComplete);
      // Only speak new content: latest complete sentence, or the trailing
      // fragment once streaming finishes — never repeat a sentence already said.
      const normalized = this.normalizeSentence(filteredText);
      if (!filteredText || normalized === this.last_played_sentence) {
        return Promise.resolve(ctx);
      }
      this.last_played_sentence = normalized;
    }

    console.log(`filtered text: ${filteredText}`)

    // Audio is an enrichment: a missing/broken TTS server must not kill the chat turn.
    let filteredAudio: Uint8Array;
    try {
      filteredAudio = await this.shiftPitch(await this.fetchTTS(filteredText));
    } catch (err) {
      console.warn(`[TTS] skipped for "${filteredText.slice(0, 40)}"`, err);
      return Promise.resolve(ctx);
    }

    ctx.AudioMessage = {
      id: ctx.id,
      format: "wav",
      Base64Encoded: [filteredAudio.toBase64()],
    };
    // console.log(`Audio bytes ${ctx.AudioMessage?.Base64Encoded[0]?.substr(ctx.AudioMessage?.Base64Encoded[0].length - 5)}`)

    if (this.options.PLAY_AUDIO) {
      console.log("playing audio");
      await this.playAudio(filteredAudio);
    }

    return Promise.resolve(ctx);
  }

  runStream(ctx: TurnContext): Promise<TurnContext> {
    return this.run(ctx);
  }

//#region Audio shenanigans
  async fetchTTS(text: string): Promise<Uint8Array> {
    if (!this.TTS_URL) throw Error("TTS_URL is undefined")
    const body: Record<string, unknown> = {
      model: this.MODEL,
      input: text,
      speed: this.SPEED,
      response_format: "wav", // self-describing header — no rate/channel guessing needed
    };
    if (this.VOICE) body.voice = this.VOICE;

    // Surface which endpoint failed; the raw `fetch failed` hides the URL.
    let res: Response;
    try {
      res = await fetch(this.TTS_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch (err) {
      throw new Error(`TTS server unreachable at ${this.TTS_URL}`, { cause: err });
    }

    if (!res.ok) {
      const detail = await res.text();
      throw new Error(`TTS server at ${this.TTS_URL} responded ${res.status}: ${detail.slice(0, 200)}`);
    }

    const audio = new Uint8Array(await res.arrayBuffer());
    return audio;
  }

  async shiftPitch(audio: Uint8Array): Promise<Uint8Array> {
    const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "nixi-"));
    const tempOutPath = path.join(tempDir, "output.wav");
  
    try {
      const proc = spawn("ffmpeg", [
        "-f", "wav",
        "-i", "pipe:0",
        "-af", "rubberband=pitch=1.15:formant=preserved",
        "-ac", `${this.CHANNELS}`,
        "-y", // overwrite the temp file without prompting
        tempOutPath,
      ]);
    
      const stderrChunks: Buffer[] = [];
      proc.stderr.on("data", (chunk) => stderrChunks.push(chunk));
      // EPIPE fires when ffmpeg exits before we finish writing stdin.
      proc.stdin.on("error", (e) => console.error("stdin write to ffmpeg failed:", e));
      proc.stdin.end(audio);
    
      const code = await new Promise<number>((resolve, reject) => {
        proc.on("error", reject);
        proc.on("close", (c) => resolve(c ?? -1));
      });
    
      if (code !== 0) {
        throw new Error(Buffer.concat(stderrChunks).toString("utf8"));
      }
    
      // Read back the fully valid WAV file ffmpeg just wrote.
      return await fs.promises.readFile(tempOutPath);
    } finally {
      // Always clean up, even if ffmpeg failed.
      await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }
//#endregion

  stripTags(input: string): string {
    return stripXMLTags(
      stripEmotionTags(input)
    );
  }

  // Treat "hello?" and "hello??" as the same sentence: trailing punctuation keeps
  // growing while streaming, but the words are unchanged.
  normalizeSentence(text: string): string {
    return text.replace(/[.!?]+$/g, "");
  }



  async playAudio(audio: Uint8Array) {
    const PLAY_CMD =
      process.env.TTS_PLAYER ??
      "ffplay -autoexit -i -nodisp -loglevel quiet -";

    const [cmd, ...cmdArgs] = PLAY_CMD.split(/\s+/);
    const proc = spawn(cmd, cmdArgs);
    // The player may exit before consuming all input; don't let EPIPE crash us.
    proc.stdin.on("error", () => {});
    proc.stdin.end(audio);
    await new Promise<void>((resolve, reject) => {
      proc.on("error", reject);
      proc.on("close", () => resolve());
    });
  }
}
