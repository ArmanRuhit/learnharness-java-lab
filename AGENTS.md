# AGENTS.md — Java Lab (LearnHarness plugin)

This repository is **Java Lab**, a personal LearnHarness plugin for mastering Java with a
local JDK. It is the first language plugin in a planned family (later: Go, Rust, Python as
separate plugins). C++ Lab is deliberately not part of this repository.

## Read first

1. This file.
2. `docs/curriculum.md` — the labs, their mastery goals and status.
3. `docs/learnings/LOG.md` — dated, evidence-backed facts from earlier sessions.
4. `docs/roadmap.md` — the feature plan: candidate labs, extensions, UX work and shipping
   tasks with IDs, effort and status.
5. `docs/portability.md` — which pieces are language-neutral and how learnings transfer to
   future Go, Rust and Python plugins.

## Store learnings (required)

Every session that runs experiments, reads host/plugin code, verifies toolchain behavior or
makes a design decision **must append to `docs/learnings/LOG.md` before finishing**. The log
is the product of this experiment: future language plugins should start from it.

Append entries in this shape:

```md
## YYYY-MM-DD — <short title>

- **Area:** learnharness-api | jdk-toolchain | java-lang | jvm-internals | sandbox | benchmark | lab-design | frontend
- **Observation:** what is true, including versions/OS when it may matter.
- **Evidence:** command + key output, test name, or file:line.
- **Reuse:** language-agnostic (Go/Rust/Python) | Java-only | LearnHarness-plugin-only.
- **Follow-up:** optional open question.
```

Rules for learnings:

- Log facts, not guesses. Mark unverified claims as `UNVERIFIED`.
- Record tool versions and OS for version-sensitive behavior (`javac 21.0.11`, Linux, etc.).
- Record dead ends too (a command that printed nothing saves a future session).
- When a learning changes a lab contract or architecture, update the code and docs and link
  the log entry.
- Anything reusable across languages (sandbox recipe, approval flow, tool schema, frontend
  stepper pattern, parser strategy) also gets a line in `docs/portability.md`.
- Never write secrets, tokens, learner data or unrelated personal paths into the log.

## Product rules

- **Audience:** the author, for mastering Java. Optimize for learning value and honest
  explanations over feature count. Prefer small, focused labs.
- **Three lab categories only:**
  - `compile` — compile-time introspection with javac/javap/JOL/javac API. Never execute
    user code. Annotation processing stays disabled (`-proc:none`). JOL must load classes
    without initialization.
  - `runtime` — approved local execution. Must go through the review flow, then the OS
    sandbox, timeout and output caps. Imports are restricted to allowed `java.*` packages.
  - `simulation` — deterministic JavaScript models. No toolchain. Shared by backend and
    frontend via `src/models.js`.
- **Practice area (E1/E2, not a fourth lab category):** exercises live backend-only in
  `src/exercise-bank.js` (statements, starter, visible/hidden test classes using the
  injected `Check` helper, hints, solution, explanation, optional helpers and bytecode
  checks). `practiceList` never sends tests, solution or explanation to the frontend;
  `practiceReveal` returns the solution only when the learner asks. The explicit
  **Run sample tests** / **Submit** click is the approval for practice verification
  (`confirmed: true`); verification still compiles with `-proc:none`, applies the runtime
  import policy plus a `System.exit` ban, and runs tests in the same OS sandbox
  (4 s, 64 KiB, 128 MiB). Every test program ends with `Check.finish()`; a missing END
  marker or non-zero exit is reported as a stopped run. Progress is stored versioned in
  `<ctx.dataDirectory>/practice-progress.json`; a newer format is treated as read-only.
  Static checks after compilation are `bytecode-not-contains` (javap on learner classes
  only) and `layout-max-size` (JOL in the sandbox, default compressed flags). Public
  `inspectLabs` (Bytecode / Object layout, plus Benchmark when the solution has the `a`/`b`
  shape) lets a solved exercise prefill a lab with the learner's current code; exercises
  with bank helpers are excluded. Each lab has a `lessons[lab]` entry in `src/shared.js`:
  3–5 concept bullets, one prediction prompt (plus optional free-text input kept in the
  lab draft) and exercise ids for the “Now try” buttons.
- **No network requests from the plugin.** No model calls, no telemetry, no downloads at
  runtime. Third-party jars are vendored.
- **No C++ Lab code or labs.** Ideas may inspire, but code here is written for this plugin.
- **Do not copy Java code from the internet into the plugin.** Samples are small and
  original; vendored jars stay unmodified with licenses in `vendor/licenses/`.
- **Truthful teaching:** distinguish bytecode from CPU instructions, JOL layouts from
  measurements, simulations from real threads/hardware, and never claim a benchmark is
  definitive.

## Security and trust rules

- Compilation itself is not sandboxed (same model as C++ Lab). Keep javac invocations free
  of user-controlled flags, classpaths, source paths or annotation processors.
- Runtime labs execute learner-approved code only. `execute` (agent tools) uses the
  `review`/`decision` event flow; the sidebar uses an explicit dialog and the `run` handle
  with `confirmed: true`. Never add a runtime lab path that skips both.
- The OS sandbox (`src/sandbox.js`) is the boundary; `src/policy.js` is only a filter with
  friendly errors. Do not weaken sandbox flags (no network, no writable host paths, only
  declared read-only binds) to make a lab pass. Fix the lab instead.
- Input policy: self-contained snippets only, max `maxCode` (12,000) characters, default
  package, enumerated options only, no compiler arguments from callers.
- Runtime program limits: 4 seconds, 64 KiB output, 128 MB heap; benchmark 45 seconds.
  Keep them unless a documented learning justifies a change.
- Paths in diagnostics/output are scrubbed (`<temp>`, `<jdk>`, `<home>`).
- Do not edit LearnHarness profile state (`plugins-state.json`, settings, chats). Installing
  copies only this plugin's `dist/`; enabling is done by the human in the app.

## Architecture map

| File | Role |
| --- | --- |
| `src/shared.js` | Lab catalog (id, category, hint, sample, challenge, agent description) + `lessons` (concept bullets, prediction prompt, exercise ids) + constants. No Node imports. |
| `src/models.js` | Pure simulation engines + `cacheOptions`: threads counter/locks, LRU cache. Shared frontend/backend. |
| `src/policy.js` | `validate()` input policy: code shape, imports, per-lab rules. |
| `src/javasource.js` | Heuristics on Java source: top-level types, file naming, comment/literal stripping. |
| `src/jdk.js` | JDK discovery (`detectJdk`), process runner (`exec`), sanitizing (`scrub`), temp-dir guard (`withJdk`), compile helpers. |
| `src/sandbox.js` | `runRestricted()`: Bubblewrap on Linux, sandbox-exec on macOS. |
| `src/assets.js` | Resolves vendored jars under `<pluginDir>/assets/java`. Backend sets it from `ctx.directory`. |
| `src/compile.js` | Bytecode, object layout (JOL), types (javac API helper). |
| `src/runtime.js` | Exceptions, resources (`Trace` helper), JMH benchmark; stack-trace and JMH parsers. |
| `src/exercise-bank.js` | Backend-only curated Practice exercises: statements, examples, starter, visible/hidden test suites, `Check`-helper assertions, hints, solutions, explanations, helpers, bytecode checks. |
| `src/verify.js` | `Check` helper source, `parseCheckOutput`, `verifyExercise`: compile solution + helper + tests, run suites in the sandbox, run static checks (`bytecode-not-contains` via `javap`, `layout-max-size` via JOL in the sandbox), structured result. |
| `src/practice.js` | Practice backend API: `listExercises` (public fields only), `revealExercise`, `verifyPractice` (requires `confirmed: true`), progress helpers. |
| `src/progress.js` | Versioned `practice-progress.json` load/save (atomic temp+rename) and `applyMark`; newer versions stay read-only. |
| `src/analyze.js` | Validation + dispatch + result envelope. `approve` gates runtime labs. |
| `src/backend.js` | LearnHarness API: handles (`analyze`, `run`, `decision`, `info`, `practiceList`, `practiceReveal`, `practiceProgress`, `practiceMark`, `practiceVerify`), approval queue, tools, instructions. |
| `src/frontend.js` | Sidebar view (lab tabs + **Exercises** tab), lesson cards (concept, prediction input, Now try), editors/options, result renderers, Practice view (exercise list, statement, hints, results, solution, related-lab link, Inspect-your-solution buttons), review dialog, inline tool renderers, settings. |
| `src/styles.css` | All styles scoped under `.jl-app`; host theme variables (`--background`, `--border`, …). |
| `java/javalab/*.java` | `Markers` + `TypeProbe` (javac public API), `JolProbe` (JOL). Built into `dist/assets/java/javalab.jar`. |
| `vendor/` | Pinned third-party jars + licenses (JOL 0.17, JMH 1.37, jopt-simple 5.0.4, commons-math3 3.6.1). |
| `scripts/` | `build.mjs` (esbuild + javac helper jar + assets), `install-local.mjs`, `package.mjs`. |
| `tests/` | `node:test` suites: policy, models, stack traces/JMH parsing, JDK labs, sandbox, bundled backend, jsdom frontend, practice bank/verifier/progress (`exercises.test.js` iterates every bank entry: solution must pass visible+hidden+bytecode checks; starter must fail). `tests/fixtures/*.json` are real analyzer outputs used by renderer tests. |

### Lab IDs and categories

| Lab | Tool id | Category |
| --- | --- | --- |
| Bytecode | `java_bytecode` | compile |
| Object layout | `java_layout` | compile |
| Types | `java_types` | compile |
| Exceptions | `java_exceptions` | runtime |
| Resources | `java_resources` | runtime |
| Benchmark | `java_benchmark` | runtime |
| Threads | `java_threads` | simulation |
| Cache | `java_cache` | simulation |

## Environment

- Node.js 22+, npm; JDK 21+ (`java`, `javac`, `javap`, `jar`) discoverable via `JAVA_HOME` or
  `PATH`. Developed against JDK 21.0.11 (Corretto).
- Runtime labs need `/usr/bin/bwrap` on Linux (verified) or `/usr/bin/sandbox-exec` on macOS
  (profile written, not yet verified on a Mac).
- Personal LearnHarness data directory (plugins live in `plugins/`):
  `~/.config/LearnHarness/data/plugins`. The app is LearnHarness 0.9.3.
- Scratch experiments belong in `/tmp/opencode/...`; do not leave them in the repo.

## Commands

```sh
npm install
npm run build            # esbuild bundles + javac helper jar + assets -> dist/
npm test                 # build + node --test tests/*.test.js (needs JDK; runtime tests need bwrap)
npm run install:local -- "$HOME/.config/LearnHarness/data/plugins"   # copy dist/ into the app
npm run package          # release/learnharness-java-lab-<version>.zip
npm run check            # prettier check (run npm run format to fix)
```

After installing or changing built code: LearnHarness → Settings → Community plugins →
**Refresh plugins**, enable **Java Lab** if needed, and **restart LearnHarness** (already
loaded code is not hot-reloaded). Compiling inside the plugin folder is not needed if you
build here and use `install:local`.

## Definition of done for a lab change

1. Backend analyzer returns structured, bounded data; validation gives friendly errors.
2. Agent tool description + schema in `src/backend.js`; label and hint in `src/shared.js`;
   a `lessons[name]` entry (3–5 concept bullets, prediction prompt, mapped exercise ids) for
   the lab's lesson card.
3. Sidebar tab with editor, options, sample, challenge and result renderer; inline tool
   renderer works through the same `renderResult`.
4. Tests cover the happy path and at least one malformed/edge case. Runtime labs test the
   approval gate; sandbox boundary tests stay green.
5. `npm test` and `npm run check` pass; `npm run build` produces a clean `dist/`.
6. `docs/curriculum.md` status updated; learnings appended to `docs/learnings/LOG.md`;
   cross-language lessons reflected in `docs/portability.md`.
7. Install into LearnHarness and exercise the lab in the real sidebar before claiming it
   works there (record the result in the log; if not yet verified, say so).

For a new practice exercise: add one entry to `src/exercise-bank.js` (visible + hidden test
classes ending with `Check.finish()`, hints, solution, explanation, optional helpers or
`bytecode-not-contains` checks). `tests/exercises.test.js` automatically checks that the
solution passes everything and the starter does not pass. Update `docs/curriculum.md` and
`docs/roadmap.md` status if relevant.

## Adding another language later

Do not restructure this repo for other languages. When the time comes, copy the patterns,
not the code: read `docs/portability.md`, create a sibling repository
(`learnharness-go-lab`, …) with its own manifest id, and port the shared layer first
(runner, approval queue, sandbox launcher, frontend shell, models) before adding language
adapters. Add a new dated section to the log whenever a Java-only assumption turns out to be
general.
