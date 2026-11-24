import {
  Role,
  type Agent,
  type InputState,
  type Message,
  type Runner,
  type ToolCall,
  type TurnEvent,
} from "dialogic";
import type { ChatSession } from "dialogic/memory";
import type { SessionRunnerPort } from "../types/ports.types";
import type { SessionManager } from "./SessionManager";
import { run } from "node:test";

export class SessionRunner implements SessionRunnerPort {
  constructor(
    public sessionManager: SessionManager,
    public defaultRunner: Runner,
  ) {}

  async runAct(
    sessionId: string,
    message?: Message,
    agent?: Agent,
  ): Promise<TurnEvent[]> {
    let events: TurnEvent[] = [];

    // find the session and runner
    const session = this.sessionManager.getSession(sessionId);
    if (!session) throw new Error(`Session not found with id "${sessionId}"`);
    const runner =
      this.sessionManager.getRunner(sessionId) || this.defaultRunner;
    const pipelineSet = session.pipelineSet;

    // select the agent for generating a response
    if (!agent) {
      // TODO: do a fancier way of selecting an agent
      // Like if tool call was made, selecting that one again.
      agent = session.listAgents()[0];
    }

    // if input message, run input pipelines & save to history
    if (message) {
      let inputContext: InputState | undefined;
      if (pipelineSet?.input) {
        inputContext = await runner.runInputPipeline(message, pipelineSet);
        if (inputContext.haltPipeline) return events; // TODO: maybe report why the input was dropped
      }
      // save message to history
      session.post(inputContext?.processedInput || message);
    }

    // act() returns every event for the turn; the caller decides what to publish.
    const turnEvents = await runner.act(
      session.historyFor(agent),
      agent.participant,
      pipelineSet,
    );
    events.push(...turnEvents);

    // Only a completed turn has an assembled response worth saving to history.
    for (const event of turnEvents) {
      if (event.type === "complete") session.post(event.response);
    }

    events = await this.handleToolCalls(events, session, agent, runner);
    // TODO: if type: "requires_follow_up", loop over again.

    return events;
  }

  async *runActStream(
    sessionId: string,
    message?: Message,
    agent?: Agent,
  ): AsyncGenerator<TurnEvent> {
    // find the session and runner
    const session = this.sessionManager.getSession(sessionId);
    if (!session) throw new Error(`Session not found with id "${sessionId}"`);
    const runner =
      this.sessionManager.getRunner(sessionId) || this.defaultRunner;
    const pipelineSet = session.pipelineSet;

    // select the agent for generating a response
    if (!agent) {
      // TODO: do a fancier way of selecting an agent
      agent = session.listAgents()[0];
    }

    // if input message, run input pipelines & save to history
    if (message) {
      let inputContext: InputState | undefined;
      if (pipelineSet?.input) {
        inputContext = await runner.runInputPipeline(message, pipelineSet);
        if (inputContext.haltPipeline) return events; // TODO: maybe report why the input was dropped
      }
      // save message to history
      session.post(inputContext?.processedInput || message);
    }

    for await (const e of runner.actStream(
      session.historyFor(agent),
      agent.participant,
      pipelineSet
    )) {
      yield e;
    }
  }

  /**
   * Executes the tool calls in a turn's events, persists their results to the
   * session, and returns the events a caller should publish for them.
   *
   * @param turnEvents full list from `runner.act()`/`actStream()`; `tool_call`
   *   entries supply the calls, and its length gives new events a `seq` after
   *   the turn's `complete` event.
   */
  async handleToolCalls(
    turnEvents: TurnEvent[],
    session: ChatSession,
    agent: Agent,
    runner: Runner,
  ): Promise<TurnEvent[]> {
    const toolCalls = turnEvents.flatMap((event) =>
      event.type === "tool_call" ? event.toolCalls : [],
    );
    if (toolCalls.length === 0) return [];

    const handled = await runner.handleToolCalls(toolCalls);
    if (!handled) return [];

    // Responses API requires a result for every assistant tool call.
    for (const result of handled.toolResult) {
      session.post({
        content: result.result || result.error || "",
        staticRole: Role.Tool,
        toolResult: [result],
        participant: agent.participant,
      });
    }

    // All events of one turn share its id; continue `seq` past the turn's
    // events so consumers can order these results without gaps or collisions.
    const turnId = turnEvents[0]?.turnId ?? crypto.randomUUID();
    let seq = turnEvents.length;
    const events: TurnEvent[] = [
      {
        turnId,
        seq: seq++,
        type: "tool_result",
        results: handled.toolResult,
      },
    ];
    if (handled.needsFollowUp) {
      events.push({ turnId, seq, type: "requires_follow_up" });
    }
    return events;
  }
}
