from core.llm_filter import PromptFilter

word_filter = PromptFilter()

# Simulating a stream
chunks = ["This is ", "a ba", "d wor", "d that ", "should be ", "filtered", " out."]

for chunk in chunks:
    filtered = word_filter.add_token(chunk, False)
    print(f"Processed: {filtered}")

final_result = word_filter.filtered_msg
print(f"Final result: '{final_result}'")