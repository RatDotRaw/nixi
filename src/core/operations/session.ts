import type { SessionManager } from "../SessionManager";

type Deps = { sessions: SessionManager; }

// export const createSessionOperations = ({ sessions, runner }: Deps) => ({
//   "session.start": operation({
//     params: z.object({ characterId: z.string() }),
//     handle: async ({ characterId }) => {
//       const session = sessions.create(characterId);
//       return { sessionId: session.id };
//     },
//   }),
//   "session.say": operation({
//     params: z.object({ sessionId: z.string(), text: z.string() }),
//     handle: async ({ sessionId, text }) => {
//       const session = sessions.get(sessionId);
//       return runner.run(session, text);
//     },
//   }),
// });