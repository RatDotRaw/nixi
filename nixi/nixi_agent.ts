import { Message } from "../deps/dialogic/memory/Message.ts";
import { MessageBuffer } from "../deps/dialogic/memory/MessageBuffer.ts";
import { api, BaseAgent, BaseAPIChatResponse, mem, utils } from "../deps/dialogic/mod.ts";
import { Participant } from "../deps/dialogic/memory/mod.ts";
import APIError from "../deps/dialogic/api/APIError.ts";

export class Nixi extends BaseAgent {
  async initialize() {
    // initialize different message buffers
    const system: MessageBuffer = this.chatMemory.createBuffer("system");
    const msgs: MessageBuffer = this.chatMemory.createBuffer("messages");
    msgs.max_entries = 75;

    // load persona prompts
    const persona = await utils.loadPrompt("persona.md", "./data/prompts");
    const expressions = await utils.loadPrompt("bbcode.md", "./data/prompts");
    const bbcode = await utils.loadPrompt("emotions.md", "./data/prompts");
    system.insert(new Message({ content: "/no_think", role: "system"}))
    system.insert(new Message({ content: persona, role: "system" }));
    system.insert(new Message({ content: expressions, role: "system" }));
    system.insert(new Message({ content: bbcode, role: "system" }));

    // create participants
    const user: Participant = new Participant("user", "user")
    const nixi: Participant = new Participant("nixi", "assistant")
    this.chatMemory.participants.add(user)
    this.chatMemory.participants.add(nixi)
    
    // connect and create RabbitMQ channels
  }

  async process(input: string): Promise<string> {
    const sys: MessageBuffer = this.chatMemory.getBuffer("system")
    const mem: MessageBuffer = this.chatMemory.getBuffer("messages")
    const user: Participant = this.chatMemory.getParticipant("user")!
    const nixi: Participant = this.chatMemory.getParticipant("nixi")!

    // add message
    const msg: Message = new Message({ content: input, sender: user });
    mem.insert(msg);

    const msgJson = [...this.chatMemory.getAllBuffers()].flatMap(e => e.toJSON()) // get all messages
    let result: BaseAPIChatResponse 
    try {
      result = await this.api.chatCompletion(msgJson);
    } catch (e) {
      console.log("--- Nixi caught an error!")
      throw e;
    }

    console.log("--- response ---");
    console.log(result["message"]["content"]);

    mem.insert(new Message({ content: result["message"]["content"], sender: nixi }))

    return result["message"]["content"];
  }

  public override exit(): void { }
}
