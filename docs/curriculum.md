# Java mastery curriculum for Java Lab

Java Lab is a set of local experiments for building a working model of how Java and the
JVM actually behave: what `javac` emits, how HotSpot lays out objects, what the JIT does to
benchmarks, how exceptions and resources unwind, and how interleavings break code. Every
lab asks for a prediction before showing evidence.

Labs are grouped into the three allowed categories:

- **Compile** — inspect compiler decisions without executing user code.
- **Runtime** — approved local runs under an OS sandbox with limits.
- **Simulation** — deterministic JavaScript models of machine/JVM behavior.

## Suggested order

1. **Bytecode** — read what `javac` emits before learning the JVM.
2. **Types** — see how the compiler resolves expressions, `var`, overloads and erasure.
3. **Object layout** — connect the type system to real bytes in HotSpot.
4. **Exceptions** — learn to read stack traces and helpful messages.
5. **Resources** — deterministic cleanup, close order and suppressed exceptions.
6. **Threads** — lost updates, atomics, locks and deadlock; later the Java Memory Model.
7. **Cache** — locality, set-associativity and conflict misses.
8. **Benchmark** — why the JIT makes naive timing wrong and how JMH handles it.
9. **Practice (Exercises tab)** — write code to prove the concept; see below.

## Practice exercises, native sessions and lesson flow (Track E1/E2 in 0.2.0; E3/E5 in 0.3.0; E4 implemented)

Each lab tab opens with a **Concept** card (3–5 bullets), one “Predict first” prompt with an
optional free-text prediction box (kept per lab draft) and **Now try** buttons that jump to
the matching exercise. After solving, **Inspect your solution** opens the learner's current
draft in Bytecode, Object layout or Benchmark (layout record prefilled from the first
top-level type).

The **Exercises** tab is a practice loop, not a fourth lab category: statement → starter
code → **Run sample tests** / **Submit** (adds hidden checks) → per-case feedback →
progressive hints → solution and explanation after the first run. Verification compiles
the learner's code with bank-owned test classes and an injected `Check` helper, then runs
in the same OS sandbox as runtime labs (4 s, 64 KiB, 128 MiB). Static checks after
compilation are `bytecode-not-contains` (`javap` on learner classes) and `layout-max-size`
(JOL in the sandbox). Progress is saved per exercise; a related-lab button sits in every
exercise header.

| Exercise (id) | Topic | Mastery outcome | Lab |
| --- | --- | --- | --- |
| Make Point a value type (`equals-contract`) | Equality | `equals`/`hashCode` contract, null/type safety, `HashSet` | Types |
| Fix the text comparison (`string-comparison`) | Strings & identity | literal pool vs `new String`/runtime join, `Objects.equals` | Types |
| Close every resource on every path (`close-every-path`) | try-with-resources | reverse close order, cleanup on exceptions, preserved message | Resources |
| Count words without unboxing traps (`word-count-npe`) | Collections & unboxing | `Map.merge`, `getOrDefault`, missing-key `null` unboxing | Exceptions |
| Make the counter thread-safe (`thread-safe-counter`) | Concurrency | lost updates/visibility under 6 threads × 20,000 calls; `synchronized`/`AtomicInteger` | Threads |
| Fail with the right exception (`withdraw-validation`) | Exceptions | validate before mutating, argument vs domain exceptions, order of checks | Exceptions |
| Write a generic swap that returns a copy (`generic-swap`) | Generics | erasure vs runtime component type, `Arrays.copyOf`, unchecked cast | Types |
| Implement an LRU cache (`lru-cache`) | Collections | access-order `LinkedHashMap` + `removeEldestEntry`, O(1) eviction (LeetCode 146) | Cache |
| Sum without boxing in the loop (`sum-without-boxing`) | Bytecode & performance | primitive vs wrapper accumulator, `Long.valueOf` in bytecode, hidden overflow test | Bytecode |
| Fit the snapshot in 24 bytes (`snapshot-layout`) | Object layout | header + field byte budget, narrowed fields, JOL check instance size ≤ 24 B (starter 40 B) | Object layout |

`tests/exercises.test.js` iterates the bank: every solution must pass sample + hidden +
static checks, every starter must fail its exercise, every lab has a lesson with mapped
exercises, and every exercise is linked from its lab.

**Native practice sessions (E4, implemented):** the plugin registers the `java_coding`
practice tool for the practice agent. A posed problem carries a statement, mode,
`modelSolution`, and a payload with starter code, one visible `Check` test class, optional
hidden tests, hints, constraints, optional helper classes, and optional bytecode/layout
checks. Schema limits and `validateProblem` bound problem size and test authorship before a
problem is accepted; `processSubmission` runs the same sandboxed verifier as the sidebar
and returns finite observations only. Visible failures include expected/actual rows; hidden
failures expose only counts and the first mismatch. The renderer publishes the editor draft
to the host dock (host owns Submit and the learner's thinking) and renders the saved
observations after submission. Only the agent's `conclude` grades. Verified in a real
LearnHarness v0.9.3 practice session (2026-12-29): pose → failed observation (visible
expected/actual, hidden first mismatch only) → compile error → passed observation →
`conclude`; the real dock showed starter/constraints/hints, Submit, badges and saved
results. Next step for this track: E6 progress and spaced review.

## Labs

### 1. Bytecode — `java_bytecode` (compile)

**Status:** implemented.

**Mastery outcomes**

- Map Java constructs to bytecode: locals, operand stack, `iconst`/`imul`, field and method
  refs, `invokevirtual`, `invokeinterface`, `invokestatic`, `invokespecial`.
- Explain string concatenation: `StringBuilder` up to Java 8 vs `invokedynamic`
  `makeConcatWithConstants` from Java 9.
- Explain lambdas: synthetic `lambda$...` method + `invokedynamic` bootstrap (no anonymous
  class for non-capturing/capturing lambdas).
- See enhanced-for over `List` become `Iterator` + `checkcast` + `Integer.intValue`
  (autoboxing cost).
- Read class-file major versions (52 = Java 8, 65 = Java 21) and choose `--release`.

**Sample challenge:** switch from Java 21 to Java 8; what replaces `invokedynamic` in
`greet()`?

**Backlog ideas:** `-g` debug-info on/off, varargs, switch tables/lookup, string switch,
try-with-resources in bytecode, records/enums generated members, interface default methods,
bridge methods. Java-specific (not assembly or JIT output).

### 2. Object layout — `java_layout` (compile)

**Status:** implemented.

**Mastery outcomes**

- Object header: mark word + (compressed) class pointer; 8-byte alignment.
- Compressed oops vs compressed class pointers: reference size 4 vs 8, header 12 vs 16,
  total instance size changes.
- HotSpot reorders fields; source order is not memory order. Reordering fields in source
  does not change the layout.
- Padding/alignment gaps and space losses; what fields cost inside an object.
- `Class.forName(..., false, ...)` + JOL loads the class without running static initializers.

**Sample challenge:** how many header bytes; why did HotSpot reorder the fields?

**Backlog ideas:** records vs classes, inheritance gaps, `@Contended` (false sharing),
arrays (header + length+ elements), `Integer`/`Long` cache objects vs primitives, reference
vs full heap-size effects on compressed oops (JOL layout is JVM-wide, not heap-object
dependent). Java-only (JOL / HotSpot layout).

### 3. Types — `java_types` (compile)

**Status:** implemented.

**Mastery outcomes**

- Static type of expressions vs `var` inferred types.
- Overload resolution: see the exact method javac selected (`Math.max(int, int)` vs
  `(long, long)`), and argument conversions.
- Type erasure: `List<String>` vs erased `List`; where generic info lives (bytecode
  `Signature` attribute, compile-time only).
- Constant expressions and literal values; intersection types from ternary/`lub`.
- Compile diagnostics with accurate snippet line numbers.

**Sample challenge:** `names` is `List<String>` but erased to `List`; where does the
generic information live at runtime?

**Backlog ideas:** lambda target typing (markers on variables), casts boxing/unboxing info,
checked-exception analysis, `var` in lambda parameters, `instanceof` patterns.
Java/javac-specific.

### 4. Exceptions — `java_exceptions` (runtime)

**Status:** implemented.

**Mastery outcomes**

- Exception hierarchy: checked vs unchecked, `Error` vs `Exception`.
- Helpful `NullPointerException` messages (JEP 358, Java 14+), which need `-g` local variable
  info to name locals like `users[1]`.
- Stack trace anatomy: top frame, user frames, causes, suppressed exceptions, `... N more`.
- What the JVM does **not** catch (integer overflow silently wraps).
- Reading the first frame in your class instead of panicking at the first JDK frame.

**Sample challenge:** read the helpful NPE message; which expression is null and where was
it created?

**Backlog ideas:** exception-lab sample for checked exceptions (compile error shown as
diagnostic), `finally` overriding return values, nested try/catch, `try` without resources,
multi-catch, custom exceptions, `Objects.requireNonNull` messages. The stack-trace parser is
reusable for the Resources lab; the hint mapping is Java/javac-specific.

### 5. Resources — `java_resources` (runtime)

**Status:** implemented.

**Mastery outcomes**

- Java has no deterministic destructors; `try-with-resources` is the deterministic cleanup
  mechanism (`AutoCloseable`).
- Close order is reverse of open order, even when the body throws.
- Suppressed exceptions: body exception is primary; close failures are attached as
  suppressed; if the body succeeds, the first close failure propagates and later close
  failures are suppressed.
- How the JVM prints nested `Suppressed:` / `Caused by:` blocks (indentation rules).

**Sample challenge:** in what order do resources close? Add a nested try-with-resources or
make a `close()` throw (`new Trace(label, true)`) and predict the exception chain.

**Backlog ideas:** `Trace` helper with close events rich enough to show suppressed close
order; cross-check with `Bytecode` (the compiler's generated `addSuppressed` code).
Java-specific helper; the timeline/stepper UI is language-neutral.

### 6. Benchmark — `java_benchmark` (runtime)

**Status:** implemented.

**Mastery outcomes**

- Why timing naive Java loops is wrong: JIT warmup, tiered compilation, dead-code
  elimination, constant folding, loop hoisting.
- JMH structure: `@Benchmark`, `@State`, forks, warmup/measurement iterations, blackholes.
- Why the harness chains `x = f(x) | 1L` (loop-carried dependency; avoids collapse to a
  constant when multiplication overflows to zero).
- Reading per-iteration scores, error and confidence intervals; small differences are not
  proof.
- `-XX:-UsePerfData` / `DisableAttachMechanism` keep runs clean in the sandbox.

**Sample challenge:** will the JIT make both methods equally fast? Check every measurement
iteration.

**Backlog ideas:** compare blackhole/return patterns, `@Param` inputs, throughput vs average
time, constant-folding demo with a constant-returning method, `-XX:+PrintCompilation` view.
Java/JMH-specific; other languages get their own benchmark adapter (Go `testing.B`,
Criterion, Python `timeit`/`pyperf`).

### 7. Threads — `java_threads` (simulation)

**Status:** implemented at "sequential consistency counter" level.

**Mastery outcomes**

- Interleavings: lost updates with `load`/`add`/`store` (plain read-modify-write).
- Atomic `fetch_add` (think `AtomicInteger.incrementAndGet` / `fetch_add`).
- Locks (`lock`/`unlock` ≈ `synchronized`-style mutex): blocking and deadlock.
- Serial vs round-robin schedules; choosing executions manually and undoing.

**Sample challenge:** find a schedule where two increments leave the counter at 1; replace
each line with `fetch_add 1` and try again.

**Backlog ideas (important for Java mastery):** JMM visibility mode (per-thread cached
values vs main memory, `volatile`, `synchronized`, `happens-before`, safe publication,
double-checked locking), reordering; language-neutral engine, Java-specific labels.
Simulation.

### 8. Cache — `java_cache` (simulation)

**Status:** implemented.

**Mastery outcomes**

- Locality, blocks/tags/sets, cold cache, LRU replacement.
- Conflict misses: two addresses mapping to the same set with 1 way vs 2 ways.
- Step-by-step set contents and evictions.

**Sample challenge:** change ways from 1 to 2; which misses become hits?

**Backlog ideas:** pointer chasing vs arrays, false sharing on cache lines, `@Contended`.
Language-neutral engine; Java-specific samples.

## Backlog labs (not yet built)

| Idea | Category | Why it matters for mastering Java |
| --- | --- | --- |
| GC reachability simulator (roots, mark/sweep, cycles, weak refs, generations) | simulation | GC is Java's defining runtime feature; makes reachability and leaks concrete. |
| JMM visibility mode for threads (`volatile`, `synchronized`, cached values, happens-before) | simulation | The hardest everyday Java concurrency material. |
| Equality & interning lab (`==` vs `equals`, string pool, Integer −128..127 cache, autoboxing) | compile/runtime | The most common Java correctness trap. |
| Collections internals (HashMap buckets/resize/collisions; ArrayList growth) | simulation | Understanding library behavior beyond complexity tables. |
| JIT compilation log (`-XX:+PrintCompilation`, inlining decisions) | runtime | Extends the benchmark lab into how HotSpot compiles methods. |
| String/switch/records bytecode deep-dive | compile | Natural continuation of Bytecode. |

Only add a lab when it teaches something the existing labs cannot; update
`docs/curriculum.md` and the learnings log with every addition.
