import { MessageBuffer } from "../deps/dialogic/memory/MessageBuffer.ts";
import { BaseAPIChatResponse, PipelineAgent, Role, ToolResult, utils } from "../deps/dialogic/mod.ts";
import { Participant, Message, MessageContext, ToolCall, PipelineStage } from "../deps/dialogic/types/index.ts"
import FilterBadWordStage from "./pipelines/chunk/FilterBadWordStage.ts";
import SentenceSplitStage from "./pipelines/chunk/SentenceSplitStage.ts";
import TextToSpeechStage from "./pipelines/output/TextToSpeechStage.ts";
import WordCountStage from "./pipelines/output/WordCountStage.ts";
import FilterTagNewlineStage from "./pipelines/chunk/FilterTagNewlineStage.ts";

export class Nixi extends PipelineAgent {
  inputPipelines: PipelineStage[] = []
  chunkPipelines: PipelineStage[] = []
  outputPipelines: PipelineStage[] = []

  async initialize() {
    // initialize different message buffers
    const system: MessageBuffer = this.chatRegistry.createBuffer("system");
    const msgs: MessageBuffer = this.chatRegistry.createBuffer("messages");
    msgs.max_entries = 75;

    // load persona prompts
    const persona = await utils.loadPrompt("persona.md", "./data/prompts");
    const expressions = await utils.loadPrompt("emotions.md", "./data/prompts");
    const bbcode = await utils.loadPrompt("bbcode-xml.md", "./data/prompts");
    system.add("/no_think", { staticRole: Role.System }) // for qwen 3 models
    system.add(persona, { staticRole: Role.System });
    system.add(expressions, { staticRole: Role.System });
    system.add(bbcode, { staticRole: Role.System });

    // create participants
    const user: Participant = {name: "user", role: Role.User}
    const nixi: Participant = {name: "nixi", role: Role.Assistant}
    this.chatRegistry.participants.add(user)
    this.chatRegistry.participants.add(nixi)

    // assing pipelines
    this.outputPipelines = [
      new FilterTagNewlineStage(),
      new WordCountStage(70, msgs),
      new FilterBadWordStage(["test"]),
      new TextToSpeechStage("kokoro-v1", 1, "sage")
    ]
    this.chunkPipelines = [
      new FilterBadWordStage(["test"]),
      new SentenceSplitStage(),
    ]
  }

  public addMessage(msg: Message): void {
    const mem: MessageBuffer = this.chatRegistry.getBuffer("messages")
    mem.addRawMsg(msg)
  }

  async act(inputMsg?: Message): Promise<MessageContext> {
    const agent: Participant = this.chatRegistry.getParticipant("nixi")!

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
    try {
      // TODO: check for finish reason. Also in actStream()
      result = await this.api.chatCompletion(msgJson, this.toolRegistry?.listTools());
    } catch (e) {
      console.log("--- Nixi caught an error!")
      throw e;
    }

    // console.log(`=== API RESULTS ARE IN === \n\n ${JSON.stringify(result.message.tool_calls)} \n\n === ===`)

    const newRawMessage: string = result["message"]["content"] || ""
    const newMessage: Message = { content: newRawMessage, participant: agent };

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

    this.postProcess(ctx, inputMsg)

    return ctx;
  }

  // Currently not feature complete, focusing on act()
  async *actStream(inputMsg?: Message): AsyncGenerator<MessageContext> {
    const agent: Participant = this.chatRegistry.getParticipant("nixi")!
    
    let ctx: MessageContext = await this.runInputPipeline({
      id: crypto.randomUUID(),
      msgInput: inputMsg,
      processedInput: inputMsg, // change after implementing inputPipeline
      response: { content: "", participant: agent },
      isStreaming: true, // simce this is a streaming response, its always true
      isComplete: false,
    })
    if (ctx.haltPipeline) {
      ctx.isComplete = true
      return ctx
    }

    const msgJson: Message[] = this.buildMessageHistory(inputMsg)

    try {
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

        const newMessage: Message = { content: ctx.rawResponse || "", participant: agent };
        ctx.response = newMessage

        ctx = await this.runChunkPipeline(ctx)
        lastRespCxt = structuredClone(ctx)
        if (lastRespCxt.response) lastRespCxt.response.participant = agent // repair reference to agent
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
        
        this.postProcess(lastRespCxt, inputMsg)
        yield lastRespCxt;
      }

    } catch (e) {
      console.error("--- Nixi Stream caught an error!")
      throw e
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
    if (!ctx.toolResult) ctx.toolResult = [] // can this be moved outside the loop?

    // FUTURE TODO: rewrite to execute tools in parallel
    // loop over and execute all tools
    for (const call of toolCalls) {
      const toolCall = {
        id: call.id,
        name: call.function.name,
        arguments: typeof call.function.arguments === 'string'
          ? JSON.parse(call.function.arguments)
          : call.function.arguments,
      };
      
      const result: ToolResult = await this.toolRegistry.executeTool(toolCall.id, toolCall.name, toolCall.arguments)
      if (result.newTurn) ctx.needsFollowUp = true;
      ctx.toolResult.push(result)
      
      console.log(`[TOOL CALL] calling '${toolCall.name}'`)
      console.log(`[TOOL RESULT] ${JSON.stringify(result)}`)
    }
  }

  buildMessageHistory(input?:Message): Message[] {
    const sys: MessageBuffer = this.chatRegistry.getBuffer("system")
    const mem: MessageBuffer = this.chatRegistry.getBuffer("messages")
    
    // build message history including system and current memory
    const msgJson: Message[] = [
      ...sys.getMessagesEffectiveRole(),
      ...mem.getMessagesEffectiveRole(),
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

  postProcess(newMessage: MessageContext, input?: Message) {
    const mem: MessageBuffer = this.chatRegistry.getBuffer("messages")
    const agent: Participant = this.chatRegistry.getParticipant("nixi")!

    const message: Message = newMessage.response || { participant: agent, content: newMessage.rawResponse || "" }

    // add message
    if (input) mem.addRawMsg(input);
    mem.addRawMsg(message)

    // add result to history
    const toolResults = newMessage.toolResult
    if (toolResults) {
      for (const tc of toolResults) {
        mem.addRawMsg({
          staticRole: Role.Tool,
          toolCallId: tc.callId,
          content: tc.error || tc.result
        })
      }
    }
  }

  public override exit(): void { }
}
