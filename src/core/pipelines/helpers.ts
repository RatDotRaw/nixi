export function stripEmotionTags(input: string) {
  return (
    input
      // remove [[ ... ]] emotion markers
      .replace(/\[\[.*?\]\]/g, "")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .join("\n")
  );
}

export function stripXMLTags(input: string) {
  return (
    input
      // remove <tag> and </tag> wrappers
      .replace(/<\/?[a-zA-Z0-9_]+>/g, "")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .join("\n")
  );
}

export function splitSentence(text: string, return_trailing: boolean): string {
  const sentenceEndRegex = /[.!?](?:\s|$)/;
  let sentence: string = "";
  let remaining = text;

  while (true) {
    const match = remaining.match(sentenceEndRegex);
    if (!match) break;

    const endIndex = match.index! + match[0].length;
    sentence = remaining.slice(0, endIndex).trim();
    remaining = remaining.slice(endIndex);
  }

  // only include trailing fragment once nothing more is coming
  if (return_trailing && remaining.trim()) {
    sentence = remaining.trim();
  }

  return sentence;
}
