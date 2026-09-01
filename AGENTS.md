# AGENTS.md - AI Coding Conventions

Contract between human devs and AI agents. Code should be maintainable, predictable, and efficient for both humans and machines. Debt usually comes from many small "reasonable" patches, not one bad call — see Section 6.

---

## 1. KISS; Keep It Simple

Simple means the reader understands the code without stopping to think.

- **Straightforward over clever.** If a smart one-liner needs a comment to explain itself, it's not simple — write the plain version instead.
- **Don't overcomplicate.** Use the fewest moving parts that solve the problem — no extra layers, configs, or abstractions "just in case."
- Solve the problem at hand, not imaginary future problems.
- **Flat > nested.** Guard clauses > else chains; `continue`/`return` early instead of wrapping the rest of a block in an `if`. Hitting 3+ levels of nesting is the signal to extract a function, not add a 4th level.

```ts
// Do — obvious at a glance:
if (!user?.isActive) return null;
return user.profile;

// Over — have to trace all paths:
if (user) { 
  if (user.isActive) { 
    return user.profile; 
  } else { 
    return null; 
  } 
}

// Same idea in a loop — continue early instead of wrapping the body:
for (const order of orders) {
  if (!order.isPaid) continue;
  dispatch(order);
}
```

## 2. Cohesive & Portable — Modules as Micro-Libraries

A module should read like a micro-library: internals can be tightly (tastefully) coupled, but the boundary around it should be standalone enough to lift out and drop into another project with minimal changes.

- **Minimal public surface.** Export only what another module legitimately needs.
- **Don't let unrelated concerns leak across that boundary** — e.g. I/O bleeding into domain logic, or a UI dependency creeping into a data module.
- **Don't over-split.** A one-caller wrapper that just forwards a call isn't reuse, it's indirection. Factor out once the pattern shows up ~3 times.

## 3. Guide the Reader — Comment the Why, Not the What

Comments exist to help someone (including your future self) understand the code quickly.

- Every **file**: 1-3 lines explaining what it provides and why it exists.
- Every **export**: doc comment describing contract, not implementation.
- Every **non-trivial block**: brief inline comment explaining *why*, not *what*.
- **Module-level doc comments** when a module is non-trivial, give an overview of its purpose and how pieces fit together. Skip it if obvious from its name.
- Use doc comments to create clarity.
- Omit comments that restate the code.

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

- **Fix the rot you see in any file you touch**: stale comments, dead code, bad naming, missing guards. Part of "done," not a nice-to-have.
- **Shipping next to obvious rot you noticed and ignored is a failure**, not a neutral outcome.
- Too long or nested (Sections 1 & 5)? Extract first, then make your change.
- Delete finished TODOs on sight — don't leave them for "later."

```ts
// Touch a file → leave it better:
// - Rename vague `data` / `temp` variables
// - Add the null check you noticed was missing
// - Group related declarations together with blank-line sections
// - Add section comments for distinct groups in the same file
```

## 5. Prevent God Files & Bloat

- **File over ~200 lines or function over ~30? Split it before adding more.** Required, not a judgement call — the exception is files that are inherently flat lists (config, constants, generated code).
- **Don't rewrite what exists.** Before writing new code, check if you can extend or compose existing abstractions.
- **Duplication is cheaper than the wrong abstraction.** Don't prematurely abstract, wait until you see the pattern 3 times.

```ts
// Too long → consider splitting:
function handleOrder(input) {
  let order = validateOrder(input);
  let payment = processPayment(order);
  return dispatch(order, payment);
}
function validateOrder(input) { /* ... */ }
function processPayment(order) { /* ... */ }
function dispatch(order, payment) { /* ... */ }
```

## 6. Don't Pile — Flag It

Stop before continuing if you hit any of these:

- 3rd+ special case for the same underlying variation → the abstraction is wrong, not the branch.
- A patch on top of a patch (workaround for a workaround).
- Duplicating logic instead of reusing it, because reuse would touch too much right now.

If so: say what you saw, propose the smaller-scope fix, don't just comply and move on.

## 7. Naming — Say What It Holds

- **File** name reflects its primary export or purpose. `RabbitMQConn.ts` → `RabbitMQConn`; a collection of HTTP helpers → `http-requests.ts`.
- **Folder** groups by domain or layer, not by type. `src/users/`, `src/orders/` (by domain), not `src/controllers/`, `src/models/` (by type).
- **Variables** say what they hold: `user` not `userObject`, `users` not `userArray`.
- **Booleans** read as predicates: `isReady`, `hasPermission`, `shouldRetry`.

```ts
// Bad:
let userArray = db.getAllUsers();
let temp = computeTotal(items);
let flag = user.age > 18;

// Good:
let users = db.getAllUsers();
let total = computeTotal(items);
let isAdult = user.age > 18;
```

## 8. Error Handling

- Fail fast at boundaries, recover gracefully inside.
- Domain-specific error types, not bare strings or generic `Error`.
- Never swallow errors. Catch -> log+rethrow or handle+move on.
- Validate at public API surface. Trust internal calls.

```ts
class PaymentError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "PaymentError";
    this.code = code;
  }
}

function charge(amount) {
  if (amount <= 0) throw new PaymentError("INVALID_AMOUNT", "Amount must be positive");
}
```

## 9. Testing

- Test behaviour, not implementation. Renaming private methods shouldn't break tests.
- One assertion theme per test case. Multiple assertions in one test is a smell.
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

## 10. Imports

- Order: standard library -> external -> internal. Blank line between groups.
- Explicit imports over wildcards (`import { foo }` not `import *`).
- Don't import what you don't use.

```ts
import { readFile } from "std/fs";
import { Router } from "some-framework";
import { User } from "@/types/domain";
import { createUser } from "@/app/user-service";
```

## 11. Agent Rules — Read First, Ask When Unsure

- **Read first.** Understand existing patterns before editing. Match local style.
- **Prefer edits over rewrites.** 2-line change > 200-line replacement — a required split (Section 5) is a structural edit, not a rewrite, don't skip it just to keep the diff small.
- **No speculative code.** Only what the user asked for.
- **Reuse before writing.** Search for helpers before creating new ones.
- **When in doubt, ask.** Flag uncertain intent, naming, architecture, or a Section 6 trigger.

## 12. Git & Commits

- **Conventional commits:** `type(scope): description`. Types: feat, fix, refactor, chore, docs, test, style. Same format for PR titles.
- **Never commit to main.** If on main, notify user before changes.
- **AI transparency:** `AIAGENT MAJORITY` when agent wrote most of the commit; `AIAGENT USED` for minor contributions.

---

*Project-agnostic. Copy into any repo and adapt to your stack.*