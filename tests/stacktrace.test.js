import assert from "node:assert/strict";
import { test } from "node:test";
import { parseStackTrace, parseJmhOutput } from "../src/runtime.js";

const nestedTrace = `Exception in thread "main" java.lang.RuntimeException: outer wrap
\tat Twr2.outer(Twr2.java:11)
\tat Twr2.main(Twr2.java:16)
\tSuppressed: java.lang.IllegalStateException: close failed: a
\t\tat Trace.close(Trace.java:9)
\t\tat Twr2.main(Twr2.java:15)
Caused by: java.lang.IllegalStateException: inner body
\tat Twr2.inner(Twr2.java:4)
\tat Twr2.outer(Twr2.java:9)
\t... 1 more
\tSuppressed: java.lang.IllegalStateException: close failed: inner-close-throws
\t\tat Trace.close(Trace.java:9)
\t\tat Twr2.inner(Twr2.java:3)
\t\t... 2 more
`;

test("parses causes and suppressed exceptions from JDK output", () => {
  const roots = parseStackTrace(nestedTrace);
  assert.equal(roots.length, 1);
  assert.equal(roots[0].thread, "main");
  const root = roots[0].node;
  assert.equal(root.simpleType, "RuntimeException");
  assert.equal(root.message, "outer wrap");
  assert.deepEqual(
    root.frames.map((f) => [f.method, f.file, f.line]),
    [
      ["Twr2.outer", "Twr2.java", 11],
      ["Twr2.main", "Twr2.java", 16],
    ],
  );
  assert.equal(root.suppressed.length, 1);
  assert.equal(root.suppressed[0].message, "close failed: a");
  assert.equal(root.suppressed[0].frames[0].file, "Trace.java");
  assert.equal(root.cause.simpleType, "IllegalStateException");
  assert.equal(root.cause.message, "inner body");
  assert.equal(root.cause.suppressed.length, 1);
  assert.equal(
    root.cause.suppressed[0].message,
    "close failed: inner-close-throws",
  );
  assert.equal(root.cause.suppressed[0].frames.length, 2);
});

test("parses a suppressed exception's own cause indented one tab", () => {
  const text = `Exception in thread "main" java.lang.RuntimeException: body
\tat Twr3.main(Twr3.java:10)
\tSuppressed: java.lang.IllegalStateException: close failed 2
\t\tat Twr3$Bad.close(Twr3.java:5)
\t\tat Twr3.main(Twr3.java:9)
\tCaused by: java.lang.RuntimeException: root cause 2
\t\t... 2 more
\tSuppressed: java.lang.IllegalStateException: close failed 1
\t\tat Twr3$Bad.close(Twr3.java:5)
\tCaused by: java.lang.RuntimeException: root cause 1
\t\t... 2 more
`;
  const root = parseStackTrace(text)[0].node;
  assert.equal(root.suppressed.length, 2);
  assert.equal(root.suppressed[0].message, "close failed 2");
  assert.equal(root.suppressed[0].cause.message, "root cause 2");
  assert.equal(root.suppressed[1].message, "close failed 1");
  assert.equal(root.suppressed[1].cause.message, "root cause 1");
  assert.equal(root.cause, null);
});

test("parses bare printStackTrace output and helpful NPE messages", () => {
  const text = `java.lang.NullPointerException: Cannot invoke "ExceptionsSample$User.name()" because "users[1]" is null
\tat ExceptionsSample.main(ExceptionsSample.java:8)
`;
  const roots = parseStackTrace(text);
  assert.equal(roots.length, 1);
  assert.equal(roots[0].thread, "");
  assert.equal(roots[0].node.frames[0].file, "ExceptionsSample.java");
  assert.equal(roots[0].node.frames[0].line, 8);
});

test("parses JMH scores, error and iterations", () => {
  const output = `# Benchmark: javalab.bench.Bench.benchA

# Warmup Iteration   1: 0.639 ns/op
Iteration   1: 0.675 ns/op
Iteration   2: 0.686 ns/op
Iteration   3: 0.649 ns/op

Result "javalab.bench.Bench.benchA":
  0.670 ±(99.9%) 0.347 ns/op [Average]

# Benchmark: javalab.bench.Bench.benchB

Iteration   1: 0.644 ns/op
Iteration   2: 0.662 ns/op
Iteration   3: 0.663 ns/op

Result "javalab.bench.Bench.benchB":
  0.656 ±(99.9%) 0.192 ns/op [Average]

Benchmark     Mode  Cnt  Score   Error  Units
Bench.benchA  avgt    3  0.670 ± 0.347  ns/op
Bench.benchB  avgt    3  0.656 ± 0.192  ns/op
`;
  const { series } = parseJmhOutput(output);
  assert.deepEqual(
    series.map((s) => [s.name, s.score, s.error, s.iterations]),
    [
      ["a", 0.67, 0.347, [0.675, 0.686, 0.649]],
      ["b", 0.656, 0.192, [0.644, 0.662, 0.663]],
    ],
  );
  assert.throws(
    () => parseJmhOutput("no results"),
    /did not report both scores/,
  );
});
