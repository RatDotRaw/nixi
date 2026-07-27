import { MessageBuffer } from "../deps/dialogic/memory/MessageBuffer.ts";
import { BaseAPIChatResponse, PipelineAgent, ToolResult, utils } from "../deps/dialogic/mod.ts";
import { Participant, Message, MessageContext, ToolCall, PipelineStage } from "../deps/dialogic/types/index.ts"
import FilterBadWordStage from "./pipelines/output/FilterBadWordStage.ts";
import FilterTagNewlineStage from "./pipelines/output/FilterTagNewlineStage.ts";
import WordCountStage from "./pipelines/output/WordCountStage.ts";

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
    system.add("/no_think", { staticRole: "system" }) // for qwen 3 models
    system.add(persona, { staticRole: "system" });
    system.add(expressions, { staticRole: "system" });
    system.add(bbcode, { staticRole: "system" });

    // create participants
    const user: Participant = {name: "user", role: "user"}
    const nixi: Participant = {name: "nixi", role: "assistant"}
    this.chatRegistry.participants.add(user)
    this.chatRegistry.participants.add(nixi)

    // assing pipelines
    this.outputPipelines = [
      new FilterTagNewlineStage(),
      new WordCountStage(70, msgs),
      new FilterBadWordStage(["test"]),
    ]
    this.chunkPipelines = [
      new FilterBadWordStage(["test"]),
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
      msgInput: inputMsg,
      processedInput: inputMsg,
      isStreaming: false,
      isComplete: true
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
  async *actStream(inputMsg: Message): AsyncGenerator<MessageContext> {
    const agent: Participant = this.chatRegistry.getParticipant("nixi")!
    
    let ctx: MessageContext = await this.runInputPipeline({
      msgInput: inputMsg,
      processedInput: inputMsg, // change after implementing inputPipeline
      response: { content: "", participant: agent },
      isStreaming: true, // simce this is a streaming response, its always true
      isComplete: false
    })
    if (ctx.haltPipeline) {
      ctx.isComplete = true
      return ctx
    }

    const msgJson: Message[] = this.buildMessageHistory(inputMsg)

    try {
      let buffer: string = '';
      let thinkBuffer: string = ''
      let lastRespCxt: MessageContext | undefined = undefined

      // loop over resp chunks, construct 
      for await (const chunk of this.api.streamChatCompletion(msgJson)) {
        ctx.chunk = ''
        ctx.thinkingChunk = ''

        if (lastRespCxt) yield lastRespCxt

        if (chunk.message.thinking) {
          thinkBuffer += chunk.message.thinking
          const segments = this.splitSentence(thinkBuffer)
          thinkBuffer = segments.pop() || '' 
          ctx.thinkingChunk = segments.join(' ')
          ctx.thinking += segments.join(' ')
        }
        if (chunk.message.content) {
          buffer += chunk.message.content
          const segments = this.splitSentence(buffer)
          buffer = segments.pop() || '' 
          ctx.chunk = segments.join(' ')
          ctx.rawResponse += segments.join(' ')
        }

        const newMessage: Message = { content: ctx.rawResponse || "", participant: agent };
        ctx.response = newMessage

        ctx = await this.runChunkPipeline(ctx)
        lastRespCxt = structuredClone(ctx)
      }
      
      // Flush remaining buffers after stream completes
      if (lastRespCxt) {
        lastRespCxt.thinking += thinkBuffer;
        lastRespCxt.thinkingChunk = thinkBuffer;
        lastRespCxt.rawResponse += buffer;
        lastRespCxt.chunk = buffer;
        lastRespCxt.isStreaming = false;
        lastRespCxt.isComplete = true;

        // finally run post process
        lastRespCxt = await this.runOutputPipeline(lastRespCxt)
        yield lastRespCxt;
        this.postProcess(lastRespCxt, inputMsg)
      }

    } catch (e) {
      console.error("--- Nixi caught an error!")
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

    // FUTURE TODO: rewrite to execute tools in parallel
    // loop over and execute all tools
    for (const call of toolCalls) {
      const toolCall = {
        id: call.id ?? crypto.randomUUID(),
        name: call.function.name,
        arguments: typeof call.function.arguments === 'string'
          ? JSON.parse(call.function.arguments)
          : call.function.arguments,
      };
      
      const result: ToolResult = await this.toolRegistry.executeTool(toolCall.id, toolCall.name, toolCall.arguments)
      if (result.newTurn) ctx.needsFollowUp = true;

      if (!ctx.toolResult) ctx.toolResult = []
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
      ...sys.getMessages(),
      ...mem.getMessages(),
    ]
    if (input) msgJson.push(input)

    return msgJson
  }

  splitSentence(text: string): string[] {
    const sentenceEndRegex = /[.!?](?:\s|$)/;
    const sentences: string[] = []
    let remainingText = text

    while (true) {
      const match = remainingText.match(sentenceEndRegex)
      if (!match) break

      const endIndex = match.index! + match[0].length
      sentences.push(remainingText.slice(0, endIndex).trim())
      remainingText = remainingText.slice(endIndex).trim()
    }
    // Add the remainder if it exists
    if (remainingText) {
      sentences.push(remainingText)
    }
    return sentences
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
      const mem: MessageBuffer = this.chatRegistry.getBuffer("messages")
      for (const tc of toolResults) {
        mem.addRawMsg({
          staticRole: 'tool_output', // gemma4 specific; tool_output
          content: tc.error ? tc.error : tc.result
        })
      }
    }
  }

  public override exit(): void { }
}
