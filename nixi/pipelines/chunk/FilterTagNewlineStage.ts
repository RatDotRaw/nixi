import type { MessageContext, PipelineStage } from "../../../deps/dialogic/types/index";

/**
 * Remove newlines right after emotion tag. 
 */
export default class FilterTagNewlineStage implements PipelineStage {
  name: string = "filterTagNewlineStage";
  
  run(ctx: MessageContext): Promise<MessageContext> {
    if (!ctx.response?.content) return Promise.resolve(ctx)

    let output = ctx.response.content;
    let changesMade = false;

    output = output.replace(/(\[\[.*?\]\])\n/g, (_match, tag) => {
      changesMade = true;
      return tag + ' ';
    });

    ctx.response.content = output

    if (changesMade) {
      console.log('Replaced newline after tag(s) with a space.');
    } else {
      console.log('No newlines after tags found.');
    }

    return Promise.resolve(ctx)
  }

  runStream(ctx: MessageContext): Promise<MessageContext> {
    throw new Error("Method not implemented.");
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
}