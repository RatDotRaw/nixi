import { Tool } from "../deps/dialogic/mod.ts";

async function run(args: string[]): Promise<string> {
  const proc = new Deno.Command("playerctl", { args });
  const output = await proc.output();
  if (output.code !== 0) throw new Error(new TextDecoder().decode(output.stderr).trim());
  return new TextDecoder().decode(output.stdout).trim();
}

export const musicControlTool: Tool = {
  name: "music_control",
  description: "Control music playback: play, pause, previous, next",
  parameters: {
    type: "object",
    properties: {
      action: {
        type: "string",
        description: "Action to perform: play, pause, prev, next",
        enum: ["play", "pause", "previous", "next"],
      },
    },
    required: ["action"],
  },
  handler: async (callId, args) => {
    const action = args.action as string;

    try {
      const proc = new Deno.Command("playerctl", { args: [action] });
      const output = await proc.output();
      const success = output.code === 0;
      return success
        ? { callId, result: action === "prev" ? "Previous song is now playing" : action === "next" ? "Next song is now playing" : `Music ${action}ed` }
        : { callId, result: "", error: new TextDecoder().decode(output.stderr) + ". Inform the user the music control action could not be completed." };
    } catch (e: unknown) {
      return { callId, result: "", error: `Failed to execute playerctl: ${(e as Error).message}. Please inform the user the music control action could not be completed.` };
    }
  },
};

export const musicInfoTool: Tool = {
  name: "music_info",
  description: "Get current playing song information including title, artist, album and player status",
  parameters: {
    type: "object",
    properties: {},
    required: [],
  },
  handler: async (callId) => {
    try {
      const status = 'playing' //await run(["status"]);

      const format = [
        "title={{title}}",
        "artist={{artist}}",
        "album={{album}}",
        "albumArtist={{album_artist}}",
        "trackNumber={{track_number}}",
        // "position={{position}}",
        // "duration={{mpris:length}}",
        // "volume={{volume}}",
        "url={{xesam:url}}",
      ].join("||");

      const raw = await run(["metadata", "--format", format]);

      const info: Record<string, string> = { status };
      for (const pair of raw.split("||")) {
        const eq = pair.indexOf("=");
        if (eq !== -1) {
          const key = pair.slice(0, eq);
          const value = pair.slice(eq + 1);
          if (value && value !== "{{" + key + "}}") info[key] = value;
        }
      }

      const toTimestamp = (us: string) => {
        const totalSec = Math.floor(Number(us) / 1_000_000);
        const m = Math.floor(totalSec / 60);
        const s = totalSec % 60;
        return `${m}:${s.toString().padStart(2, "0")}`;
      };

      if (info.position) info.position = toTimestamp(info.position);
      if (info.duration) info.duration = toTimestamp(info.duration);
      if (info.volume)   info.volume   = `${Math.round(Number(info.volume) * 100)}%`;

      return { callId, newTurn: true, result: JSON.stringify(info) };
    } catch (e: unknown) {
      const msg = (e as Error).message;
      const isNoPlayer = msg.includes("No players found") || msg.includes("No player");
      return {
        callId,
        result: "",
        error: isNoPlayer
          ? "No music player found or nothing is currently playing."
          : `Failed to get music info: ${msg}`,
      };
    }
  },
};