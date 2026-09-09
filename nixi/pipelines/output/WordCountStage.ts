import {
  MessageContext,
  PipelineStage,
} from "../../../deps/dialogic/types/index.ts";
import { MessageBuffer } from "../../../deps/dialogic/memory/mod.ts";
import { Role } from "../../../deps/dialogic/mod.ts";

export default class WordCountStage implements PipelineStage {
  name: string = "wordCount";

  constructor(
    private maxWords: number,
    private chatRegistry: MessageBuffer,
  ) {}

  run(ctx: MessageContext): Promise<MessageContext> {
    if (!ctx.response?.content) return Promise.resolve(ctx);

    const wordcount = this.countVisibleWords(ctx.response.content);
    if (wordcount > this.maxWords) {
      console.log(
        `Word count exceeded: ${wordcount}/${this.maxWords}, adding penalty system message...`,
      );
      this.chatRegistry.add(
        `Your current response is considered long (${wordcount} words). For regular messages, aim under ${this.maxWords}.`,
        { staticRole: Role.Tool },
      );
    }

    return Promise.resolve(ctx);
  }

  runStream(ctx: MessageContext): Promise<MessageContext> {
    return this.run(ctx);
  }

  countVisibleWords(input: string): number {
    if (!input || typeof input !== "string") {
      return 0;
    }

    // Step 1: Remove all [[...]] emotion tags (non-greedy match)
    let cleaned = input.replace(/\[\[.*?\]\]/g, "");

    // Step 2: Remove all <...> XML-style tags (including self-closing or malformed)
    cleaned = cleaned.replace(/<[^>]*>/g, "");

    // Step 3: Normalize whitespace and trim
    cleaned = cleaned.replace(/\s+/g, " ").trim();

    // Step 4: Split by whitespace and filter out empty strings
    const words = cleaned.split(" ").filter((word) => word.length > 0);

    return words.length;
  }
}
