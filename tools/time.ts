import type { Tool } from "../deps/dialogic/mod";

export const TimeInfoTool: Tool = {
  name: "get_time",
  description: "Get the current local timedate.",
  
  parameters: {
    type: "object",
    properties: {},
    required: [],
  },
  handler: async (callId) => {
    try {
      const date = new Date(); // This will be in the system's local time
      const timezone = "Europe/Brussels"; // Replace with your desired timezone

      const timeString = date.toLocaleString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: timezone,
      });

      return { callId, newTurn: true, result: `Current local time is ${timeString}` };
    } catch (e: unknown) {
      const msg = (e as Error).message;
      return {
        callId,
        result: "",
        error: `Failed to get current time: ${msg}`,
      };
    }
  },
};
