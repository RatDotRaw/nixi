import { MessageBuffer } from "../deps/dialogic/memory/MessageBuffer.ts";
import { BaseAPIChatResponse, PipelineAgent, ToolResult, utils } from "../deps/dialogic/mod.ts";
import { Participant, Message, MessageContext, ToolCall, PipelineStage } from "../deps/dialogic/types/index.ts"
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
      new WordCountStage(70, msgs)
    ]
  }

  public addMessage(msg: Message): void {
    const mem: MessageBuffer = this.chatRegistry.getBuffer("messages")
    mem.addRawMsg(msg)
  }

  async act(input?: Message): Promise<MessageContext> {
    const agent: Participant = this.chatRegistry.getParticipant("nixi")!

    let ctx: MessageContext = await this.runInputPipeline({
      msgInput: input,
      processedInput: input,
      isStreaming: false,
      isStreamComplete: false
    })
    if (ctx.haltPipeline) {
      ctx.isStreamComplete = true
      return ctx
    }

    const msgJson: Message[] = this.buildMessageHistory(ctx.processedInput)

    let result: BaseAPIChatResponse 
    try {
      result = await this.api.chatCompletion(msgJson, this.toolRegistry?.listTools());
    } catch (e) {
      console.log("--- Nixi caught an error!")
      throw e;
    }

    // console.log(`=== API RESULTS ARE IN === \n\n ${JSON.stringify(result.message.tool_calls)} \n\n === ===`)

    const newRawMessage: string = result["message"]["content"] || ''
    const newMessage: Message = { content: newRawMessage, participant: agent };

    // handle tool calls.
    const todoToolCalls = result.message.tool_calls;
    let toolCallResults: ToolResult[] | undefined = undefined
    if (todoToolCalls && todoToolCalls.length > 0) toolCallResults = await this.handleToolCalls(newMessage, todoToolCalls)
    ctx.needsFollowUp = toolCallResults?.some(tc => tc.newTurn) ?? false

    // api result to message
    console.error("--- response --- \n", newRawMessage, "\n---");
        
    if (toolCallResults && toolCallResults.length > 0) {
      const mem: MessageBuffer = this.chatRegistry.getBuffer("messages")
      for (const tc of toolCallResults) {
        mem.addRawMsg({
          staticRole: 'tool', // gemma4 specific; tool_output
          content: tc.error ? tc.error : tc.result
        })
      }
    }

    ctx.rawResponse = newRawMessage
    ctx.response = newMessage
    ctx.thinking = result.message.thinking ?? undefined
    ctx.toolCalls = todoToolCalls
    ctx.toolResult = toolCallResults
    ctx.isStreamComplete = true

    ctx = await this.runOutputPipeline(ctx)
    this.postProcess(newMessage, input)

    return ctx;
  }

  // Currently not feature complete, focusing on act()
  async *actStream(input: Message): AsyncGenerator<MessageContext> {
    const agent: Participant = this.chatRegistry.getParticipant("nixi")!
    
    let ctx: MessageContext = await this.runInputPipeline({
      msgInput: input,
      processedInput: input, // change after implementing inputPipeline
      response: { content: "", participant: agent },
      isStreaming: true, // simce this is a streaming response, its always true
      isStreamComplete: false
    })
    if (ctx.haltPipeline) {
      ctx.isStreamComplete = true
      return ctx
    }

    const msgJson: Message[] = this.buildMessageHistory(input)

    try {
      let buffer: string = '';
      let thinkBuffer: string = ''
      let lastRespCxt: MessageContext | undefined = undefined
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

        const processedChunk = await this.runChunkPipeline(ctx)
        lastRespCxt = structuredClone(ctx)
      }
      
      // Flush remaining buffers after stream completes
      if (lastRespCxt) {
        lastRespCxt.thinking += thinkBuffer;
        lastRespCxt.thinkingChunk = thinkBuffer;
        lastRespCxt.rawResponse += buffer;
        lastRespCxt.chunk = buffer;
        lastRespCxt.isStreaming = false;
        lastRespCxt.isStreamComplete = true;
        
        // later might get filled in by outputPipeline. After implementing this
        if (!lastRespCxt.response?.content) lastRespCxt.response.content = lastRespCxt.rawResponse

        yield lastRespCxt;
        // finally run post process
        // this.postProcess(input, completeMessage)
        this.postResponseChecks(lastRespCxt.response)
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
  async handleToolCalls(message: Message, toolCalls: ToolCall[]) {
    if (!this.toolRegistry) return
    
    message.toolCalls = [];
    const toolResults: ToolResult[] = []

    for (const call of toolCalls) {
      const toolCall = {
        id: call.id ?? crypto.randomUUID(),
        name: call.function.name,
        arguments: typeof call.function.arguments === 'string'
          ? JSON.parse(call.function.arguments)
          : call.function.arguments,
      };
      message.toolCalls.push(toolCall);
      const results: ToolResult = await this.toolRegistry.executeTool(toolCall.id, toolCall.name, toolCall.arguments)
      console.log(`[TOOL CALL] calling '${toolCall.name}'`)
      toolResults.push(results)
      console.log(`[TOOL RESULT] ${JSON.stringify(results)}`)
    }
    
    return toolResults// TODO: return tool results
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
    }
    return ctx
  }

  private async runChunkPipeline(ctx: MessageContext): Promise<MessageContext> {
    for (const mw of this.chunkPipelines) {
      ctx = await mw.run(ctx)
    }
    return ctx
  }
  
  private async runOutputPipeline(ctx: MessageContext): Promise<MessageContext> {
    for (const mw of this.outputPipelines) {
      ctx = await mw.run(ctx)
    }
    return ctx
  }
//#endregion

  postProcess(newMessage: Message, input?: Message) {
    const mem: MessageBuffer = this.chatRegistry.getBuffer("messages")

    // add message
    if (input) mem.addRawMsg(input);
    mem.addRawMsg(newMessage)
  }

  public override exit(): void { }
}
