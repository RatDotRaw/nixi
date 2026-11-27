import { ChatSession } from "dialogic/memory";
import type { Agent, TurnEvent } from "dialogic";
import type { SessionRunner } from "../SessionRunner";
import z from "zod";
import type { Operations } from "./types";
import type { ChatSessionManagerPort } from "../ports.types";

type Deps = { sessions: ChatSessionManagerPort; sessionRunner: SessionRunner };

const SendParam = z.object({
    sessionId: z.string(),
    stream: z.boolean().default(false),
    participant: z.string(),
    agent: z.string().optional(),
    message: z.string(),
    ephemeral: z.boolean().default(false), // currently does nothing, but for future.
});


export const createChatOperations = ({ sessions, sessionRunner }: Deps): Operations => ({
    "chat.message": {
        params: SendParam,
        handle: async (params: z.infer<typeof SendParam>, call) => {
            try {
                const session: ChatSession = sessions.get(params.sessionId);
                const runner = sessions.getRunner(params.sessionId) || sessionRunner.defaultRunner
                const participant = session.getParticipant(params.participant);
                const agent: Agent | undefined = params.agent
                    ? session.getAgent(params.agent)
                    : undefined;

                const events: TurnEvent[] = await sessionRunner.runAct(
                    session,
                    {
                        content: params.message,
                        participant: participant,
                    },
                    agent,
                    runner
                )
                call.emit("chat.message", events);
            } catch (error) {
                const errorEvents: TurnEvent[] = [{
                    turnId: crypto.randomUUID(),
                    seq: 0,
                    type: "error",
                    error: {
                        code: "turn_failed",
                        message: error instanceof Error ? error.message : String(error),
                        fatal: true,
                    },
                }];
                call.emit("chat.message", errorEvents);
            }
        },
    },
    // "chat.message.silent": {
    //     params: z.object(),
    //     handle(arg: , call) {
    //         call.emit([]);
    //     },
    // }
});