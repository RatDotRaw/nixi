import type {
  TurnContext,
  TurnPipelineStage,
} from "dialogic/types";
import { splitSentence } from "../../helpers";

/**
 * Holds incomplete sentences back until they are complete.
 * This leads to chunks (in response.content) of sentences being returned instead of per token.
 */
export default class SentenceSplitStage implements TurnPipelineStage {
  name: string = "CompleteSentenceStage";

  run(ctx: TurnContext): Promise<TurnContext> {
    if (!ctx.response?.content) return Promise.resolve(ctx);

    ctx.response.content = splitSentence(ctx.response.content, true)
    return Promise.resolve(ctx);
  }

  runStream(ctx: TurnContext): Promise<TurnContext> {
    if (!ctx.response?.content) return Promise.resolve(ctx);

    ctx.response.content = splitSentence(
      ctx.response.content,
      ctx.isComplete,
    );
    return Promise.resolve(ctx);
  }
}
