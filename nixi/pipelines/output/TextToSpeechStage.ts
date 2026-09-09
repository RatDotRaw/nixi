import {
  MessageContext,
  PipelineStage,
} from "../../../deps/dialogic/types/index.ts";

export default class TextToSpeechStage implements PipelineStage {
  name: string = "textToSpeech";
  last_played_sentence: string = "";

  constructor(
    public MODEL: string = "kokoro-v1",
    public SPEED: number = 0.9,
    public VOICE: string = "",
    public TTS_URL = "http://localhost:13305/v1/audio/speech",
    public options = {
      ONLY_LAST_SENTENCE_STREAM: true,
      PLAY_AUDIO: false,
    },
    public CHANNELS: number = 1,
  ) {}

  async run(ctx: MessageContext): Promise<MessageContext> {
    if (!ctx.response?.content) return Promise.resolve(ctx);

    let filteredText = this.stripTags(ctx.response.content);
    if (ctx.isStreaming) {
      filteredText = this.splitSentence(filteredText, ctx.isComplete);
      // Only speak new content: latest complete sentence, or the trailing
      // fragment once streaming finishes — never repeat a sentence already said.
      const normalized = this.normalizeSentence(filteredText);
      if (!filteredText || normalized === this.last_played_sentence) {
        return Promise.resolve(ctx);
      }
      this.last_played_sentence = normalized;
    }

    const rawAudio = await this.fetchTTS(filteredText);
    const filteredAudio = await this.shiftPitch(rawAudio);

    ctx.AudioMessage = {
      id: ctx.id,
      format: "wav",
      Base64Encoded: [filteredAudio.toBase64()],
    };

    if (this.options.PLAY_AUDIO) {
      console.log("playing audio");
      await this.playAudio(filteredAudio);
    }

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
      response_format: "wav", // self-describing header — no rate/channel guessing needed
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
    return audio;
  }

  async shiftPitch(audio: Uint8Array): Promise<Uint8Array> {
    const tempOutPath = await Deno.makeTempFile({ suffix: ".wav" });
  
    try {
      const cmd = new Deno.Command("ffmpeg", {
        args: [
          "-f", "wav",
          "-i", "pipe:0",
          "-af", "rubberband=pitch=1.15:formant=preserved",
          "-ac", `${this.CHANNELS}`,
          "-y", // overwrite the temp file without prompting
          tempOutPath,
        ],
        stdin: "piped",
        stderr: "piped",
      });
    
      const proc = cmd.spawn();
    
      const writePromise = (async () => {
        try {
          const writer = proc.stdin.getWriter();
          await writer.write(audio);
          await writer.close();
        } catch (e) {
          console.error("stdin write to ffmpeg failed:", e);
        }
      })();
    
      const [{ code, stderr }] = await Promise.all([
        proc.output(),
        writePromise,
      ]);
    
      if (code !== 0) {
        throw new Error(new TextDecoder().decode(stderr));
      }
    
      // Read back the fully valid WAV file ffmpeg just wrote.
      return await Deno.readFile(tempOutPath);
    } finally {
      // Always clean up, even if ffmpeg failed.
      await Deno.remove(tempOutPath).catch(() => {});
    }
  }

  stripTags(input: string): string {
    return (
      input
        // remove [[ ... ]] emotion markers
        .replace(/\[\[.*?\]\]/g, "")
        // remove <tag> and </tag> wrappers
        .replace(/<\/?[a-zA-Z0-9_]+>/g, "")
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .join("\n")
    );
  }

  // Treat "hello?" and "hello??" as the same sentence: trailing punctuation keeps
  // growing while streaming, but the words are unchanged.
  normalizeSentence(text: string): string {
    return text.replace(/[.!?]+$/g, "");
  }

  splitSentence(text: string, return_trailing: boolean): string {
    const sentenceEndRegex = /[.!?](?:\s|$)/;
    let sentence: string = "";
    let remaining = text;

    while (true) {
      const match = remaining.match(sentenceEndRegex);
      if (!match) break;

      const endIndex = match.index! + match[0].length;
      sentence = remaining.slice(0, endIndex).trim();
      remaining = remaining.slice(endIndex);
    }

    // only include trailing fragment once nothing more is coming
    if (return_trailing && remaining.trim()) {
      sentence = remaining.trim();
    }

    return sentence;
  }

  async playAudio(audio: Uint8Array) {
    const PLAY_CMD =
      Deno.env.get("TTS_PLAYER") ??
      "ffplay -autoexit -i -nodisp -loglevel quiet -";

    const [cmd, ...cmdArgs] = PLAY_CMD.split(/\s+/);
    const proc = new Deno.Command(cmd, {
      args: cmdArgs,
      stdin: "piped",
    }).spawn();
    const writer = proc.stdin.getWriter();
    await writer.write(audio);
    await writer.close();
    await proc.status;
  }
}
