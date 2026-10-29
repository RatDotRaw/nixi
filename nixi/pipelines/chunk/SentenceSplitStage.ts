import type {
  MessageContext,
  PipelineStage,
} from "../../../deps/dialogic/types/index";
import { splitSentence } from "../../helpers";

/**
 * Holds incomplete sentences back until they are complete.
 * This leads to chunks (in response.content) of sentences being returned instead of per token.
 */
export default class SentenceSplitStage implements PipelineStage {
  name: string = "CompleteSentenceStage";

  run(ctx: MessageContext): Promise<MessageContext> {
    if (!ctx.response?.content) return Promise.resolve(ctx);

    ctx.response.content = splitSentence(ctx.response.content, true)
    return Promise.resolve(ctx);
  }

  runStream(ctx: MessageContext): Promise<MessageContext> {
    if (!ctx.response?.content) return Promise.resolve(ctx);

    ctx.response.content = splitSentence(
      ctx.response.content,
      ctx.isComplete,
    );
    return Promise.resolve(ctx);
  }
}
