/**
 * Appends a string to the end of a text file.
 * 
 * If reset is true, it first clears the file before appending.
 * 
 * @param nextWord - The word or piece of word to be appended.
 * @param reset - Whether to clear the file before appending. Defaults to false.
 * @param file - The path to the output text file. Defaults to './obs/subtitle_output.txt'.
 */
async function writeSubtitle(
  nextWord: string,
  reset = false,
  file = './obs/subtitle_output.txt'
): Promise<void> {
  // Clear the file if reset is true
  if (reset) {
    await Deno.writeTextFile(file, "", { create: true });
  }

  // Append the next word to the file
  await Deno.writeTextFile(file, nextWord, { create: true, append: true });
}