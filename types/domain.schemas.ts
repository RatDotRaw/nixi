import { z } from "zod";
import type { Priority } from "./domain.types";

const priorities = [
  "critical",
  "high",
  "medium",
  "low",
  "lowest",
] as const satisfies readonly Priority[];

/**
 * An incoming task; field meaning lives on `RPCRequest`.
 */
export const rpcRequestSchema = z.object({
  type: z.string(),
  priority: z.enum(priorities).default("medium"),
  ephemeral: z.boolean().default(false),
  payload: z.unknown(),
  replyTo: z.string().optional(),
  correlationId: z.string().optional(),
});
