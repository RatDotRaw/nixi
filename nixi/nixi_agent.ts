import { MessageBuffer } from "../deps/dialogic/memory/MessageBuffer";
import { type BaseAPIChatResponse, PipelineAgent, Role, type ToolResult, utils } from "../deps/dialogic/mod";
import type { Participant, Message, MessageContext, ToolCall, PipelineStage } from "../deps/dialogic/types/index";
import FilterBadWordStage from "./pipelines/chunk/FilterBadWordStage";
import SentenceSplitStage from "./pipelines/chunk/SentenceSplitStage";
import TextToSpeechStage from "./pipelines/output/TextToSpeechStage";
import WordCountStage from "./pipelines/output/WordCountStage";
import FilterTagNewlineStage from "./pipelines/chunk/FilterTagNewlineStage";

export class Nixi extends PipelineAgent {
  inputPipelines: PipelineStage[] = []
  chunkPipelines: PipelineStage[] = []
  outputPipelines: PipelineStage[] = []

  // resolved once in initialize(); avoids per-turn registry lookups
  private assistant!: Participant
  private system!: MessageBuffer // persona/system prompts
  private messages!: MessageBuffer // conversation memory
  private initialized = false

  async initialize() {
    if (this.initialized) return

    // initialize different message buffers
    this.system = this.chatRegistry.createBuffer("system");
    this.messages = this.chatRegistry.createBuffer("messages");
    this.messages.max_entries = 75;

    // load persona prompts
    const persona = await utils.loadPrompt("persona.md", "./data/prompts");
    const expressions = await utils.loadPrompt("emotions.md", "./data/prompts");
    const bbcode = await utils.loadPrompt("bbcode-xml.md", "./data/prompts");
    this.system.add("/no_think", { staticRole: Role.System }) // disable thinking for qwen 3 models
    this.system.add(persona, { staticRole: Role.System });
    this.system.add(expressions, { staticRole: Role.System });
    // system.add(bbcode, { staticRole: Role.System });

    // resolve (or register) participants; the host may already supply them
    this.assistant = this.chatRegistry.getOrCreateParticipant(this.name, Role.Assistant)
    this.chatRegistry.getOrCreateParticipant("user", Role.User)

    // assing pipelines
    this.outputPipelines = [
      new FilterTagNewlineStage(),
      new WordCountStage(70, this.messages),
      new FilterBadWordStage(["test"]),
      new TextToSpeechStage("kokoro-v1", 1, "sage")
    ]
    this.chunkPipelines = [
      new FilterBadWordStage(["test"]),
      new SentenceSplitStage(),
    ]

    this.initialized = true
  }

  public addMessage(msg: Message): void {
    if (!this.initialized) throw new Error("Nixi.initialize() must run before addMessage()")
    this.messages.addRawMsg(msg)
  }

  async act(inputMsg?: Message): Promise<MessageContext> {
    // run inputPipeline & maybe return early
    let ctx: MessageContext = await this.runInputPipeline({
      id: crypto.randomUUID(),
      msgInput: inputMsg,
      processedInput: inputMsg,
      isStreaming: false,
      isComplete: true,
    })
    if (ctx.haltPipeline) {
      ctx.isComplete = true
      return ctx
    }

    const msgJson: Message[] = this.buildMessageHistory(ctx.processedInput)

    let result: BaseAPIChatResponse 
    // TODO: check for finish reason. Also in actStream()
    result = await this.api.chatCompletion(msgJson, this.toolRegistry?.listTools());

    // console.log(`=== API RESULTS ARE IN === \n\n ${JSON.stringify(result.message.tool_calls)} \n\n === ===`)

    const newRawMessage: string = result["message"]["content"] || ""
    const newMessage: Message = { content: newRawMessage, participant: this.assistant };

    // api result to message
    console.error("--- response --- \n", newRawMessage, "\n---");

    // fill in ctx for output pipeline
    ctx.rawResponse = newRawMessage
    ctx.response = newMessage
    ctx.thinking = result.message.thinking ?? undefined
    ctx = await this.runOutputPipeline(ctx)

    // handle tool calls.
    const todoToolCalls = result.message.tool_calls || [];
    await this.handleToolCalls(ctx, todoToolCalls)

    this.persistToMemory(ctx, inputMsg)

    return ctx;
  }

  // Currently not feature complete, focusing on act()
  async *actStream(inputMsg?: Message): AsyncGenerator<MessageContext> {
    let ctx: MessageContext = await this.runInputPipeline({
      id: crypto.randomUUID(),
      msgInput: inputMsg,
      processedInput: inputMsg,
      response: { content: "", participant: this.assistant },
      isStreaming: true, // since this is a streaming response, its always true
      isComplete: false,
    })
    if (ctx.haltPipeline) {
      ctx.isComplete = true
      return ctx
    }

    const msgJson: Message[] = this.buildMessageHistory(ctx.processedInput)

    let buffer: string = '';
    let thinkBuffer: string = ''
    const toolcallBuffer: ToolCall[] = []
    let lastRespCxt: MessageContext | undefined = undefined

    // loop over resp chunks, construct
    for await (const chunk of this.api.streamChatCompletion(msgJson, this.toolRegistry?.listTools())) {
      ctx.chunk = ''
      ctx.thinkingChunk = ''

      if (lastRespCxt) yield lastRespCxt

      if (chunk.message.thinking) {
        thinkBuffer += chunk.message.thinking
        ctx.thinkingChunk = chunk.message.thinking
        ctx.thinking = thinkBuffer
      }
      if (chunk.message.content) {
        buffer += chunk.message.content
        ctx.chunk = chunk.message.content
        ctx.rawResponse = buffer
      }
      if (chunk.message.tool_calls) {
        for (const t of chunk.message.tool_calls) {
          if (toolcallBuffer.find(e => e.id === t.id)) continue;
          toolcallBuffer.push(t)
        }
      }

      const newMessage: Message = { content: ctx.rawResponse || "", participant: this.assistant };
      ctx.response = newMessage

      ctx = await this.runChunkPipeline(ctx)
      lastRespCxt = structuredClone(ctx)
      if (lastRespCxt.response) lastRespCxt.response.participant = this.assistant // keep clone pointed at the registered participant
    }

    // Flush remaining buffers after stream completes
    if (lastRespCxt) {
      lastRespCxt.thinking = thinkBuffer;
      lastRespCxt.rawResponse = buffer;
      lastRespCxt.isStreaming = false;
      lastRespCxt.isComplete = true;

      // finally run post process
      lastRespCxt = await this.runOutputPipeline(lastRespCxt)

      // handle tool calls.
      await this.handleToolCalls(lastRespCxt, toolcallBuffer)

      this.persistToMemory(lastRespCxt, inputMsg)
      yield lastRespCxt;
    }
  }

  /**
   * fills in message.toolCalls, executes tools and returns ToolResult's
   * 
   * @param message 
   * @param toolCalls 
   * @returns 
   */
  async handleToolCalls(ctx: MessageContext, toolCalls: ToolCall[]): Promise<void> {
    if (!this.toolRegistry) return
    if (toolCalls.length <= 0) return
    
    if (!ctx.response) throw new Error("'ctx.response' was undefined")
    ctx.response.toolCalls = toolCalls
    if (!ctx.toolResult) ctx.toolResult = []

    // FUTURE TODO: rewrite to execute tools in parallel
    // loop over and execute all tools
    for (const call of toolCalls) {
      const result: ToolResult = await this.toolRegistry.executeTool(call.id, call.function.name, this.parseToolArguments(call))
      if (result.newTurn) ctx.needsFollowUp = true;
      ctx.toolResult.push(result)

      console.log(`[TOOL CALL] calling '${call.function.name}'`)
      console.log(`[TOOL RESULT] ${JSON.stringify(result)}`)
    }
  }

  /** Decode a tool call's arguments, throwing a descriptive error on malformed JSON. */
  private parseToolArguments(call: ToolCall): Record<string, unknown> {
    if (typeof call.function.arguments !== 'string') return call.function.arguments;
    try {
      return JSON.parse(call.function.arguments);
    } catch {
      throw new Error(`Tool '${call.function.name}' returned malformed JSON arguments: ${call.function.arguments}`);
    }
  }

  buildMessageHistory(input?: Message): Message[] {
    // build message history including system and current memory
    const msgJson: Message[] = [
      ...this.system.getMessagesEffectiveRole(),
      ...this.messages.getMessagesEffectiveRole(),
    ]
    if (input) msgJson.push(input)

    return msgJson
  }

//#region pipelines
  private async runInputPipeline(ctx: MessageContext): Promise<MessageContext> {
    for (const mw of this.inputPipelines) {
      ctx = await mw.run(ctx)
      if (ctx.haltPipeline) break
    }
    return ctx
  }

  private async runChunkPipeline(ctx: MessageContext): Promise<MessageContext> {
    for (const mw of this.chunkPipelines) {
      ctx = await mw.runStream(ctx)
      if (ctx.haltPipeline) break
    }
    return ctx
  }
  
  private async runOutputPipeline(ctx: MessageContext): Promise<MessageContext> {
    for (const mw of this.outputPipelines) {
      ctx = await mw.run(ctx)
      if (ctx.haltPipeline) break
    }
    return ctx
  }
//#endregion

  persistToMemory(newMessage: MessageContext, input?: Message) {
    const message: Message = newMessage.response || { participant: this.assistant, content: newMessage.rawResponse || "" }

    // add message
    if (input) this.messages.addRawMsg(input);
    this.messages.addRawMsg(message)

    // add result to history
    const toolResults = newMessage.toolResult
    if (toolResults) {
      for (const tc of toolResults) {
        this.messages.addRawMsg({
          staticRole: Role.Tool,
          toolCallId: tc.callId,
          content: tc.error || tc.result
        })
      }
    }
  }

  public override exit(): void { }
}
