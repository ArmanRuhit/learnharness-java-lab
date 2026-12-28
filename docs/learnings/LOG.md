# Learnings log

Newest entries go at the end. See `README.md` for the format and rules.

## 2026-12-28 — LearnHarness plugin surface used by a working sidebar/agent plugin

- **Area:** learnharness-api
- **Observation:** A plugin without the TypeScript SDK can be plain ESM frontend + CJS
  backend bundled by esbuild. Frontend uses `ctx.registerView({ id, name, mount(container, signal) })`,
  `ctx.registerAction` + `ctx.placeAction({ actionId, location: "sidebar" })`,
  `ctx.onNotification`, `ctx.call(handle, args)`, `ctx.ui.openDialog({ title, onClose, content(container) }, { signal })`
  (returns a handle with `dispose()`), `ctx.registerToolRenderer({ toolName, mount(container, call) })`
  where `call.state` is `"output-available"` or `"output-error"`, and
  `ctx.registerSettings(containerFn)` returning a cleanup. Backend uses
  `ctx.handle(name, fn)`, `ctx.events.emit(topic, data)`, `ctx.signal`,
  `ctx.registerInstructions({ agents, text })`, `ctx.registerTools({ agents, create })` where each
  tool has `name`, `label`, `description`, JSON-schema `parameters`, and
  `execute(_id, input, signal) -> { content: [{ type: "text", text }], details }`. Plugin code/assets
  are at `ctx.directory`; the installed layout is `<plugins-dir>/<manifest.id>/dist/{manifest.json,main.js,backend.cjs,styles.css,assets/}`.
  Host CSS variables (`--background`, `--border`, `--foreground`, `--muted-foreground`, `--font-mono`)
  and `light-dark()` work for theming; scope all CSS under one wrapper class.
- **Evidence:** read `vardan-developer/learnharness-cpp-lab` (`src/backend.js`, `src/frontend.js`,
  `manifest.json`, `scripts/build.mjs`), LearnHarness `docs/plugin-authoring.md` and
  `skills/learnharness-plugins/SKILL.md`; verified by `tests/backend.test.js` against bundled
  `dist/backend.cjs`.
- **Reuse:** LearnHarness-plugin-only (later Go/Rust/Python plugins copy this exact surface).
- **Follow-up:** verify frontend rendering/dialog in the real LearnHarness 0.9.3 sidebar.

## 2026-12-28 — Local JDK detection should trust java.home, not the PATH entry

- **Area:** jdk-toolchain
- **Observation:** Environment: Linux, JDK 21.0.11 Corretto via sdkman (`JAVA_HOME` →
  `~/.sdkman/candidates/java/current` → `21.0.11-amzn`). `java -XshowSettings:properties -version`
  prints `java.home`, `java.version`, `java.vendor` to stderr; `java.home` is the authoritative
  install root to read `bin/javac` and `bin/javap` from and to bind in the sandbox. PATH may
  contain symlinks or stubs (`/usr/bin/javac` on macOS), so resolve `java.home`, then verify JDK
  tools exist there. Startup is fast here: javac ~0.24 s, compiled `java` run ~0.03 s.
- **Evidence:** `/tmp/opencode/java-exp` timing runs; `src/jdk.js` `inspectCandidate`.
- **Reuse:** language-agnostic pattern (ask the toolchain for its real home, then derive tools);
  Java-specific flags.
- **Follow-up:** check detection on a macOS stub-only install.

## 2026-12-28 — `-XX:+PrintFieldLayout` is not usable on normal JDKs; JOL core is enough

- **Area:** jvm-internals
- **Observation:** `java -XX:+UnlockDiagnosticVMOptions -XX:+PrintFieldLayout ...` fails on
  JDK 21.0.11 with "VM option 'PrintFieldLayout' is notproduct and is available only in debug
  version of VM". `jol-core-0.17.jar` alone (no `jol-cli`, no jopt-simple) can print layouts via
  `ClassLayout.parseClass(type).toPrintable()`. It emits `# WARNING: Unable to get Instrumentation...`
  and Serviceability Agent lines on stdout; filter lines starting with `# WARNING`.
  `Class.forName(name, false, loader)` + JOL does **not** run static initializers (verified with a
  class whose static block throws; JOL still prints its layout).
  Sample layout (`char tag; double value; int id; boolean flag; String name;`) on JDK 21:
  default → 32 bytes, header mark 0..7, class 8..11, `id` @12 (size 4), `value` @16 (8), `tag` @24 (2),
  `flag` @26 (1), gap @27 (1), `name` @28 (4); internal loss 1, external loss 0.
  `-XX:-UseCompressedOops` → 40 bytes, `name` size 8 (header class still 4).
  `-XX:-UseCompressedClassPointers` → 40 bytes, header class 8 (mark 8, total 16), external alignment gap 4.
  HotSpot reordered fields; source order is not layout order.
- **Evidence:** `/tmp/opencode/java-exp` runs; `tests/labs.test.js` "layout:" tests;
  `parseJol` in `src/compile.js`.
- **Reuse:** Java/JVM-only (compressed oops/class pointers and JOL are HotSpot specifics).
- **Follow-up:** test records, inheritance, arrays and `@Contended` output shapes before adding examples.

## 2026-12-28 — javac compiler API can resolve expression types, overloads and var

- **Area:** java-lang
- **Observation:** A small helper run with the JDK (`jdk.compiler` public API) can parse/attribute
  a source file in memory: `ToolProvider.getSystemJavaCompiler().getTask(...)` → `JavacTask.parse()` →
  `analyze()`, then `Trees.getTypeMirror(new TreePath(...))` gives the argument's own static type
  (e.g. `int` for `Math.max(1, 2)`, even when passed to a generic marker method),
  `Trees.getElement(path)` gives the resolved `ExecutableElement` (selected overload:
  `java.lang.Math.max(int, int)`) or `VariableElement`; `Types.erasure` gives the erased type.
  Injecting `import static javalab.Markers.JAVA_LAB;` at line 1 lets markers parse as real calls
  to a compiled `public static <T> void JAVA_LAB(T value) {}`; compile diagnostics then need
  their line numbers reduced by 1. `var` declarations have `VariableTree.getType() == null`
  right after parse (before attribution) — implicit lambda parameters do too, so exclude
  variables whose parent path is a `LambdaExpressionTree`; after `analyze()` the type tree is
  replaced (position -1), so store the `TreePath` during the pre-analysis scan. Literal constants
  come from `LiteralTree.getValue()`; local variables have no `VariableElement.getConstantValue()`
  (only compile-time constants like `static final`). A top-level method without a class is an
  unnamed class (preview in JDK 21), so samples must wrap markers in a class. `package` must be
  absent because the injected static import must precede type declarations.
- **Evidence:** `/tmp/opencode/java-exp/probe`; `java/javalab/TypeProbe.java`; `tests/labs.test.js` "types:" tests.
- **Reuse:** Java/javac-specific (the pattern "use the compiler's own attribution" transfers to
  Go `go/types`, Rust rustc diagnostics, Python `ast`).
- **Follow-up:** lambdas as marker arguments fail with generic `<T>` marker (no target type);
  document or add overloads if needed.

## 2026-12-28 — javap output, release switching, and a dead end (`-XD-printflat`)

- **Area:** jdk-toolchain
- **Observation:** `javap -p -c -classpath <classes> <Class>` gives clean bytecode incl.
  `Compiled from "..."` and synthetic methods (`lambda$task$0`); `javap -v` adds `major version`
  (52 = Java 8, 65 = Java 21; Java release = major − 44 for current versions) and classfile temp
  paths that must be scrubbed. `javac -proc:none -encoding UTF-8 -nowarn -d classes --release 8|11|17|21 file.java`
  compiles the Bytecode sample under all four releases; `--release 8` rejects records (avoid
  records in the default Bytecode sample). Java 21 `greet()` → `invokedynamic #.. makeConcatWithConstants`;
  Java 8 → `new StringBuilder` + `append`/`toString`; enhanced-for over `List<Integer>` →
  `Iterator` + `checkcast Integer` + `Integer.intValue`; lambda → `invokedynamic ... run` + synthetic method.
  Dead end: `javac -XD-printflat Demo.java` printed nothing on JDK 21 → not usable as a desugar view;
  bytecode via javap is the reliable "insights" surface.
- **Evidence:** `/tmp/opencode/java-exp` (`Demo.java`, `BytecodeSample.java`); `tests/labs.test.js` "bytecode:" tests.
- **Reuse:** Java-specific tools; the "compare `--release` 8 vs current" idea is language-agnostic.
- **Follow-up:** consider `javap -v` constant-pool/bootstrap summary as a separate view later.

## 2026-12-28 — Helpful NPE messages need `-g`; stack trace shapes for the parser

- **Area:** jvm-internals
- **Observation:** Compile runtime snippets with `javac -g` (in addition to `-nowarn`); without debug
  info the helpful NPE says `because "<local1>[1]" is null`, with `-g` it says
  `because "users[1]" is null`. Example: `Exception in thread "main" java.lang.NullPointerException:
  Cannot invoke "ExceptionsSample$User.name()" because "users[1]" is null` then `at ExceptionsSample.main(ExceptionsSample.java:8)`.
  `Caused by:` prints at column 0; `Suppressed:` is prefixed by one tab per nesting level; a
  suppressed exception's own cause prints at the same indentation as its `Suppressed:` header;
  trial output order is root frames → root suppressed → Caused by chain → that node's suppressed.
  Frames may look like `at java.base/java.lang.Thread.run(...)` or `at app//Foo.bar(...)`.
  Package-private class `class ExceptionsSample` compiled from a fallback `Main.java` reports
  `Main.java` in frames, so name the source file after the first top-level type when there is no
  public type. `java Foo.java` single-file source mode does accept a public class whose name differs
  from the file name (tested on JDK 21), but we use javac so diagnostics and jar classpaths work.
- **Evidence:** `/tmp/opencode/java-exp` Twr/Twr2/Twr3/ExceptionsSample runs; `parseStackTrace` in
  `src/runtime.js`; `tests/stacktrace.test.js`; `tests/labs.test.js` "exceptions:"/"resources:" tests.
- **Reuse:** Java-only parser; generic lesson: capture real output fixtures before writing parsers.
- **Follow-up:** multi-line exception messages are not reconstructed; rare in teaching snippets.

## 2026-12-28 — JMH works in the sandbox, with caveats for pure-function benchmarks

- **Area:** benchmark
- **Observation:** JMH 1.37 needs a named package (default-package benchmark class is rejected).
  Compile with `javac -proc:full -cp <jmh-core,jmh-generator-annprocess,jopt-simple,commons-math3>
  -processorpath <same> -d classes -s gen Bench.java`; run with `java -cp
  classes:jmh-core:jopt-simple:commons-math3 org.openjdk.jmh.Main javalab.bench.Bench -f 1 -wi 1
  -i 3 -w 200ms -r 200ms -bm avgt -tu ns`. Total ~2.6 s including compile in this environment
  (temp dirs not reused). Jars: jmh-core 553 KB, annprocess 31 KB, jopt-simple 78 KB, commons-math3
  2.2 MB (2.9 MB total; ZIP limits are fine). Pure `return a(x)` with a fixed `@State` field reported
  ~0.3 ns/op (JIT hoisted/folded); `x = a(x)` for `x*5` overflows to 0 after ~27 calls and collapses
  to ~0.43 ns/op; `x = a(x) | 1L` keeps a loop-carried dependency at ~0.67 ns/op. Harness uses the
  `| 1L` chain. Output formats to parse: `Iteration   1: 0.675 ns/op`,
  `Result "javalab.bench.Bench.benchA":\n  0.670 ±(99.9%) 0.347 ns/op [Average]`, and summary table
  `Bench.benchA  avgt    3  0.670 ± 0.347  ns/op`. JVM flags `-XX:-UsePerfData` and
  `-XX:+DisableAttachMechanism` avoid extra writes/attach paths in the sandbox.
- **Evidence:** `/tmp/opencode/java-exp/jmh`; `benchSource`/`parseJmhOutput` in `src/runtime.js`;
  `tests/stacktrace.test.js` (JMH parser) and `tests/labs.test.js` "benchmark:" test.
- **Reuse:** pattern (JMH-style harness + loop-carried input + per-iteration output) transfers;
  the jars/flags are Java-specific.
- **Follow-up:** benchmark noise on this machine is large for sub-ns differences; the UI says to
  treat small differences cautiously. Consider longer iterations only if learners need finer data.

## 2026-12-28 — Bubblewrap recipe for the JVM, verified on Linux

- **Area:** sandbox
- **Observation:** Working sandbox invocation (bwrap at `/usr/bin/bwrap`, user namespaces allowed):
  `--die-with-parent --unshare-all --new-session --cap-drop ALL --proc /proc --dev /dev --tmpfs /tmp
  --chdir /tmp --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --ro-bind /etc/ld.so.cache
  /etc/ld.so.cache --ro-bind <jdk.home> <jdk.home> --ro-bind <classes> <classes> --ro-bind <jars…> <same path>
  --bind <jtmp> <jtmp> --setenv HOME /tmp --setenv TMPDIR <jtmp> … <jdk.java> -Djava.io.tmpdir=<jtmp>
  -XX:-UsePerfData -XX:+DisableAttachMechanism …`. Host temp dirs under `/tmp` remain reachable
  when ro-bound after `--tmpfs /tmp`. `java -version` under bwrap took ~60 ms; `java Hello.java`
  (single-file source launch) worked. JMH's forked JVM works inside the same sandbox (reads
  ro-bound JDK/classes/jars, writes only jtmp). A direct sandbox test (`tests/labs.test.js`) proves
  reading `/etc/hostname` fails (`NoSuchFileException`/`AccessDeniedException`) and opening a
  localhost socket fails. macOS `sandbox-exec` profile is written but **UNVERIFIED**.
- **Evidence:** `/tmp/opencode/java-exp` bwrap runs; `src/sandbox.js`; "sandbox:" test in `tests/labs.test.js`.
- **Reuse:** language-agnostic recipe (bind runtime + classes/libs read-only, one writable scratch
  dir, `--unshare-all`, `--tmpfs /tmp`); runtime-specific flags/paths change per language.
- **Follow-up:** test the macOS profile on Apple Silicon; consider `--setenv` for Go caches etc. later.

## 2026-12-28 — Input-policy and source-heuristic gotchas found by tests

- **Area:** lab-design
- **Observation:** Import/blocked-token checks must run on code with comments and string literals
  blanked; otherwise `// import org.example.Thing;` triggers false rejections. Anchored line
  regexes miss a second import sharing a line (`import java.util.List; import java.io.File;`),
  so scan all `import ...;` statements in stripped code. `sourceFileName` must ignore nested
  `public static class Inner` — a token-depth scanner that skips comments, strings, text blocks,
  chars and `Foo.class` class literals finds top-level types correctly. `sourceFileName` prefers
  the public top-level type, else the first top-level type (nicer stack traces), else a fallback.
  `Simulation` engine state must stay immutable (`stepThread` copies arrays/maps) so Undo is just
  restoring a saved state. Cache test expectation: with sets=4, ways=1, sample
  `0 64 256 0 64 256 0` → 1 hit / 6 misses; ways=2 → 4 hits / 3 misses.
- **Evidence:** `tests/policy.test.js`, `tests/models.test.js`, `src/javasource.js`, `src/policy.js`.
- **Reuse:** language-agnostic (stripping literals/comments before policy checks, immutable state
  for undo); Java specifics for file naming.
- **Follow-up:** fuzz-ish malformed snippet cases could be added as the policy grows.

## 2026-12-28 — Plugin packaging/build facts

- **Area:** jdk-toolchain
- **Observation:** `npm install` (npm 12) reported blocked esbuild postinstall scripts, but
  `npm run build` still succeeded (esbuild binary resolved fine). Build compiles the Java helpers
  with `javac --release 21` and `jar --create` from `JAVA_HOME/bin` or PATH, writes
  `dist/assets/java/javalab.jar` plus the five vendored jars; `dist/` total is ~3.1 MB / 11 files,
  far below the 16 MiB compressed / 48 MiB expanded / 768-entry plugin ZIP limits. `javalab.jar` holds
  default-package-free helper classes in package `javalab`; the classpath is passed explicitly to
  `TypeProbe` and `JolProbe`.
- **Evidence:** build output "Built dist/ with 11 files, 3144 KiB."; `scripts/build.mjs`.
- **Reuse:** LearnHarness-plugin-only (build layout, limits); jar helper pattern is general.
- **Follow-up:** confirm macOS JDK discovery and native sandbox in a later session.

## 2026-12-28 — Frontend smoke tests with jsdom; fixtures; install and package verification

- **Area:** frontend
- **Observation:** The frontend module is testable headlessly: install `jsdom` as a dev
  dependency, set `globalThis.window/document/Node/Option/HTMLElement` from a `JSDOM`
  instance, `await import("../src/frontend.js")`, call `activate(fakeCtx)` and invoke the
  captured `registerView(...).mount(container, signal)`. `element.click()` runs the async
  handlers; poll with a `waitFor` helper. A fake `ctx.ui.openDialog` that appends its
  content to `document.body` lets tests drive the review dialog ("Run once"/"Cancel") and
  the `review`/`review-ended` notification flow. lucide icons render fine in jsdom.
  Fixtures generated from real `analyze()` outputs (`tests/fixtures/<tool>.json`, `.raw`
  clipped) keep renderer tests independent of the JDK/sandbox; simulation fixtures can
  also be re-run live in tests. Test totals after adding frontend tests: 44 pass, 0 fail
  across policy, models, stack-trace/JMH parsing, JDK labs, sandbox, bundled backend and
  jsdom frontend suites.
  Packaging: release zip is 2.62 MiB compressed / 3.07 MiB expanded, 11 files (well within
  16 MiB / 48 MiB / 768 entries). `install:local` wrote `dist/` into
  `~/.config/LearnHarness/data/plugins/learnharness-java-lab/` preserving siblings.
  The running LearnHarness server at `127.0.0.1:39675` answered a plain `curl /api/plugins`
  with `{"error":"Desktop API access requires the trusted LearnHarness window."}`. Do not
  try to bypass that check; verifying the sidebar needs the human to **Refresh plugins →
  enable Java Lab → restart** in the app (or a real host test harness).
- **Evidence:** `tests/frontend.test.js`; `npm run package` / `npm run install:local` output;
  `curl` response from the desktop server.
- **Reuse:** jsdom + fake-ctx + fixture pattern is language-agnostic for future plugin UIs;
  host API trust check is LearnHarness-specific.
- **Follow-up:** human verifies Java Lab in LearnHarness 0.9.3 (sidebar tabs, Analyze, Review
  dialog, inline tool rendering) and reports frontend errors; record the result here. UI is
  **UNVERIFIED** in the real host until then.

## 2026-12-28 — Real LearnHarness 0.9.3 sidebar verified; first UI review fixes

- **Area:** frontend
- **Observation:** Java Lab loaded and ran in the real host (author screenshots of the
  Exceptions tab): the sidebar view is centered, category groups render (COMPILE / RUNTIME /
  SIMULATE), the header status shows `javac 21.0.11`, the Review & run dialog approved the
  run, and the parsed result showed the helpful NPE message, top frame, program output and raw
  stderr. Host CSS variables and dark theme work with the `.jl-app` scope. UI review findings
  from the screenshots:
  1. `Raw stderr` used `white-space: pre`, so a long exception line produced a horizontal
     scrollbar inside the details box.
  2. The first stack frame was a full-width amber block with no explicit marker; it read as a
     large empty button.
  3. The caption under the exception card (`exit code 1 · first frame in bold · source
     compiled with javac -g`) duplicated information; the exit code belongs with the exception.
  Changes made: `pre.jl-wrap` (`white-space: pre-wrap; overflow-wrap: anywhere`) for stdout,
  raw stderr and raw JMH output; stack frames are numbered with a CSS counter and the top frame
  has an 8% accent tint, a 2px inset accent bar and a `top` tag; `exit N` moved into the
  exception header as a right-aligned tag (`.jl-push`); removed the caption line. Bytecode and
  raw JOL keep horizontal scrolling because column alignment matters there.
- **Evidence:** author screenshots (Exceptions tab, before/after review), `exceptionBlock` /
  `exceptionView` / `stdoutBlock` in `src/frontend.js`, `.jl-frame*` / `.jl-wrap` / `.jl-push`
  in `src/styles.css`; `npm test` still 44 pass, 0 fail.
- **Reuse:** language-agnostic UI lessons: wrap raw runtime logs instead of horizontal scroll,
  mark the top frame explicitly instead of a heavy fill, prefer header tags over caption lines,
  keep monospace pre scrolling only for aligned output (bytecode, layout tables).
- **Follow-up:** human refreshes the installed plugin and checks the remaining tabs (Bytecode,
  Object layout, Types, Resources, Benchmark, Threads, Cache) and the inline tutor cards;
  editor line numbers / syntax highlighting and mobile widths are not reviewed yet.

## 2026-12-28 — Header/tabs review: category rows, pill active state, status dot

- **Area:** frontend
- **Observation:** The author's crop of the header/tab area showed three problems:
  (1) flex wrapping put COMPILE and RUNTIME on row 1 and SIMULATE alone on row 2, and with no
  extra gap between groups, "Types RUNTIME Exceptions" read like one run of tabs; (2) the
  active-tab underline sat under row 1, far from the bottom hairline, so it looked detached;
  (3) the header row had no visual status cue next to `javac 21.0.11`.
  Changes: `.jl-tabs` is now a CSS grid with one row per category — a 72px label column plus a
  wrapping `.jl-tab-row` — so COMPILE / RUNTIME / SIMULATE each get their own aligned row
  (stacked label above tabs at container ≤ 460px). Active tabs are pills
  (`--jl-accent-soft` background, accent text, semibold) with 8px radius; hover uses
  `--jl-soft`; no underline. The header status is an inline-flex with a 7px dot:
  muted while checking, green (`--jl-ok`) when JDK + sandbox are ready, accent when the
  sandbox is missing, red (`--jl-bad`) when the JDK is unavailable. Checked with a headless
  Firefox render of `dist/styles.css` + the real header/tab markup (`/tmp/opencode/ui-preview.html`,
  `ui-preview.png`) and jsdom tests (44 pass). The preview also included the already-removed
  exit-code caption; that line is not in the plugin.
- **Evidence:** author crop; `mountLab` tab loop in `src/frontend.js`; `.jl-tabs`,
  `.jl-tab-group`, `.jl-tab-row`, `.jl-tab`, `.jl-status*` in `src/styles.css`;
  `tests/frontend.test.js` tab-order assertion still passes.
- **Reuse:** language-agnostic UI lessons: when 3+ semantic tab groups wrap, give each group
  its own labeled row instead of letting flex wrap decide; use pills rather than underlines
  when the tab bar spans multiple rows; a small status dot makes environment state scannable.
- **Follow-up:** human checks the redesigned tab area in LearnHarness after refresh/restart;
  verify the pill contrast in the light theme too.

## 2026-12-28 — LearnHarness practice-problem API and core coding-questions plugin

- **Area:** learnharness-api
- **Observation:** LearnHarness v0.9.3 already documents the plugin practice-problem
  contract (`docs/plugin-problem-contract.md`, linked from `docs/plugin-authoring.md` in the
  v0.9.3 tag) and ships a core plugin `coding-questions` (enabled by default in this
  profile). Core `coding-questions` provides teaching questions and coding practice with a
  syntax-colored editor, starter code, committed Markdown model solutions, and tests
  written by the agent that run on submission — but explicitly **unsandboxed** ("run with
  LearnHarness's user permissions and inherited environment") and generic across languages.
  Its agent tools are `coding_question` (teacher only) and `coding_problem` (practice
  agent). The native practice contract: backend `ctx.registerProblemType({ id, label,
  contractVersion, tool: { toolName, description }, problemSchema, submissionSchema,
  validateProblem?, validateSubmission?, processSubmission? })` where the host validates →
  awaits `processSubmission` (returns finite JSON **observations**, not a verdict) → saves →
  continues the practice agent; only the native `conclude` ends the problem and reveals
  `modelSolution`. Frontend `ctx.registerProblemRenderer({ id, supportedContractVersions:
  [1], mountSubmissionEditor(container, context), mountSubmitted(container, context),
  formatProcessingBadge? })`; the host owns the dock, Submit button, thinking field,
  draft retention, Ctrl/Cmd+Enter, and generation cleanup. Additive problems use the
  native `conclude`; selected problem/conclusion pairs are a separate `practiceLifecycle`
  mechanism. Schemas are TypeBox/JSON-schema-like; problem/submission validation is
  synchronous and side-effect-free (no running code at pose time).
- **Evidence:** `raw.githubusercontent.com/amosblomqvist/learnharness/v0.9.3/docs/plugin-problem-contract.md`,
  `v0.9.3/plugins/coding-questions/README.md` and `manifest.json`; `plugins-state.json`
  shows `coding-questions` enabled.
- **Reuse:** LearnHarness-plugin-only. Design implication for Java Lab: do not rebuild a
  generic code-question editor; differentiate with a curated Java-first bank, sandboxed
  verification (`Check` helper + existing sandbox), and evidence follow-ups (bytecode/JOL/
  benchmark). Integrate via `registerProblemType`/`registerProblemRenderer` later (E4) and
  use the sidebar Practice area (E2) for model-free local practice. Core coding questions
  can stay for generic questions.
- **Follow-up:** before E4, fetch the v0.9.3 SDK types for `registerProblemType` /
  `registerProblemRenderer` and test in a disposable practice session; confirm schema
  format accepted by the 0.9.3 host (TypeBox vs plain JSON schema).

## 2026-12-28 — Practice verifier (E1) and Practice area (E2) shipped in 0.2.0

- **Area:** lab-design
- **Observation:** E1/E2 added a sandboxed exercise runner and a sidebar **Exercises** tab
  (separate from the three lab categories). Files: `src/exercise-bank.js` (9 exercises,
  backend-only), `src/verify.js` (CHECK_SOURCE, `parseCheckOutput`, `verifyExercise`),
  `src/practice.js` (list/reveal/verify/progress), `src/progress.js` (versioned
  `practice-progress.json`), plus five backend handles (`practiceList`, `practiceReveal`,
  `practiceProgress`, `practiceMark`, `practiceVerify`).
  Verifier facts:
  - Test classes compile in the default package with the learner's code, bank helpers and
    `Check.java` (`javac -proc:none -g`). `Check.eq/call/ok/run/throwsType/close` print
    `jl-check {json}` lines; `Check.finish()` prints `jl-check END`. Missing END or non-zero
    exit is a stopped run (`runtime_error`); `Check.call` catches exceptions per case.
    Visible failures do not stop hidden checks from running (unless the suite errored).
  - Clicking **Run sample tests** / **Submit** is the approval for practice
    (`confirmed: true`); policy is the runtime import/token block plus `System.exit`, and
    runs use the same `runRestricted` sandbox (4 s, 64 KiB, 128 MiB).
    `practiceList` exposes only public metadata; solutions/explanations come from
    `practiceReveal`; hidden test code never leaves the backend.
  - `bytecode-not-contains` checks run `javap -p -c` only on user top-level classes (and
    nested `$` classes), never on `Check` or test classes. Verified: starter
    `Long total; total += value` emits `Long.valueOf` twice; primitive `long total` emits
    only `Integer.intValue` (no `valueOf`), so the no-boxing check passes.
  - Java gotchas found while writing tests: `String[].class.getName()` is
    `[Ljava.lang.String;` — use `getClass().getComponentType().getName()` when testing
    component type; an uncaught exception in a test main aborts the run (wrap expected
    throws in `Check.throwsType` or try/catch); on JDK 21.0.11 an access-order
    `LinkedHashMap` did refresh recency through `getOrDefault(1, -1)` (keys `[1, 3]` after
    inserting 1, 2, 3 — so do not claim `getOrDefault` skips access order on modern JDKs);
    the buggy `Counter` passes single-threaded visible tests and only hidden real-thread
    checks (6 threads × 20,000 × 3 rounds) reveal the race.
  - Progress: `practice-progress.json` stores per-exercise `{solved, attempts, hintsUsed,
    solutionViewed, lastStatus, lastAttemptAt}`; writes use temp file + rename; a file with
    a higher version is read-only (`writable: false`), corrupt/missing files start fresh.
  - Tests: 59 pass, 0 fail (added `tests/exercises.test.js` — 12 tests including
    solution-passes-all, starter-fails, hidden-only int-overflow failure, bytecode-check
    failure, policy/compile error — plus 2 jsdom Practice UI tests and 1 bundled-backend
    practice test). UI was previewed with jsdom → HTML → headless Firefox
    (`/tmp/opencode/practice-*.png`): 228px exercise list + detail column, 4 tab rows, pass/
    fail rows and solved styling look clean. Not yet verified inside the real LearnHarness
    window after refresh.
- **Evidence:** `src/verify.js`, `src/exercise-bank.js`, `src/practice.js`,
  `src/progress.js`, `tests/exercises.test.js`, `tests/frontend.test.js`,
  `tests/backend.test.js`; `/tmp/opencode/practice-fail.png`,
  `/tmp/opencode/practice-solved.png`.
- **Reuse:** language-agnostic patterns: plain-language-check helper protocol with an END
  marker; click-to-run as approval for practice with sandbox still enforced; bytecode-
  negative checks to verify performance claims deterministically; versioned progress file
  with read-only newer versions; bank tests that iterate every exercise (solution passes,
  starter fails). Language-specific parts: `Check` helper Java source, `javac` flags,
  `javap` checks, Java exercises.
- **Follow-up:** verify the Exercises tab in the real LearnHarness sidebar after refresh/
  restart; then E3 (lesson flow), E5 (evidence follow-ups, e.g. open current draft in a
  lab), E4 (native practice sessions via `registerProblemType`).

## 2026-12-28 — Lesson cards (E3): concept bullets beside predictions and idea→exercise links

- **Area:** lab-design
- **Observation:** E3 shipped in 0.3.0 as a new `lessons` export in `src/shared.js`:
  every lab (`Object.keys(lessons) == toolNames`) has 3–5 `explain` bullets, one `predict`
  prompt, and mapped exercise ids. The sidebar lab renders a collapsible
  `<details class="jl-lesson" open>` at the top: Concept summary → bullets → “Predict first”
  block with an optional free-text input (saved in `draft.prediction`, kept across tab
  switches, cleared by the reset button, never invalidates results) → pill-shaped
  “Now try: <title>” buttons. Benchmark has no matching exercise and shows “Browse practice
  exercises” instead. `ensurePractice()` runs at mount so exercise titles are available; a
  `refreshNowTry` callback updates the button labels in place when the list arrives, without
  re-rendering the editor. The existing challenge box stays after the run controls and still
  hides when the sample/options change.
- **Evidence:** `lessons` in `src/shared.js`; `lessonNode` / `nowTryButtons` in
  `src/frontend.js`; test “E3: lesson card shows concept, prediction input and working Now
  try links”; preview `/tmp/opencode/lesson-preview.png` (headless Firefox render of
  jsdom-serialized DOM + real dist CSS).
- **Reuse:** language-agnostic teaching pattern: a short concept card with one prediction
  prompt before the run, a free-text box kept per lab, and deeplinks into matching practice;
  collapse-by-default is available via `<details>` if the card feels tall. Link coverage is
  enforced by a test (`lessons[exercise.lab].exercises.includes(exercise.id)`).
- **Follow-up:** verify spacing in the real host (concept card + editor side by side), and
  consider C1's structured prediction comparison later (current input is reflective only).

## 2026-12-28 — Inspect-my-solution and JOL layout check (E5); 10th exercise

- **Area:** lab-design
- **Observation:** E5 shipped in 0.3.0:
  - `verify.js` static checks now support two kinds: `bytecode-not-contains` (javap only on
    learner top-level/nested classes) and `layout-max-size` (runs `javalab.JolProbe` under
    `runRestricted` with default compressed oops/class pointers, 8 s timeout, parses
    `Instance size: N bytes`). JOL assets come from `pluginAssets()`; a missing class or
    bad output becomes a failed check with a readable detail instead of throwing.
  - New 10th exercise `snapshot-layout` (“Fit the snapshot in 24 bytes”): starter has
    `long tag; long id; boolean active; int version` → 40 B; solution narrows to
    `byte tag; int id; boolean active; short version` with the same constructor/accessors →
    24 B (header 12 + 8 field bytes → rounded to 24 with 4 B padding). Visible tests pass
    with the starter; the JOL check is the failing piece, and the solution passes hidden
    boundary tests too (Check verifies `40 bytes` fail detail and `24 bytes` pass detail).
  - `listExercises()` exposes `inspectLabs`: `["java_bytecode","java_layout"]` for bank
    exercises without helpers, plus `"java_benchmark"` only when the solution matches
    `static long a/b(long …)`; helper-based exercises (`close-every-path`) get `[]`.
  - After solving, the practice detail shows “Inspect your solution” buttons that overwrite
    the target lab draft with the learner's current code (release 21, record = first
    top-level type via `topLevelTypes` imported into the frontend, output cleared) and
    switch tabs; the exercise header also has an “Open <Lab> lab” link that never prefills.
  - Tests: 62 pass, 0 fail (added lesson-coverage/layout-check/exercise details and frontend
    E3 + inspect flow assertions). `frontend.js` can import `javasource.js` because it is
    pure JS with no Node imports.
- **Evidence:** `src/verify.js` (`layoutSizeCheck`, `runStaticChecks`), `src/exercise-bank.js`
  (`snapshot-layout`), `src/practice.js` (`inspectLabsFor`), `tests/exercises.test.js` test
  “layout check measures HotSpot instance size with JOL”, `tests/frontend.test.js` E5
  inspect assertions; preview `/tmp/opencode/inspect-preview.png`.
- **Reuse:** language-agnostic: deterministic layout-budget and bytecode-shape checks catch
  “tests pass but the property is wrong” cases; inspect-by-prefill reuses lab analyzers
  instead of duplicating views; keep helpers out of inspectable labs. Java-specific: JOL
  output, HotSpot compressed-header math, `javap` patterns.
- **Follow-up:** real-host check after refresh/restart; E4 native practice sessions; E6
  progress/spaced review.

## 2026-12-29 — E4 pre-work: v0.9.3 problem type/renderer contract (source read)

- **Area:** plugin-api
- **Observation:** Verified against v0.9.3 source (`src/core/plugin-problems.ts`,
  `src/core/plugin-questions.ts`, `src/server/plugin-problems.ts`,
  `components/plugin-problem-dock.tsx`, `components/plugin-problem-submitted.tsx`):
  - Problem schemas are plain JSON Schema objects after all; TypeBox is only a type helper.
    Host runs `preparePluginQuestionSchema` (finite JSON clone, strips TypeBox branding,
    rejects `$id`/`$anchor`/dynamic refs/external refs, requires local JSON pointers, checks
    `type`/`format`/schema positions) then compiles with TypeBox `Compile`. Type id
    `^[A-Za-z0-9_-]{1,128}$`; tool name `^[A-Za-z_][A-Za-z0-9_-]{0,63}$`.
  - Registration: `ctx.registerProblemType({id,label,contractVersion:1,tool:{toolName,description},
    problemSchema,submissionSchema,validateProblem?,validateSubmission?,processSubmission?})`.
    Validation hooks are synchronous. `processSubmission` may be async, gets
    `{chatId,problemId,contractVersion,input,submission,thinking,images?,signal}`, and its
    return value must be finite JSON (`clonePluginQuestionJson`); a throw/rejection or
    non-finite result becomes saved `processing.error`, never a verdict. Host has no
    execution timeout; the plugin must bound work and honor `signal`.
  - Host dock owns statement, Submit, thinking, shortcuts, and continuation. Editor
    `mountSubmissionEditor` gets `submission` (empty/unready/ready), `active`, `onChange`,
    and must return `{update, focus, dispose, handleKeyDown?}`; publishing a ready value is
    mandatory before Submit enables. `mountSubmitted` receives the accepted submission and
    frozen saved `processing`; `formatProcessingBadge` returns `{text,color?}` from saved
    observations only. Missing/failed renderers fall back to raw JSON.
  - `activate` cleanup should return an unregister function that removes problem type and
    renderer (and any new instructions) when the plugin disables/reloads.
- **Evidence:** cached v0.9.3 sources under `/tmp/opencode/lh/`; docs/plugin-problem-contract.md;
  core `plugins/coding-questions` contract/main.
- **Reuse:** Java Lab can register `java_coding` with plain JSON schema, reuse E1
  `verifyExercise` behind an adapter for `processSubmission`, and reuse the textarea editor
  pattern for `mountSubmissionEditor`; no TypeBox/SDK dependency needed at runtime.
- **Follow-up:** implement E4 (adapter, schemas, renderer, tests), then verify in a real
  v0.9.3 practice session: schemas accepted, Submit gated on ready, and observations arrive
  at the model without auto-conclude.

## 2026-12-29 — E4 native practice sessions implemented (`java_coding`)

- **Area:** practice / plugin-api
- **Observation:** Implemented `java_coding` problem type and renderer without weakening the
  sidebar verifier:
  - `src/java-coding-contract.js`: plain JSON schemas, name/id constants, practice-agent
    instructions, and synchronous `validateJavaCodingProblem` (bounds statement 6k,
    code/test/helper sources 12k, hints 6×400, constraints 10×300, helpers 4, checks 6,
    ≤80 `Check.*` call sites per test class; requires matching default-package test class
    names, `Check.finish();`, an assertion, distinct visible/hidden names, no reserved
    `Solution`/`Check`, and valid structural-check shapes).
  - `src/java-coding.js`: `processJavaSubmission` pre-validates learner policy (returns
    `policy_error` observation instead of throwing), calls `verifyExercise` with
    `approve:()=>true` and the same sandbox/signal, and returns finite observation JSON
    (`kind:"java_coding_observation", version:1`). Visible suite rows keep expected/actual
    (capped at 40 rows, strings clipped); hidden suite exposes only `present/ran`,
    counts, error, and `firstFailure`; compile/policy errors include message and
    `hidden:{present:true,ran:false}` when hidden tests exist. Throws infra errors and
    aborts so the host records `processing.error`/cancels.
  - `src/java-coding-view.js`: editor uses `.jl-app`-scoped classes, starter/current draft,
    publishes untrimmed `{status:ready|unready,value}` only while active, handles
    Enter/Shift+Enter insertion itself and passes Tab/Escape, ignores empty `update`
    (preserves draft), toggles readOnly on inactive, focus/dispose/abort cleanup.
    `mountSubmitted` renders saved code + observation sections (no recompute), handles
    missing/error/malformed processing defensively; `formatProcessingBadge` maps
    passed/failed/compile_error/policy_error/runtime_error/error to host badge colors.
  - Wiring: `backend.js` registers the problem type + practice instructions and returns a
    cleanup calling unregisters (existing register calls also cleaned up when they return
    functions); `frontend.js` registers the renderer and returns its unregister. Styles
    added under `.jl-app` for dock/submitted layouts.
  - Tests: 71 pass, 0 fail (`npm test`), including new `tests/java-coding.test.js` with real
    JDK/sandbox runs, backend registration/cleanup, and jsdom editor/submitted/badge tests.
    `npm run check` passes after Prettier. `npm ci` was needed because `node_modules/` was
    absent.
  - Approved decision 1 implemented: visible tests show full expected/actual rows; hidden
    tests show only pass/fail counts and the first mismatch in both observations and UI, so
    the host raw fallback cannot reveal hidden test rows/source/modelSolution.
- **Evidence:** `src/java-coding-contract.js`, `src/java-coding.js`,
  `src/java-coding-view.js`, `src/backend.js`, `src/frontend.js`, `src/styles.css`,
  `tests/java-coding.test.js`, `tests/backend.test.js`, `tests/frontend.test.js`.
- **Reuse:** language-neutral pattern: a plugin can add a native practice type entirely in
  plain JS with JSON Schema + synchronous problem validation, reuse its existing sandbox
  verifier behind an observation adapter, and share a bounded observation renderer with the
  host fallback in mind. Keep observation payloads finite and redact hidden detail at the
  source rather than relying on UI hiding.
- **Follow-up:** real LearnHarness v0.9.3 practice-session verification remains UNVERIFIED:
  confirm schema admission, editor ready gating, host Submit/Enter/focus behavior, raw
  fallback, and that observations reach the practice agent without auto-concluding.

## 2026-12-29 — E4 real v0.9.3 practice session (transcript evidence)

- **Area:** practice / verification
- **Observation:** A real LearnHarness v0.9.3 practice-session transcript
  (`mds/use-the-java-coding-tool-from-java-lab-not-coding-problem-to.md`, 2026-12-29)
  shows the E4 protocol/data flow working end to end:
  - `java_coding` posed an "Array sum" problem and waited for submission.
  - First submission returned `status:"failed"` with `javac 21.0.13.1`: visible rows
    1/4 pass with expected/actual on three failures; hidden `3/7` plus only
    `firstFailure:{label:"single negative", expected:"-7", actual:"0"}` (no hidden rows,
    source, or second mismatch); `checks:[]`. The agent responded with a hint, not a grade.
  - Invalid enhanced-for syntax returned `compile_error` with a scrubbed `<temp>` path,
    `visible:null`, `hidden:{present:true,ran:false}`.
  - Corrected code returned `passed` with visible 4/4 and hidden 7/7, `firstFailure:null`.
  - `conclude` then produced "Solved with hints" and revealed the model solution.
  - Accepted submissions cleared the thinking draft (`""` after the first submit).
- **Evidence:** transcript timestamps 02:30:18–02:34:43 on 2026-12-29; observation JSON in
  the learner messages and final `Concluded` block.
- **Reuse:** hidden-detail redaction works as designed at the host boundary, not just in
  unit tests: counts + first mismatch are enough for the practice agent to coach while the
  full hidden suite stays out of observations.
- **Follow-up:** the Markdown transcript serializes the submission envelope as JSON and
  cannot prove the dock renderer visually mounted. Still verify in the UI: starter
  prefill, Submit gating on empty/whitespace, Enter/Shift+Enter newline handling, hints and
  constraints display, badge text/colors, draft survival, and raw fallback. If the app UI
  literally shows that JSON block instead of the editor/results card, diagnose renderer
  registration/mounting.

## 2026-12-29 — E4 verified in real LearnHarness practice UI (screenshots)

- **Area:** practice / verification
- **Observation:** Real v0.9.3 UI screenshots confirm the E4 dock renderer mounts and works:
  - Submitted cards show `JAVA CODING PROBLEM` + payload title + orange `SOME CHECKS FAILED`,
    submitted code, `Verified with javac ...`, sample rows with PASS/FAIL and expected/actual,
    hidden counts + first mismatch + "counted but not shown" caption, and `YOUR THINKING`.
  - Compile failure card shows red `COMPILATION FAILED`, message, and `Tests were not run.`
  - Passing submission shows green `ALL CHECKS PASSED`, 4/4 sample rows, hidden 7/7
    "All hidden checks passed.", followed by the `CONCLUDED / SOLVED WITH HINTS` model
    solution.
  - Next problem dock shows starter code, constraints, collapsed Hints, source header
    `Solution.java`, sandbox caption, textarea and host Submit/thinking box.
  - Three small UI polish fixes applied after reviewing the screenshots: removed the
    duplicated payload title in the editor (host statement already shows it), deduplicated
    `Verified with javac X · X`, and changed hidden mismatch caption to proper
    singular/plural wording. Tests updated (71 pass) and Prettier passes.
- **Evidence:** user screenshots 1–5 (2026-12-29); `src/java-coding-view.js`,
  `tests/frontend.test.js`; `npm test`, `npm run check`.
- **Reuse:** verify rendered UI in the real host before marking a renderer done; exports and
  data-flow logs can hide visual duplication such as repeating statement headings/metadata.
- **Follow-up:** reinstall/reload the plugin to pick up the polish build, then run one quick
  visual recheck of the next-problem dock; E6 (progress/spaced review) remains.
