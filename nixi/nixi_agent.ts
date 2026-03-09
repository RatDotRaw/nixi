import { maxHeaderSize } from "node:http";
import { MessageBuffer } from "../deps/dialogic/memory/MessageBuffer.ts";
import { BaseAPIChatResponse, MiddlewareAgent, utils } from "../deps/dialogic/mod.ts";
import { Participant, Message, InputMiddleware, ChunkMiddleware, CompleteMiddleware, MessageContext } from "../deps/dialogic/types/index.ts"
import { isContext } from "node:vm";

export class Nixi extends MiddlewareAgent {
  max_Words_in_sentence: number = 70

  inputMiddelware: InputMiddleware[] = []
  chunkMiddleware: ChunkMiddleware[] = []
  outputMiddleware: CompleteMiddleware[] = []

  async initialize() {
    // initialize different message buffers
    const system: MessageBuffer = this.chatRegistry.createBuffer("system");
    const msgs: MessageBuffer = this.chatRegistry.createBuffer("messages");
    msgs.max_entries = 75;

    // load persona prompts
    const persona = await utils.loadPrompt("persona.md", "./data/prompts");
    const expressions = await utils.loadPrompt("emotions.md", "./data/prompts");
    const bbcode = await utils.loadPrompt("bbcode-xml.md", "./data/prompts");
    system.addRoleMessage("system", "/no_think") // for qwen 3 models
    system.addRoleMessage("system", persona);
    system.addRoleMessage("system", expressions);
    system.addRoleMessage("system", bbcode);

    // create participants
    const user: Participant = {name: "user", role: "user"}
    const nixi: Participant = {name: "nixi", role: "assistant"}
    this.chatRegistry.participants.add(user)
    this.chatRegistry.participants.add(nixi)

    // assing middlewares
    
  }

  public addMessage(msg: Message): void {
    const mem: MessageBuffer = this.chatRegistry.getBuffer("messages")
    mem.addRawMsg(msg)
  }

  async act(input: Message): Promise<MessageContext> {
    const nixi: Participant = this.chatRegistry.getParticipant("nixi")!
    
    const msgJson: Message[] = this.buildMessageHistory(input)
    
    let result: BaseAPIChatResponse 
    try {
      result = await this.api.chatCompletion(msgJson);
    } catch (e) {
      console.log("--- Nixi caught an error!")
      throw e;
    }
    
    var newRawMessage: string = this.filterTagNewlines(result["message"]["content"])
    const newMessage: Message = { content: newRawMessage, participant: nixi }

    const respCxt: MessageContext = {
      msgInput: input,
      processedInput: input, // change after implementing inputMiddleware

      message: newMessage,
      rawMessage: result.message.content,
      thinking: result.message.thinking ?? undefined,
      isStreaming: false,
      isComplete: true
    }

    // api result to message
    console.error("--- response --- \n", newRawMessage, "\n---");
    
    // this.postProcess(input, newMessage)
    // this.postResponseChecks(newMessage)

    return respCxt;
  }

  async *actStream(input: Message): AsyncGenerator<MessageContext> {
    const agent: Participant = this.chatRegistry.getParticipant("nixi")!
    const msgJson: Message[] = this.buildMessageHistory(input)

    const respCxt: MessageContext = {
      msgInput: input,
      processedInput: input, // change after implementing inputMiddleware
      message: { content: "", participant: agent },
      rawMessage: '', // accumulate entire message
      thinking: '', // accumulate entire message
      isStreaming: true, // simce this is a streaming response, its always true
      isComplete: false
    }

    try {
      let buffer: string = '';
      let thinkBuffer: string = ''
      let lastRespCxt: MessageContext | undefined = undefined
      for await (const chunk of this.api.streamChatCompletion(msgJson)) {
        respCxt.chunk = ''
        respCxt.thinkingChunk = ''

        if (lastRespCxt) yield lastRespCxt

        if (chunk.message.thinking) {
          thinkBuffer += chunk.message.thinking
          const segments = this.splitSentence(thinkBuffer)
          thinkBuffer = segments.pop() || '' 
          respCxt.thinkingChunk = segments.join(' ')
          respCxt.thinking += segments.join(' ')
        }
        if (chunk.message.content) {
          buffer += chunk.message.content
          const segments = this.splitSentence(buffer)
          buffer = segments.pop() || '' 
          respCxt.chunk = segments.join(' ')
          respCxt.rawMessage += segments.join(' ')
        }

        lastRespCxt = structuredClone(respCxt)
      }
      
      // Flush remaining buffers after stream completes
      if (lastRespCxt) {
        lastRespCxt.thinking += thinkBuffer;
        lastRespCxt.thinkingChunk = thinkBuffer;
        lastRespCxt.rawMessage += buffer;
        lastRespCxt.chunk = buffer;
        lastRespCxt.isStreaming = false;
        lastRespCxt.isComplete = true;
        
        // later might get filled in by outputMiddleware. After implementing this
        if (!lastRespCxt.message.content) lastRespCxt.message.content = lastRespCxt.rawMessage

        yield lastRespCxt;
        // finally run post process
        // this.postProcess(input, completeMessage)
        this.postResponseChecks(lastRespCxt.message)
      }

    } catch (e) {
      console.error("--- Nixi caught an error!")
      throw e
    }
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

  buildMessageHistory(input:Message): Message[] {
    const sys: MessageBuffer = this.chatRegistry.getBuffer("system")
    const mem: MessageBuffer = this.chatRegistry.getBuffer("messages")
    
    // build message history including system and current memory
    const msgJson: Message[] = [
      ...sys.getMessages(),
      ...mem.getMessages(),
      input
    ]

    return msgJson
  }

  private runInputMiddleware(ctx: MessageContext): MessageContext {
    for (const mw of this.inputMiddelware) {
      ctx = mw.process(ctx)
    }
    return ctx
  }

  private async runChunkPipeline(ctx: MessageContext): Promise<MessageContext> {
    for (const mw of this.chunkMiddleware) {
      if (mw.processChunk) ctx = await mw.processChunk(ctx)
    }
    return ctx
  }
  
  private async runCompletePipeline(ctx: MessageContext): Promise<MessageContext> {
    for (const mw of this.outputMiddleware) {
      if (mw.processComplete) ctx = await mw.processComplete(ctx)
    }
    return ctx
  }

  postProcess(input: Message, newMessage: Message) {
    const mem: MessageBuffer = this.chatRegistry.getBuffer("messages")

    // add message
    mem.addRawMsg(input);
    mem.addRawMsg(newMessage)
  }

  postResponseChecks(message: Message) {
    const mem: MessageBuffer = this.chatRegistry.getBuffer("messages")

    const wordcount = this.countVisibleWords(message.content)
    if (wordcount > this.max_Words_in_sentence) {
      console.log(`Word count exceeded: ${wordcount}/${this.max_Words_in_sentence}, adding penalty system message...`)
      mem.addRoleMessage("system", `Your current response is considered long (${wordcount} words). For regular messages, aim under ${this.max_Words_in_sentence}.`)
    }
  }

  /**
   * Remove newlines right after emotion tag. 
   * @param input 
   * @returns 
   */
  filterTagNewlines(input: string): string {
    let output = input;
    let changesMade = false;

    output = output.replace(/(\[\[.*?\]\])\n/g, (match, tag) => {
      changesMade = true;
      return tag + ' ';
    });

    if (changesMade) {
      console.log('Replaced newline after tag(s) with a space.');
    } else {
      console.log('No newlines after tags found.');
    }

    return output;
  }


  countVisibleWords(input: string): number {
    if (!input || typeof input !== 'string') {
      return 0;
    }

    // Step 1: Remove all [[...]] emotion tags (non-greedy match)
    let cleaned = input.replace(/\[\[.*?\]\]/g, '');

    // Step 2: Remove all <...> XML-style tags (including self-closing or malformed)
    cleaned = cleaned.replace(/<[^>]*>/g, '');

    // Step 3: Normalize whitespace and trim
    cleaned = cleaned.replace(/\s+/g, ' ').trim();

    // Step 4: Split by whitespace and filter out empty strings
    const words = cleaned.split(' ').filter(word => word.length > 0);

    return words.length;
  }


  public override exit(): void { }
}
