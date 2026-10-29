import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Tool } from "../deps/dialogic/mod";

const execFileAsync = promisify(execFile);

/** Run playerctl with the given args, returning trimmed stdout. Throws with the trimmed stderr as the message on failure. */
async function run(args: string[]): Promise<string> {
  try {
    const { stdout } = await execFileAsync("playerctl", args);
    return stdout.trim();
  } catch (e) {
    // execFile attaches the process' stderr to the rejection, not to its message.
    const stderr = (e as { stderr?: string }).stderr;
    throw new Error(stderr?.trim() || (e as Error).message);
  }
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
      await run([action]);
      return { callId, result: action === "prev" ? "Previous song is now playing" : action === "next" ? "Next song is now playing" : `Music ${action}ed` };
    } catch (e: unknown) {
      return { callId, result: "", error: `${(e as Error).message}. Inform the user the music control action could not be completed.` };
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