# AGENTS.md - AI Coding Conventions

Contract between human devs and AI agents. Code should be maintainable, predictable, and efficient for both humans and machines. Debt usually comes from many small "reasonable" patches, not one bad call — see Section 6.

---

## 1. KISS; Keep It Simple

Simple means the reader understands the code without stopping to think.

- **Straightforward over clever.**If a smart one-liner needs a comment to explain itself, write the plain version instead.
- **Don't overcomplicate.** Fewest moving parts that solve the problem — no extra layers, configs, or abstractions "just in case."
- Solve the problem at hand, not imaginary future problems.
- **Flat > nested.** Guard clauses and early `return`/`continue` over else chains. 3+ levels of nesting means extract a function, not add a 4th level.

## 2. Cohesive & Portable — Modules as Micro-Libraries

A module should read like a micro-library: internals can be tightly (tastefully) coupled, but the boundary should be standalone enough to lift out into another project with minimal changes.

- **Minimal public surface.** Export only what another module legitimately needs.
- **Don't let unrelated concerns leak across that boundary** — e.g. I/O bleeding into domain logic, or a UI dependency in a data module.
- **Don't over-split.** A one-caller wrapper that just forwards a call is indirection, not reuse.

## 3. Guide the Reader. Comment the Why, Not the What

Comments exist to help someone (including your future self) understand the code quickly.

- Every **file**: 1-3 lines on what it provides and why it exists.
- Every **export**: doc comment describing the contract, not the implementation.
- Non-trivial modules: a short overview of how the pieces fit together.
- Inline comments only where the *why* isn't obvious from the code. Omit comments that restate it.

```ts
// Bad — states the obvious:
i += 1; // increment i

// Good — explains intent:
let activeUsers = users.filter(u => u.isActive);
// Must retain first N items; API caps at 100 per page.
let page = items.slice(0, 100);
```

## 4. Boy Scout Rule — Never Leave It Worse

> Leave the code cleaner than you found it — part of finishing the task, not extra credit.

- In functions you modify, fix stale comments, dead code, vague names, and missing guards.
- Elsewhere in the file, don't fix it. List what you noticed in your final message.
- Too long or nested (Sections 1 & 5)? Extract first, then make your change.
- Delete finished TODOs.

## 5. Prevent God Files & Bloat

- **File over ~200 lines or function over ~30? Split it before adding more.** Required, not a judgement call. Exception: inherently flat files (config, constants, generated code).
- **Search before writing.** If similar logic exists, reuse or extend it.
- **Duplication:** never copy existing code. "Wait for ~3 uses" applies only to creating a *new* abstraction.

## 6. Don't Pile — Flag It

Stop before continuing if you hit any of these:

- 3rd+ special case for the same underlying variation → the abstraction is wrong, not the branch.
- A patch on top of a patch (workaround for a workaround).
- Duplicating logic instead of reusing it, because reuse would touch too much right now.

If so: say what you saw, propose the smaller-scope fix, don't just comply and move on.

## 7. Naming

- **File** name reflects its primary export or purpose: `RabbitMQConn.ts` exports `RabbitMQConn`; HTTP helpers → `http-requests.ts`
- **Folder** groups by domain, not type. `src/users/`, `src/orders/` (by domain), not `src/controllers/`, `src/models/`.

```ts
// Bad:
let userArray = db.getAll();
let temp = compTotal(items);
let flag = user.age > 18;

// Good:
let users = db.getAllUsers();
let total = computeTotal(items);
let isAdult = user.age > 18;
```

## 8. Error Handling

- Fail fast at boundaries, recover gracefully inside.
- Domain-specific error types, not bare strings or generic `Error`.
- Never swallow errors. Catch → log+rethrow, or handle+move on. Never catch and return a default to hide a failure.
- Validate at the public API surface. Trust internal calls.

## 9. Testing

- Name tests as sentences: `"returns total when all items are valid"`.
- Cover happy path, edge, and error paths. A test that never fails is useless.

```ts
test("returns the total when all items are valid", () => {
  assertEqual(calculateTotal([{ price: 10, qty: 2 }]), 20);
});

test("throws when item list is empty", () => {
  assertThrows(() => calculateTotal([]));
});
```

## 10. Agent Rules — Read First, Ask When Unsure

- **Read first.** Understand existing patterns before editing. Match local style.
- **Prefer edits over rewrites.** 2-line change > 200-line replacement. A required split (Section 5) is a structural edit, not a rewrite.
- **No speculative code.** Only what the user asked for.
- **When in doubt, ask.** Flag uncertain intent, naming, architecture, or a Section 6 trigger.
  If you can't ask: do the smaller-scope fix and put the flag in your final message.

## 11. Git & Commits

- **Conventional commits:** `type(scope): description`. Types: feat, fix, refactor, chore, docs, test, style. Same format for PR titles.
- **Never commit to main.** If on main, notify user before changes.
- **AI transparency:** `AIAGENT MAJORITY` when agent wrote most of the commit; `AIAGENT USED` for minor contributions.

---

*Project-agnostic. Copy into any repo and adapt to your stack.*