import {
  Role,
  type Agent,
  type InputState,
  type Message,
  type Runner,
  type TurnEvent,
} from "dialogic";
import type { ChatSession } from "dialogic/memory";
import type { ChatSessionRunnerPort } from "./ports.types";

export class SessionRunner implements ChatSessionRunnerPort {
  constructor(
    public defaultRunner: Runner,
  ) {}

  async runAct(
    session: ChatSession,
    message?: Message,
    agent?: Agent,
    runner?: Runner
  ): Promise<TurnEvent[]> {
    let events: TurnEvent[] = [];

    runner = runner || this.defaultRunner; // this.sessionManager.getRunner(sessionId)
    const pipelineSet = session.pipelineSet;

    // select the agent for generating a response
    if (!agent) {
      // TODO: do a fancier way of selecting an agent
      // Like if tool call was made, selecting that one again.
      agent = session.listAgents()[0];
    }

    // if input message, run input pipelines & save to history
    let inputContext: InputState | undefined;
    if (message) {
      if (pipelineSet?.input) {
        inputContext = await runner.runInputPipeline(message, pipelineSet);
        if (inputContext.haltPipeline) {
          return [
            {
              turnId: inputContext.id,
              seq: 0,
              type: "halted",
              stage: "input",
              reason: inputContext.haltReason ?? "Input rejected by pipeline",
            },
            { turnId: inputContext.id, seq: 1, type: "finished" },
          ];
        }
      }
      // save message to history
      session.post(inputContext?.processedInput || message);
    }

    // act() returns every event for the turn; the caller decides what to publish.
    const turnId = inputContext?.id ?? crypto.randomUUID();
    const turnEvents = await runner.act(
      session.historyFor(agent),
      agent.participant,
      pipelineSet,
      turnId,
    );
    events.push(...turnEvents);

    // Only a completed turn has an assembled response worth saving to history.
    for (const event of turnEvents) {
      if (event.type === "complete") session.post(event.response);
    }

    events.push(...(await this.handleToolCalls(events, session, agent, runner)));
    // TODO: if type: "requires_follow_up", loop over again.

    events.push({ turnId, seq: events.length, type: "finished" });
    return events;
  }

  async *runActStream(
    session: ChatSession,
    message?: Message,
    agent?: Agent,
  ): AsyncGenerator<TurnEvent> {
    // find the session and runner
    const runner = this.defaultRunner; // this.sessionManager.getRunner(sessionId)
    const pipelineSet = session.pipelineSet;

    // select the agent for generating a response
    if (!agent) {
      // TODO: do a fancier way of selecting an agent
      agent = session.listAgents()[0];
    }

    // if input message, run input pipelines & save to history
    let inputContext: InputState | undefined;
    if (message) {
      if (pipelineSet?.input) {
        inputContext = await runner.runInputPipeline(message, pipelineSet);
        if (inputContext.haltPipeline) {
          yield {
            turnId: inputContext.id,
            seq: 0,
            type: "halted",
            stage: "input",
            reason: inputContext.haltReason ?? "Input rejected by pipeline",
          };
          yield { turnId: inputContext.id, seq: 1, type: "finished" };
          return;
        }
      }
      // save message to history
      session.post(inputContext?.processedInput || message);
    }

    const turnId = inputContext?.id ?? crypto.randomUUID();
    let seq = 0;
    for await (const e of runner.actStream(
      session.historyFor(agent),
      agent.participant,
      pipelineSet,
      turnId,
    )) {
      seq = e.seq + 1;
      yield e;
    }
    yield { turnId, seq, type: "finished" };
  }

  /**
   * Executes the tool calls in a turn's events, persists their results to the
   * session, and returns the events a caller should publish for them.
   *
   * @param turnEvents full list from `runner.act()`/`actStream()`; `tool_call`
   *   entries supply the calls, and its length gives new events a `seq` after
   *   the turn's events.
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
