# Java Lab for LearnHarness

Eight interactive Java labs plus a **Practice** area for your sidebar and your tutor,
powered by your local JDK. Built for mastering Java: see what `javac` emits, how HotSpot
lays out objects, what the compiler resolves, how exceptions and `try-with-resources`
unwind, what the JIT does to benchmarks, how thread interleavings and caches go wrong —
then solve curated Java exercises with sandboxed tests.

This is a personal, local-only plugin: no network requests, no API keys, no telemetry.

| Explore (compile) | Execute (after approval) | Simulate (JavaScript) |
| --- | --- | --- |
| **Bytecode** — `javap` output, Java 21 vs 17/11/8 | **Exceptions** — helpful NPE messages, stack traces, causes | **Threads** — lost updates, `fetch_add`, locks, deadlock |
| **Object layout** — JOL offsets, header, padding, compressed oops | **Resources** — `try-with-resources` close order, suppressed exceptions | **Cache** — set-associative LRU, conflict misses |
| **Types** — `JAVA_LAB(expr)` types, overloads, erasure, `var` | **Benchmark** — JMH warmup, forks, ns/op per iteration | |

Every lab tab opens with a **Concept** card: 3–5 bullets, one “Predict first” prompt with an
optional prediction box, and **Now try** buttons that jump to matching exercises. Solved
exercises get **Inspect your solution** buttons that open your current code in Bytecode,
Object layout or Benchmark without retyping it.

**Practice · Exercises** (sidebar tab, no model needed) — ten Java-first exercises with
statements, examples, starter code, **Run sample tests** and **Submit** (hidden checks),
per-case pass/fail feedback, hints, solutions and saved progress:

| Exercise | Topic | What it checks |
| --- | --- | --- |
| Make Point a value type | Equality | `equals`/`hashCode` contract, `HashSet`, nulls |
| Fix the text comparison | Strings & identity | `==` vs `.equals`, runtime-built strings |
| Close every resource on every path | try-with-resources | reverse close order, exceptions, hidden runs |
| Count words without unboxing traps | Collections & unboxing | `getOrDefault`/`merge`, missing-key `null` |
| Make the counter thread-safe | Concurrency | real threads, 3 × 120,000 increments |
| Fail with the right exception | Exceptions | argument vs domain errors, unchanged state |
| Write a generic swap that returns a copy | Generics | runtime component type, input not mutated |
| Implement an LRU cache | Collections | O(1) `get`/`put`, eviction order (LeetCode 146) |
| Sum without boxing in the loop | Bytecode & performance | bytecode check: no `valueOf`; hidden overflow test |
| Fit the snapshot in 24 bytes | Object layout | JOL check: instance size ≤ 24 B; hidden boundary tests |

## Requirements

- LearnHarness 0.9.3 or later.
- **JDK 21 or newer** (`java`, `javac`, `javap`, `jar`) visible to the app through
  `JAVA_HOME` or `PATH`.
- Runtime labs (Exceptions, Resources, Benchmark) need **Bubblewrap** at `/usr/bin/bwrap`
  on Linux or `/usr/bin/sandbox-exec` on macOS. Compile and simulation labs work without
  a sandbox. Windows supports compile and simulation labs only.

## Install (personal)

```sh
npm install
npm run install:local -- "$HOME/.config/LearnHarness/data/plugins"
```

Then in LearnHarness open **Settings → Community plugins**, click **Refresh plugins**,
enable **Java Lab**, and open it from the sidebar (restart the app after updating already
loaded code). `install:local` replaces only the installed `dist/` and preserves any sibling
`data/`.

## Try it in a lesson

Ask a teaching or practice agent to use a lab (your model must support tool calls), or use
the sidebar without a model.

- **Bytecode** (`java_bytecode`) — "Use Java Lab to compare what javac emits for string
  concatenation at Java 21 and Java 8. Let me predict first."
- **Object layout** (`java_layout`) — "Show me the HotSpot layout of a class with a char, a
  double, an int and a String. Toggle compressed oops and ask me why the size changes."
- **Types** (`java_types`) — "Compare the types of `n + 1L`, `Math.max(1, 2)` and
  `names.get(0)` with Java Lab's marker."
- **Exceptions** (`java_exceptions`) — "Run this snippet and help me read the helpful
  NullPointerException message before the stack trace."
- **Resources** (`java_resources`) — "Trace the close order of these nested
  try-with-resources blocks and let me predict the suppressed exceptions."
- **Benchmark** (`java_benchmark`) — "Run my two `static long a/b(long)` methods with JMH
  and explain why the per-iteration scores differ from a naive loop timer."
- **Threads** (`java_threads`) — "Find the interleaving where two increments leave the
  counter at 1, then fix it with `fetch_add 1`."
- **Cache** (`java_cache`) — "Simulate these byte reads with one way, then two ways."

In the sidebar, read the **Concept** card at the top of a lab, write your prediction, press
**Analyze**, then follow **Now try** to the matching exercise. In the **Exercises** tab:
pick an exercise, edit the starter code, **Run sample tests** for quick feedback, then
**Submit** to add hidden checks. Clicks on these buttons are the approval for the sandboxed
run. Hints reveal one at a time; the solution and explanation unlock after your first run;
once solved, **Inspect your solution** opens your code in the Bytecode, Object layout or
Benchmark lab. Progress is stored in the plugin data folder (`practice-progress.json`) and
survives restarts.

## Trust and limits

- Compile labs never execute your code: `javac` runs with annotation processing disabled
  (`-proc:none`) and no user classpath; JOL loads the class without running static
  initializers. Compilation itself is not sandboxed.
- Runtime labs compile with `javac -g`, show the source for review, and only run after you
  approve. Programs run with OS restrictions (no network, read-only binds, private scratch
  dir), a 4-second timeout, a 64 KiB output cap and a 128 MB heap. JMH benchmarks stop after
  45 seconds. There is no unrestricted fallback.
- Practice exercises compile your solution together with bank-owned test classes and the
  injected `Check` helper, then run in the same sandbox (4 seconds, 64 KiB output, 128 MB
  heap). They use the same import policy as runtime labs and also block `System.exit`.
  Static checks inspect the compiled bytecode (`javap`) and, for layout exercises, the
  HotSpot instance size with JOL in the sandbox. Hidden tests and solutions never reach the
  page until you reveal the solution; progress is kept in `practice-progress.json` in the
  plugin data directory.
- Only self-contained default-package snippets up to 12,000 characters are accepted, with
  enumerated options only. Import policy allows JDK packages; runtime labs block file,
  network, reflection and process APIs as a clear early filter — the sandbox is the real
  boundary.
- Paths in diagnostics are replaced with `<temp>`, `<jdk>` and `<home>`. During lessons,
  LearnHarness can save code and results in the session and send them to your configured
  model provider. Keep private code out of lessons.

## Development

```sh
npm ci
npm test          # builds then runs tests; needs JDK 21+ (runtime tests also need bwrap)
npm run package   # release/learnharness-java-lab-0.1.0.zip
npm run check     # prettier check
```

See [AGENTS.md](AGENTS.md) for the architecture map and rules for future agents,
[docs/curriculum.md](docs/curriculum.md) for mastery goals, [docs/roadmap.md](docs/roadmap.md)
for the prioritized feature plan,
[docs/portability.md](docs/portability.md) for what transfers to future Go/Rust/Python
plugins, and [docs/learnings/LOG.md](docs/learnings/LOG.md) for verified findings.

Third-party tools: JOL 0.17 and JMH 1.37 are bundled unmodified under `dist/assets/java/`
with their licenses in `dist/assets/licenses.txt`. See [vendor/README.md](vendor/README.md).

MIT licensed. Independent personal plugin, not affiliated with LearnHarness.
