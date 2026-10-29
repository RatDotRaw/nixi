import type {
  MessageContext,
  PipelineStage,
} from "../../../deps/dialogic/types/index";

export default class FilterBadWordStage implements PipelineStage {
  name: string = "wordCount";

  terms: string[] = [];

  constructor(terms: string[]) {
    console.log(`[FilterBadWordsStage]: received ${terms.length} banned words.`)
    this.terms = terms.sort((a, b) => a.length - b.length);
  }

  run(ctx: MessageContext): Promise<MessageContext> {
    const sentence: string = ctx.response?.content || ctx.rawResponse || "";
    if (!ctx.response?.content) return Promise.resolve(ctx);

    ctx.response.content = this.hasExact(sentence).cleaned;
    return Promise.resolve(ctx);
  }

  runStream(ctx: MessageContext): Promise<MessageContext> {
    const sentence: string = ctx.response?.content || ctx.rawResponse || "";
    if (!ctx.response?.content) return Promise.resolve(ctx);

    ctx.response.content = this.hasExact(sentence).cleaned;

    // return early if done, hasExact shoul've catched it.
    if (ctx.isComplete) {
      this.previousString = ""
      return Promise.resolve(ctx);
    }

    ctx.response.content = this.isPrefix(sentence).cleaned;
    return Promise.resolve(ctx);
  }

  hasExact(sentence: string): { found: boolean; cleaned: string } {
    let found = false;
    let cleaned: string = sentence;

    for (const term of this.terms) {
      const re = new RegExp(`\\b${RegExp.escape(term)}\\b`, "gi");
      if (re.test(cleaned)) {
        found = true;
        cleaned = cleaned.replace(re, "<filtered>");
      }
    }

    return { found, cleaned };
  }

  private previousString: string = "";
  isPrefix(sentence: string): { found: boolean; cleaned: string } {
    if (!sentence || !this.terms) return { found: false, cleaned: "" };

    let found = false
    for (let i=0; this.terms.length > i; i++) {
      const t = this.terms[i]
      const lastWord = sentence.slice(-t.length).toLowerCase();
      if (t.toLowerCase().startsWith(lastWord) && t.length > lastWord.length) {
        found = true
        break
      }
    }
    if (found) {
      return { found: true, cleaned: this.previousString }
    }
    this.previousString = sentence;
    return { found: false, cleaned: sentence };
  }
}
