import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Tool } from "dialogic";

// Exposes a single music tool: playback control (play/pause/previous/next) and
// track information (`info`), both backed by playerctl.

const execFileAsync = promisify(execFile);

/** Playback actions mapped to the message reported back on success. */
const PLAYBACK_ACTIONS: Record<string, string> = {
  play: "Music is now playing",
  pause: "Music paused",
  previous: "Previous song is now playing",
  next: "Next song is now playing",
};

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

/** Read the current track metadata and return it as a JSON string. */
async function getMusicInfo(): Promise<string> {
  const status = "playing"; // await run(["status"]);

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
    if (eq === -1) continue;
    const key = pair.slice(0, eq);
    const value = pair.slice(eq + 1);
    if (value && value !== "{{" + key + "}}") info[key] = value;
  }

  const toTimestamp = (us: string) => {
    const totalSec = Math.floor(Number(us) / 1_000_000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  };

  if (info.position) info.position = toTimestamp(info.position);
  if (info.duration) info.duration = toTimestamp(info.duration);
  if (info.volume) info.volume = `${Math.round(Number(info.volume) * 100)}%`;

  return JSON.stringify(info);
}

export const musicControlTool: Tool = {
  name: "music_control",
  description:
    "Control music playback or get info about the current music playback. Actions: play, pause, previous, next, info.",
  parameters: {
    type: "object",
    properties: {
      action: {
        type: "string",
        description: "Action to perform: play, pause, previous, next, or info",
        enum: [...Object.keys(PLAYBACK_ACTIONS), "info"],
      },
    },
    required: ["action"],
  },
  handler: async (callId, args) => {
    const action = args.action as string;

    if (action === "info") {
      try {
        return { callId, newTurn: true, result: await getMusicInfo() };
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
    }

    try {
      await run([action]);
      return { callId, result: PLAYBACK_ACTIONS[action] ?? `Music ${action}` };
    } catch (e: unknown) {
      return {
        callId,
        result: "",
        error: `${(e as Error).message}. Inform the user the music control action could not be completed.`,
      };
    }
  },
};
