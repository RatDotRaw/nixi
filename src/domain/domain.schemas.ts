import { z } from "zod";
import type { Priority } from "./domain.types";

const priorities = [
  "critical",
  "high",
  "medium",
  "low",
  "lowest",
] as const satisfies readonly Priority[];

export const RpcRequestBaseSchema = z.object({
  id: z.union([z.string(), z.number()]),
  // priority: z.enum(priorities).default("medium"),
  method: z.string(),
  params: z.json().optional(),
});