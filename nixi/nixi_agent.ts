import { Message } from "../deps/dialogic/memory/Message.ts";
import { MessageBuffer } from "../deps/dialogic/memory/MessageBuffer.ts";
import { BaseAgent, BaseAPIChatResponse, utils } from "../deps/dialogic/mod.ts";
import { Participant } from "../deps/dialogic/memory/mod.ts";

export class Nixi extends BaseAgent {
  async initialize() {
    // initialize different message buffers
    const system: MessageBuffer = this.chatRegistry.createBuffer("system");
    const msgs: MessageBuffer = this.chatRegistry.createBuffer("messages");
    msgs.max_entries = 75;

    // load persona prompts
    const persona = await utils.loadPrompt("persona.md", "./data/prompts");
    const expressions = await utils.loadPrompt("bbcode-xml.md", "./data/prompts");
    const bbcode = await utils.loadPrompt("emotions.md", "./data/prompts");
    system.insert(new Message({ content: "/no_think", role: "system"}))
    system.insert(new Message({ content: persona, role: "system" }));
    system.insert(new Message({ content: expressions, role: "system" }));
    system.insert(new Message({ content: bbcode, role: "system" }));

    // create participants
    const user: Participant = new Participant("user", "user")
    const nixi: Participant = new Participant("nixi", "assistant")
    this.chatRegistry.participants.add(user)
    this.chatRegistry.participants.add(nixi)
    
    // connect and create RabbitMQ channels
  }

  public addMessage(msg: Message): void {
    const mem: MessageBuffer = this.chatRegistry.getBuffer("messages")
    mem.insert(msg)
  }

  async process(input: Message): Promise<Message> {
    const sys: MessageBuffer = this.chatRegistry.getBuffer("system")
    const mem: MessageBuffer = this.chatRegistry.getBuffer("messages")
    const user: Participant = this.chatRegistry.getParticipant("user")!
    const nixi: Participant = this.chatRegistry.getParticipant("nixi")!

    // add message
    mem.insert(input);

    const msgJson = [...this.chatRegistry.getAllBuffers()].flatMap(e => e.toJSON()) // get all messages
    let result: BaseAPIChatResponse 
    try {
      result = await this.api.chatCompletion(msgJson);
    } catch (e) {
      console.log("--- Nixi caught an error!")
      throw e;
    }

    // api result to message
    const newMessage: Message = new Message({ content: result["message"]["content"], participant: nixi })
    console.log("--- response --- \n", result["message"]["content"], "\n---");

    mem.insert(newMessage)

    return newMessage;
  }

  public override exit(): void { }
}
