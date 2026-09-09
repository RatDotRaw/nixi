import {
  MessageContext,
  PipelineStage,
} from "../../../deps/dialogic/types/index.ts";

/**
 * Holds incomplete sentences back until they are complete.
 * This leads to chunks (in response.content) of sentences being returned instead of per token.
 */
export default class SentenceSplitStage implements PipelineStage {
  name: string = "CompleteSentenceStage";

  run(ctx: MessageContext): Promise<MessageContext> {
    if (!ctx.response?.content) return Promise.resolve(ctx);

    ctx.response.content = this.splitSentence(ctx.response.content, true).join(
      " ",
    );
    return Promise.resolve(ctx);
  }

  runStream(ctx: MessageContext): Promise<MessageContext> {
    if (!ctx.response?.content) return Promise.resolve(ctx);

    ctx.response.content = this.splitSentence(
      ctx.response.content,
      ctx.isComplete,
    ).join(" ");
    return Promise.resolve(ctx);
  }

  splitSentence(text: string, include_trailing: boolean): string[] {
    const sentenceEndRegex = /[.!?]+(?:<\/[^>]+>)*(?:\s|$)/;
    const sentences: string[] = [];
    let remaining = text;

    while (true) {
      const match = remaining.match(sentenceEndRegex);
      if (!match) break;

      const endIndex = match.index! + match[0].length;
      sentences.push(remaining.slice(0, endIndex).trim());
      remaining = remaining.slice(endIndex);
    }

    // only include trailing fragment once nothing more is coming
    if (include_trailing && remaining.trim()) {
      sentences.push(remaining.trim());
    }

    return sentences;
  }
}
