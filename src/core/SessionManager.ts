import {
  type Agent,
  type Participant,
  type Runner,
} from "dialogic";
import { ChatSession } from "dialogic/memory";
import type { ChatSessionManagerPort } from "./ports.types";

interface sessionRunnerPair {
  session: ChatSession;
  runner: Runner | undefined;
}

export class SessionManager implements ChatSessionManagerPort {
  private sessions = new Map<string, sessionRunnerPair>();

  constructor(public defaultRunner: Runner) {}

  create(
    id: string,
    agents: Iterable<Agent>,
    users?: Iterable<Participant>,
    runner?: Runner,
  ) {
    if (this.sessions.get(id))
      throw new Error(`Session with id "${id}" already exists`);

    const session: ChatSession = new ChatSession(new Set(agents), new Set(users));
    this.sessions.set(id, { session, runner });
    return Promise.resolve(session)
  }

  add(id: string, session: ChatSession, runner: Runner) {
    this.sessions.set(id, { session, runner });
  }

  get(id: string): ChatSession {
    const ses = this.sessions.get(id)?.session;
    if (!ses) {
      throw new Error(`Session with id: "${id}"`);
    }
    return ses
  }
  getRunner(id: string): Runner | undefined {
    return this.sessions.get(id)?.runner
  }

  delete(id: string) {
    this.sessions.delete(id);
  }

  /** Set a sessions runner, if no runner is supplied, the session's runner is removed */
  setRunner(id: string, runner?: Runner) {
    const pair = this.sessions.get(id);
    if (!pair) throw Error(`session with id "${id}" not found`);
    pair.runner = runner;
  }
}
