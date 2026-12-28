# Portability: what transfers to Go, Rust and Python

Java Lab is the experiment. The goal is to reuse its **architecture** for separate
per-language LearnHarness plugins later. This file separates what is language-neutral from
what is Java-specific so a future plugin starts from the lessons instead of the code.

## Layers

### 1. Language-neutral (copy the pattern; rewrite in the new plugin)

- **LearnHarness plugin skeleton**: `manifest.json` (id, version, minAppVersion ≥ 0.9.3,
  `main`, `backend`, `styles`, Lucide icon), esbuild bundling to `main.js` + `backend.cjs`,
  `scripts/build.mjs`, `scripts/install-local.mjs` (staged dist swap, preserves data/),
  `scripts/package.mjs` (fflate ZIP, manifest at ZIP root).
- **Backend surface** (`src/backend.js`): tool registration from a catalog object,
  `ctx.handle` for sidebar calls (`analyze`, `run`, `decision`, `info`), the
  `review`/`review-ended` event + 90-second approval queue, agent instructions, summary
  stripping before returning tool text, plugin directory via `ctx.directory`.
- **Sidebar shell** (`src/frontend.js`): tabs grouped by category, textarea editor with
  reset + sample, per-tool option selects, draft state per tab, generation counter against
  stale responses, results area, inline tool renderers reusing the same render function,
  settings view, `ctx.call("info")` status line.
- **Native practice-problem adapter** (`src/java-coding-contract.js`,
  `src/java-coding.js`, `src/java-coding-view.js`): register a `practice`-only posing tool
  with plain JSON Schema + synchronous `validateProblem`, keep `processSubmission` to
  returning finite factual observations (never a grade; the native `conclude` grades), and
  register the dock editor/submitted renderer separately. Publish a ready draft from the
  editor, preserve drafts across `update`, use saved `processing` observations in
  `mountSubmitted`/`formatProcessingBadge`, and return unregister cleanups from both
  backend and frontend `activate`. Hidden-check detail should stay bounded (counts +
  first mismatch) because the host's raw fallback can display saved observations.
- **Approval dialog** (`askToRun` + `listenForReviews`): shows exact source, tool-specific
  limits, Cancel / Run once; sidebar runtime labs use the `run` handle with
  `confirmed: true`, agent tools go through the review event flow.
- **Process runner** (`src/jdk.js` `exec`): spawn without a shell, stdin, timeout, output
  cap, AbortSignal kill, spawn-error messages, clean env; sanitize temp/home/jdk paths in
  all displayed output.
- **Temp-dir guard** (`withJdk`): concurrency limit (3), fresh temp dir per analysis,
  cleanup in `finally`, cached toolchain detection with friendly failure message.
- **Sandbox launcher** (`src/sandbox.js`): Linux Bubblewrap recipe (below) and macOS
  `sandbox-exec` profile shape; per-run scratch dir for `java.io.tmpdir`; `-XX:-UsePerfData`
  style flags are per runtime (see Go/Rust/Python notes).
- **Simulation engine pattern** (`src/models.js`): pure functions shared by frontend and
  backend; immutable states so Undo is trivial; `simulateSchedule` + manual `stepThread`;
  stepper UI for cache/trace/time-indexed data.
- **Tests**: unit tests for parsers/policy/models without toolchain; integration tests that
  skip cleanly when the toolchain or sandbox is missing; a test of the **bundled**
  `dist/backend.cjs` with a fake `ctx` (handles, tools, review event flow).
- **Docs/workflow**: `AGENTS.md`, `docs/curriculum.md`, `docs/learnings/LOG.md`,
  `docs/portability.md`.

### 2. Language adapter (new work per language)

| Concern | Java (this repo) | Go | Rust | Python |
| --- | --- | --- | --- | --- |
| Toolchain detection | JDK 21+ via `JAVA_HOME`/PATH/sdkman/java_home; `java.home` from `-XshowSettings:properties` (authoritative) | `go` binary + `go env GOROOT/GOCACHE`; temp module, `GO111MODULE`/`GOPROXY=off`, `GOTOOLCHAIN=local` | `rustc` (no cargo for snippets); rustup toolchain path; temp `CARGO_TARGET_DIR` | `python3`; stdlib path; `PYTHONNOUSERSITE`, `-I` isolated mode |
| Compile/introspect labs | Bytecode (`javac` + `javap`), JOL layout, javac API types | `-gcflags=-S` asm, `-gcflags=-m` escape/inlining, `unsafe`/`reflect` layout, `go/types` helper | `--emit=asm`, `--emit=mir`, `size_of`/`offset_of!` helper, borrow-checker diagnostics | `dis` bytecode, `ast`, object/identity lab (`id`, `sys.getsizeof`, `__slots__`, refcounts) |
| Runtime labs | Exceptions, try-with-resources trace, JMH benchmark | panics/stack traces, `defer` trace, `testing.B` benchmark, `-race` | panics + backtrace, ownership/borrow diagnostics, simple `black_box` harness (Criterion is heavy) | tracebacks, context-manager trace, `timeit`/`pyperf`, refcount/GC observer |
| Simulation labs | Threads (SC counter), cache | threads, cache (+ goroutine/channel model) | threads/ownership, cache | threads/GC, cache |
| Sandbox needs | read JDK home + helper jars + classes; tmp scratch | read GOROOT + writable GOCACHE/GOMODCACHE inside sandbox; block cgo; `//go:` policy | read rustup/cargo homes (toolchain stdlibs) + temp target; `include!`/`env!` policy | read Python prefix/stdlib; strongest import/eval policy needed; sandbox is the boundary |
| Dangerous APIs (policy denies) | `Runtime`, `ProcessBuilder`, `java.io/nio/net`, reflection, `Class.forName`, `Unsafe` | `os/exec`, `net/*`, `syscall`, cgo (`import "C"`), `//go:linkname`, `//go:embed` | `std::fs`, `std::net`, `std::process`, `include!`/`include_str!`/`env!`/`option_env!`, `unsafe` (allow? teaching), proc macros (no deps offline) | `os`, `sys`, `subprocess`, `socket`, `pathlib`, `open`, `eval`/`exec`/`__import__` |
| Cross-target/tooling friction | `--release 8…21` works out of the box | `GOARCH=arm64` cross-build works for pure Go | cross-target asm needs target std libs (`rustup target add`); nightly-only layout dump/Miri | none (single interpreter; version is the axis) |
| Relative effort for full parity | M–L (this repo ≈ reference) | M | L (highest) | S–M |

### 3. Bubblewrap recipe that worked for Java (Linux)

```text
/usr/bin/bwrap --die-with-parent --unshare-all --new-session --cap-drop ALL
  --proc /proc --dev /dev --tmpfs /tmp --chdir /tmp
  --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 [--ro-bind /bin /bin]
  --ro-bind /etc/ld.so.cache /etc/ld.so.cache
  --ro-bind <jdk.home> <jdk.home>
  --ro-bind <classes dir> <classes dir> --ro-bind <each needed jar> <path>
  --bind <jtmp> <jtmp>            # only writable dir; JVM java.io.tmpdir + TMPDIR
  --setenv LANG C --setenv LC_ALL C --setenv HOME /tmp --setenv TMPDIR <jtmp>
  <jdk.java> -Djava.io.tmpdir=<jtmp> -XX:-UsePerfData -XX:+DisableAttachMechanism ...
```

- Host paths under `/tmp` still work inside the sandbox when ro-bound **after** `--tmpfs /tmp`.
- `--unshare-all` removes the network namespace; the sandbox test proves reading
  `/etc/hostname` and opening a localhost socket fail.
- Verified on Linux. macOS `sandbox-exec` profile exists in `src/sandbox.js` but is
  **UNVERIFIED** on a real Mac; record results in the log when tested.

## Adapter contract a future plugin should implement

1. `detectToolchain()` → `{ home, executables, version, major, … }` or a clear error
   telling the learner what to install and where it must be visible. Cache successes; retry
   after failures.
2. `validate(input)` → normalized input or learner-readable errors; enumerated options only.
3. Compile/introspection labs → structured, bounded results; no user code execution.
4. Runtime labs → harness/source template + parser + explicit approval required; sandbox
   read paths and limits declared.
5. Simulation engines → pure, deterministic, shared with the sidebar.
6. Catalog → id, label, category, hint, sample, challenge, agent description.
7. Renderers → one per result shape; reuse stepper/table/card patterns.
8. Tests → policy, parsers, models, JDK/toolchain integration (skip when missing), sandbox
   boundary, bundled backend with fake ctx.

## Java-specific lessons that do not transfer as code

- JDK API helper (`TypeProbe`) using `jdk.compiler`; each language has its own compiler API
  (Go `go/types`, Rust rustc JSON diagnostics/rust-analyzer, Python `ast`).
- JOL-based layout, JMH harness, `javap` parsing, stack-trace indentation parser (`Caused by`/
  `Suppressed` with tabs), helpful NPE hints, `Trace` AutoCloseable helper.

## Questions a new language plugin should answer first

- Which compiler/toolchain artifacts are mandatory versus optional (e.g. C compiler for Go
  `-race`, nightly Rust for Miri)?
- Which labs are compile-only, which need approval, which are simulations?
- What are the sandbox read paths and writable scratch paths for that runtime?
- Which language APIs are denied by policy, and what is the negative-test list?
- What is the smallest honest benchmark story for that runtime?

Write the answers into the new plugin's `AGENTS.md` and a first `docs/learnings/LOG.md`
entry before writing labs.
