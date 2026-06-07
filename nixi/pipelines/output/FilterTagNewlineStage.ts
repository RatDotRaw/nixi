import { MessageContext, PipelineStage } from "../../../deps/dialogic/types/index.ts";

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
}