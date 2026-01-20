import { MessageBuffer } from "../deps/dialogic/memory/MessageBuffer.ts";
import { BaseAgent, BaseAPIChatResponse, utils } from "../deps/dialogic/mod.ts";
import { Participant, Message } from "../deps/dialogic/types/index.ts"

export class Nixi extends BaseAgent {
  max_Words_in_sentence: number = 70
  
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

    // test if participants are registered
    msgs.getMessages()
  }

  public addMessage(msg: Message): void {
    const mem: MessageBuffer = this.chatRegistry.getBuffer("messages")
    mem.addRawMsg(msg)
  }

  async process(input: Message): Promise<Message> {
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
    
    // api result to message
    const newMessage: Message = { content: newRawMessage, participant: nixi }
    console.error("--- response --- \n", newRawMessage, "\n---");
    
    this.postProcess(input, newMessage)
    this.postResponseChecks(newMessage)

    return newMessage;
  }

  async *processStreamBySentence(input: Message): AsyncGenerator<Message> {
    const agent: Participant = this.chatRegistry.getParticipant("nixi")!
    const sentenceEndRegex = /[.!?](?:\s|$)/;
    let buffer: string = '';

    const msgJson: Message[] = this.buildMessageHistory(input)
    let completeMessage: Message = { content: "", participant: agent } 

    try {
      for await (const chunk of this.api.streamChatCompletion(msgJson)) {
        if (chunk.message?.content) {
          buffer += chunk.message.content;
          completeMessage.content += chunk.message.content
        
          // Extract and yield complete sentences
          while (sentenceEndRegex.test(buffer)) {
            const match = buffer.match(sentenceEndRegex);
            if (!match) break;
          
            const endIndex = match.index! + match[0].length;
            const sentence = buffer.slice(0, endIndex).trim();
            buffer = buffer.slice(endIndex);
          
            if (sentence) {
              yield {
                content: sentence,
                participant: agent
              } 
            }
          }
        }
      }
      
      // Flush remaining buffer after stream completes
      if (buffer.trim()) {
        yield {
          content: buffer.trim(),
          participant: agent
        }
      }

      // finally run post process
      this.postProcess(input, completeMessage)
      this.postResponseChecks(completeMessage)
    } catch (e) {
      console.error("--- Nixi caught an error!")
      throw e
    }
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
      mem.addRoleMessage("system", `Your current response is considered long (${wordcount} words). Unless needed, aim under ${this.max_Words_in_sentence}, .`)
    }
  }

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
