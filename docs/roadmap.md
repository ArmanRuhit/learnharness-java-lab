# Java Lab roadmap — feature plan

Planning document for features that can be added to Java Lab. It is a menu, not a
commitment: pick an item, build it under the rules in `AGENTS.md`, then update its
status here and append what you learned to `docs/learnings/LOG.md`.

Legend — **Category:** `compile` (no user code runs) · `runtime` (approved, sandboxed) ·
`simulation` (pure JS). **Effort:** S (hours) · M (about a day) · L (several days).
**Value:** ★★★ core for mastering Java, ★★ useful, ★ nice to have.
**Portable?** whether the pattern transfers to future Go/Rust/Python plugins.

## Recommended next (in order)

1. **C3 multiple examples per lab + B1 Bytecode presets & release compare** (M) — cheap,
   makes the flagship lab much stronger and gives every lab reusable example presets.
2. **A1 Equality, interning & boxing** (M) — the most common Java correctness trap.
3. **A2 Java Memory Model visibility** (L) — the biggest Java mastery topic still missing.
4. **A3 GC & reachability** (M–L) — GC is Java's defining runtime feature.
5. **A4 HashMap internals** (M) — the interview/real-world collection everyone thinks they know.
6. **D1 CI + macOS verification + first release** (S–M) — closes the only untested platform
   and turns the repo into something others can install from a release asset.

If the goal shifts toward **guided teaching and LeetCode-style practice** first, the
sequence is **E1 → E2 → E3 → E5**, then **E4** (native practice sessions) once the verifier
and exercise bank are solid.

**Shipped in 0.2.0:** E1 (sandboxed exercise verifier with the `Check` helper and bytecode
checks) and E2 (sidebar Practice area with 9 curated exercises, hints, solutions and
progress).
**Shipped in 0.3.0:** E3 (lesson cards with concept bullets, prediction prompt/input and
Now-try links) and E5 (deterministic JOL layout-size check, 10th exercise “Fit the snapshot
in 24 bytes”, related-lab link, and “Inspect your solution” buttons that open the learner's
current code in Bytecode / Object layout / Benchmark).
**Implemented and verified in a real LearnHarness v0.9.3 practice session:** E4 native
practice sessions via `java_coding` (`registerProblemType` + `registerProblemRenderer`).
Next practice step: E6 progress/spaced review.

## Track A — New mastery labs

| ID | Feature | Category | Effort | Value | Portable? |
| --- | --- | --- | --- | --- | --- |
| A1 | Equality, interning & boxing (`java_equality`) | runtime | M | ★★★ | pattern only |
| A2 | Java Memory Model visibility (`java_jmm`) | simulation | L | ★★★ | yes |
| A3 | GC & reachability (`java_gc`) + optional GC-log observer | simulation (+runtime later) | M–L | ★★★ | yes |
| A4 | HashMap internals (`java_hashmap`) | simulation | M | ★★★ | pattern only |
| A5 | JIT compilation & inlining (`java_jit`) | runtime | M–L | ★★ | pattern only |
| A6 | Compiler diagnostics / "javac explains" (`java_compile`) | compile | S–M | ★★ | pattern only |

### A1 — Equality, interning & boxing

- **Why:** `==` vs `equals`, string pool vs `new String`, compile-time constant folding
  (`"a" + "b"` is interned, runtime concat is not), `Integer` cache −128..127, autoboxing
  identity traps, record/array `equals` behaviour, `Objects.equals`, `compareTo`.
- **Sketch:** runtime lab with an injected helper in the style of `Trace`: the learner writes
  comparisons with a marker such as `LAB_SAME.booleanRow("label", a, b)` or `LAB_SAME.check(a, b)`;
  the helper prints one structured row per comparison (identity, `equals`, runtime classes);
  the plugin parses it into a table with a short explanation per row. Ship presets: string
  pool, runtime concat, Integer cache, records, arrays, `Objects.equals`.
- **Needs first:** decide helper API (must not accidentally unbox or intern values);
  consider a compile-time note when javac folded a constant (ties into Bytecode).

### A2 — Java Memory Model visibility

- **Why:** stale reads, missing `volatile`, `synchronized` flush/happens-before, data races,
  double-checked locking, safe publication, `x++` not being atomic even on a `volatile`
  field, `final` field semantics.
- **Sketch:** new engine in `src/models.js`: shared variables live in main memory, each
  thread has a working copy; operations: plain read/write, volatile read/write,
  lock/unlock (synchronized), start/join; the scheduler explores interleavings (manual
  stepping like Threads). UI shows main memory beside per-thread cached values and flags
  when a thread reads a stale value. Presets: visibility loop that never ends without
  `volatile`, lost update on `volatile count++`, broken DCL, safe publication via
  `volatile`/`final`, lock-protected counter.
- **Needs first:** keep the simple atomic-counter engine for `java_threads`; add JMM as a
  new tab or a second mode so existing Threads lessons stay clean. Reuse the schedule/undo
  code.

### A3 — GC & reachability

- **Why:** reachability vs scope, GC roots, reference cycles, weak/soft/phantom references,
  `Cleaner`/finalization, memory leaks through listeners/caches, generational hypothesis,
  minor vs major collections.
- **Sketch (simulation):** small object-graph DSL (e.g. `root stack a`, `a -> b`,
  `weak cache c`, `soft cache d`, `clear stack a`, `alloc 64`); compute GC roots; step
  through mark → sweep; show live/collected objects and retained bytes. Second mode:
  Eden/Survivor/Old promotion with allocations and GC triggers. Presets: self-referencing
  cycle collected, static listener leak, cache holding everything, weak reference cleared.
- **Later (runtime):** optional GC-log observer lab with a tiny heap (`-Xmx32m`) parsing
  `-Xlog:gc` lines under approval; label it as observation, not a deterministic model.

### A4 — HashMap internals

- **Why:** `hashCode`/`equals` contract, spread `h ^ (h >>> 16)`, index `(n - 1) & hash`,
  load factor 0.75, doubling resize, collision chains, treeify at 8 / untreeify at 6,
  iteration order.
- **Sketch (simulation):** keys entered as strings (compute Java `String.hashCode` in JS,
  including the 32-bit wrap) or explicit hash numbers; operations `put`, `get`, `remove`;
  step through bucket index, collisions, resize events and treeification; presets:
  collide-everything bad hashCode, normal String keys, resize at 12 → 24, shrink.
  UI: bucket array with chains, current key highlighted, event log.

### A5 — JIT compilation & inlining

- **Why:** tiered compilation (interpreter → C1 → C2), hot-method thresholds, inlining,
  uncommon traps/deoptimization; explains *why* Benchmark needs warmup.
- **Sketch (runtime):** run a small program with a hot loop under `-XX:+PrintCompilation`
  (and, if it works on a product JDK, `-XX:+UnlockDiagnosticVMOptions -XX:+PrintInlining`);
  parse the log into a per-method timeline (compile id, tier, ms) and an inlining tree;
  presets: hot loop, method too large to inline, deoptimization. Link results with the
  Benchmark lab.
- **Needs first:** experiment with the flags on JDK 21/25 product builds (log a learning
  entry), decide run timeout (may need a bit more than 4 s) and log parsing fixtures.

### A6 — Compiler diagnostics / "javac explains"

- **Why:** learning to read javac errors and warnings is a core skill: cannot find symbol,
  incompatible types, missing return, unreachable statement, unhandled checked exception,
  duplicate class, unchecked/rawtypes/deprecation warnings.
- **Sketch (compile):** reuse `compileJava` with `-Xlint:all`; show diagnostics grouped and
  attach plain-English hints to common error keys; offer "broken" presets the learner fixes.
  No new toolchain needed.

## Track B — Deepen existing labs

| ID | Feature | Category | Effort | Value |
| --- | --- | --- | --- | --- |
| B1 | Bytecode: example presets + side-by-side release compare + verbose detail toggle | compile | M | ★★★ |
| B2 | Object layout: more shapes (record, inheritance, inner class, arrays, `@Contended`) | compile | S–M | ★★ |
| B3 | Types: lambda target typing, boxing/unboxing, generics/erasure, bridge methods, checked exceptions | compile | M | ★★ |
| B4 | Exceptions: checked-exception diagnostics, `finally` overriding return, multi-catch, custom hierarchy | runtime | S–M | ★★ |
| B5 | Resources: more presets (return in try, Java 9 resource variables) + link to TWR bytecode | runtime | S | ★★ |
| B6 | Benchmark: mode/param presets (constant folding, dead code, boxed vs primitive, string building) | runtime | M | ★★ |
| B7 | Threads: presets (lost update, fetch_add, deadlock, reentrancy) + “atomic equivalent” hints | simulation | S | ★★ |
| B8 | Cache: presets (false sharing with layout tie-in, array vs list, matrix traversal) | simulation | S | ★★ |

Details worth remembering:

- **B1 presets:** lambdas & method refs, switch (string/enum), try-with-resources, records /
  enums / sealed, varargs, bridge methods, autoboxing in loops, synchronized. Release compare:
  two selects (e.g. Java 8 vs 21) rendering two bytecode cards side by side; a release that
  cannot compile the snippet shows javac's error in its card, like the C++ target errors.
  Verbose toggle: constant pool, `BootstrapMethods`, line-number table.
- **B2:** `@Contended` needs `-XX:-RestrictContended` to affect user classes — verify JOL
  output first. Arrays need a different JOL entry path (`[I`, `[Ljava.lang.String;`), decide
  whether to accept array expressions or add preset helpers.
- **B3:** lambda markers currently fail against the generic `JAVA_LAB` marker; add marker
  overloads or a separate `JAVA_LAB_TARGET` marker so javac can infer functional targets.
  Bridge methods are best shown through a Bytecode preset.
- **B6:** keep harness rules honest (loop-carried `x = f(x) | 1`, warmups, forks); never
  present numbers without per-iteration values.

## Track C — Teaching, UX & editor

| ID | Feature | Effort | Value | Notes |
| --- | --- | --- | --- | --- |
| C1 | Prediction-first flow | M–L | ★★★ | Optional “Your prediction” input per lab before running; compare with result, then reveal. Per-lab predictor types: number, choice, text. Never blocks running. |
| C2 | Editor upgrade | M | ★★ | Line-number gutter, Java syntax highlight, Tab/Shift-Tab indent, auto-indent on Enter, Ctrl/Cmd+Enter to run. Keep textarea semantics, IME and jsdom tests working. |
| C3 | Multiple examples per lab | M | ★★★ | Catalog `examples: [{ label, code, challenge }]`; source header gets an example picker; reset returns to the chosen example. Enables B1/B2/B4/B5/B6/B8 presets. |
| C4 | Saved snippets / notebook | M–L | ★★ | Optional per-lab saved drafts under `ctx.dataDirectory` with versioned schema + migrations; or skip storage and rely on export. |
| C5 | Copy & export results | S | ★★ | “Copy as Markdown” on results (tables, traces, code fences), copy stack trace, copy event list. Useful for notes and the LearnHarness graph. |
| C6 | Accessibility & theme pass | S | ★★ | Light-theme check, `tablist`/`tab` roles + arrow keys, focus order, empty-state captions (“Press Analyze…”), reduced-motion check. |
| C7 | Settings self-check | S–M | ★★ | “Run self-check” button: JDK detection, javap, helper jar, JOL/JMH assets, sandbox, tiny compile/run; prints a pass/fail list. |

- **C1 predictor examples:** Threads → final counter (number); Cache → hits (number);
  Bytecode → count of `invokedynamic` or which construct survives (choice); Layout → size in
  bytes; Types → guessed type (text/choice); Exceptions → failing line; Benchmark → which is
  faster and why (choice + short reason).
- **C2** should stay lightweight: a gutter overlay plus simple token highlighting is enough;
  avoid a heavy editor dependency unless bundle size stays reasonable (current ZIP ≈ 2.6 MiB).

## Track E — Teaching, practice & LeetCode-style exercises

LearnHarness already ships a generic **Coding questions** core plugin (`coding-questions`,
enabled by default) and the native practice-problem API (`registerProblemType` +
`registerProblemRenderer`, present in v0.9.3). Core coding questions are generic,
agent-authored and **not sandboxed**. Java Lab's angle is different: a curated Java-first
exercise bank, sandboxed verification, and evidence follow-ups (bytecode, layout, benchmark,
thread traces) that only this plugin can show. Do not rebuild a generic coding-question
editor; build the Java-specific verifier and exercises, and plug them into both the Java Lab
sidebar and native practice sessions.

| ID | Feature | Effort | Value | Notes |
| --- | --- | --- | --- | --- |
| E1 | Sandboxed exercise verifier | M–L | ★★★ | **Shipped (0.2.0).** `src/verify.js`: compile user class + plain-Java `Check` helper + test class in a temp dir, run under approval in the existing sandbox (4 s, 64 KiB, 128 MB), parse `jl-check` rows until `jl-check END`. No JUnit. Blocks `System.exit`, keeps the runtime import policy, and supports `bytecode-not-contains` checks via `javap`. |
| E2 | Sidebar **Practice** area + curated bank | M–L | ★★★ | **Shipped (0.2.0).** Separate from the three lab categories. 9 exercises in `src/exercise-bank.js`; list, statement, examples, starter editor, **Run sample tests** / **Submit**, per-case pass/fail rows, hint ladder, solution reveal after a first run, progress in `<ctx.dataDirectory>/practice-progress.json`. |
| E3 | Guided lesson flow (explain → predict → try → verify → inspect) | M | ★★★ | **Shipped (0.3.0).** `lessons` in `src/shared.js`: 3–5 concept bullets, one prediction prompt + optional free-text prediction input (kept per lab draft), and “Now try” buttons that open the matching exercise (or Browse practice for Benchmark). Lab challenges remain visible; no quiz engine yet. |
| E4 | Native practice sessions: `java_coding` problem type | L | ★★★ | **Verified in real LearnHarness v0.9.3 UI (2026-12-29).** `src/java-coding-contract.js` defines plain JSON schemas and synchronous problem validation; `src/java-coding.js` registers the `java_coding` tool and adapts E1 `verifyExercise` into finite observations (visible rows with expected/actual, hidden counts + first mismatch only, structural checks, policy/compile errors). `src/java-coding-view.js` provides the dock editor (starter, constraints, collapsed hints, textarea), submitted-result view (code, compiler, sample/hidden details, checks) and processing badge. Real practice screenshots confirm: failed submission with visible expected/actual and hidden 3/7 + first mismatch only; compile error with `Tests were not run.`; passed 4/4 + hidden 7/7; `conclude` model solution; next problem dock with starter, constraints, hints and Submit. Polish applied after screenshots: removed duplicated payload title in the editor, deduplicated compiler/java version, fixed hidden mismatch pluralization. |
| E5 | Evidence follow-ups (“Inspect my solution”) | M | ★★★ | **Shipped (0.3.0).** Solved exercises show inspect buttons: **Open in Bytecode**, **Open in Object layout**, and Benchmark when the solution matches the `a`/`b` signature; the learner's current draft is prefilled (layout record = first top-level type). Related-lab button on every exercise. Static checks now include `layout-max-size` (JOL in the sandbox) besides `bytecode-not-contains`, verified by the new **Fit the snapshot in 24 bytes** exercise (starter 40 B → target ≤ 24 B). |
| E6 | Progress, spaced review, quiz questions | M–L | ★★ | Attempt history per exercise, “review due” list, optional teaching question type for predict-output / spot-the-bug quizzes (only if core coding questions don’t cover the need). |

### Exercise shapes (Java-first, not LeetCode grinding)

- **Method task** — implement `Solution.solve(...)`; tests call it with inputs/expected values.
- **Fix the bug** — failing tests reveal the misconception (e.g. `==` on strings, wrong `equals`
  contract, missing `close`, leaking reference).
- **Refactor under constraints** — tests pass, plus structural checks (no boxing, no allocation
  in the loop, fit a layout budget, close in reverse order).
- **Predict then verify** — learner predicts output/exception, then runs to confirm (ties to E3).
- **Explain with evidence** — “why is this fast/slow?” answered by benchmark + bytecode diff.

First bank (8–12): `equals`/`hashCode` contract, string pool/`==` fix, try-with-resources
close order, `Map.get` unboxing NPE, make a counter safe (`AtomicInteger`/lock), generics
signature task, custom exception with cause, LRU with `LinkedHashMap`, layout-budget class
(JOL), no-boxing sum (bytecode check). Every exercise maps to a mastery outcome and an
existing lab.

### Design decisions to settle before E2/E4

1. **Approval UX:** is clicking **Run/Submit** in the Practice area itself the approval (code
   is visible, sandbox still applies, like the sidebar `run` handle), or does every attempt
   show the review dialog? Recommended: the explicit Run/Submit click is the approval for
   practice; agent tool calls outside practice keep the review queue.
2. **Hidden tests:** what detail is shown on failure — full expected/actual, first mismatch
   only, or pass/fail count? Recommended: full detail for visible tests, first mismatch for
   hidden tests; observations sent to the model follow the same rule.
3. **Test authoring for agent-posed problems:** the practice agent writes the test class in
   the payload using the `Check` helper; validate compile-ability and bound test counts.
4. **Duplication with core `coding-questions`:** leave core alone; Java Lab’s added value is
   sandboxing + curated content + evidence links. Practice sessions can use `java_coding`
   for Java-specific problems while generic questions stay on the core plugin.

## Track D — Verification, shipping & portability

| ID | Feature | Effort | Value | Notes |
| --- | --- | --- | --- | --- |
| D1 | GitHub Actions CI | S–M | ★★★ | `ubuntu-latest`: JDK 21, install bubblewrap, `npm ci`, `npm test`, `npm run package`, upload ZIP. `macos-latest`: same tests — this exercises the untested `sandbox-exec` profile. Optional JDK 25 matrix job. |
| D2 | First GitHub release + catalog | S | ★★ | Tag `v0.1.0`, attach `release/learnharness-java-lab-0.1.0.zip`, keep `learnharness-plugin` topic; then request listing in LearnHarness Community plugins (maintainer approval). |
| D3 | Newer JDK support | S–M | ★★ | Test JDK 25 LTS (current list is 8/11/17/21). Check whether `--release 8` still works there; derive the release list from the detected JDK instead of hard-coding. |
| D4 | Windows compile/simulation support | M | ★ | Verify `javac.exe`/`javap.exe`, path separators, `scrub` for Windows home paths, install script; document runtime labs remain unavailable. Currently UNVERIFIED. |
| D5 | Portability extraction | L (later) | ★★ | Keep `models.js`, runner, sandbox launcher, approval queue, frontend shell and tests language-neutral; start the Go plugin only after the Java lab set stabilizes (see `docs/portability.md`). |

## Feasibility notes

- **Known-good plumbing:** anything using `javac`/`javap`, the javac API helper, JOL, JMH,
  the injected-helper pattern (`Trace`), compile-time markers, pure JS models, approval flow
  and the Bubblewrap runner. New labs in those shapes are mostly adapter + UI work.
- **Experiment before promising:** `-XX:+PrintInlining` on product JDKs; `@Contended` with
  `-XX:-RestrictContended` + JOL; arrays in JOL; `--release 8` on JDK 25; macOS
  `sandbox-exec` profile; Windows path handling; timeout needed for a JIT-log run.
- **Explicitly out of scope (guardrails):**
  - JIT machine-code viewing via `hsdis` (external platform-specific binary, brittle) and
    GraalVM native-image (heavyweight, slow).
  - Maven/Gradle dependency resolution or arbitrary classpaths (no network, self-contained
    snippets only).
  - File, network, reflection and process APIs in runtime labs (blocked by policy and sandbox).
  - A Java debugger (JDWP) or IDE features; the labs are small experiments, not an IDE.
  - Other JVM languages (Kotlin, Scala) and C++ Lab parity work.
  - Real multi-threaded runtime execution labs: deterministic JMM simulation teaches more
    and stays reproducible.

## How to take an item

1. Read `AGENTS.md`, this file, `docs/learnings/LOG.md` and `docs/portability.md`.
2. Mark the item’s status here (e.g. `→ in progress`) and run any “needs first” experiment;
   log the result immediately.
3. Build under the existing layering: catalog in `src/shared.js`, policy in `src/policy.js`,
   engine/analyzer, backend tool, renderer, tests, fixtures.
4. Add the lab to `docs/curriculum.md` with mastery outcomes and status; append learnings;
   update `docs/portability.md` when a lesson generalizes.
5. Run `npm test`, `npm run check`, install locally and verify in the real LearnHarness view.
6. Commit with the item ID in the message (e.g. `feat(gc): add GC reachability lab (A3)`).

## Status board

| ID | Status |
| --- | --- |
| E1, E2 | done in 0.2.0 (9 exercises) |
| E3, E5 | done in 0.3.0 (lessons, layout check, 10 exercises, inspect buttons) |
| E4 | done; verified in real v0.9.3 practice UI (2026-12-29) |
| A1–A6, B1–B8, C1–C7, D1–D5, E6 | proposed |
