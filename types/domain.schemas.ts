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
export const RpcRequestSchema = z.discriminatedUnion("method", [
    // Sessions
    z.object({
        id: z.union([z.string(), z.number()]),
        method: z.literal("session.create"),
        params: z.object({ title: z.string().optional() }),
    }),
    z.object({
        id: z.union([z.string(), z.number()]),
        method: z.literal("session.get"),
        params: z.object({ sessionId: z.string() }),
    }),
    z.object({
        id: z.union([z.string(), z.number()]),
        method: z.literal("session.update"),
        params: z.object({
            sessionId: z.string(),
            title: z.string(),
        }),
    }),
    z.object({
        id: z.union([z.string(), z.number()]),
        method: z.literal("session.delete"),
        params: z.object({ sessionId: z.string() }),
    }),
    z.object({
        id: z.union([z.string(), z.number()]),
        method: z.literal("session.list"),
        params: z.object({ sessionId: z.string() }),
    }),
    // participant
    z.object({
        id: z.union([z.string(), z.number()]),
        method: z.literal("participant.create"),
        params: z.object({
            sessionId: z.string(),
            name: z.string(),
        }),
    }),
    z.object({
        id: z.union([z.string(), z.number()]),
        method: z.literal("participant.update"),
        params: z.object({
            participantId: z.string(),
            name: z.string(),
        }),
    }),
    z.object({
        id: z.union([z.string(), z.number()]),
        method: z.literal("participant.delete"),
        params: z.object({ participantId: z.string() }),
    }),
    // Chat
    z.object({
        id: z.union([z.string(), z.number()]),
        method: z.literal("chat.send"),
        params: z.object({
            sessionId: z.string(),
            participant: z.string(),
            message: z.string(),
            ephemeral: z.boolean(),
        }),
    }),
]);
