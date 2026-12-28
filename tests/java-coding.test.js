import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setPluginDirectory } from "../src/assets.js";
import { detectJdk } from "../src/jdk.js";
import { sandboxKind } from "../src/sandbox.js";
import {
  buildJavaCodingObservation,
  javaCodingProblemType,
  processJavaSubmission,
} from "../src/java-coding.js";
import { validateJavaCodingProblem } from "../src/java-coding-contract.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
setPluginDirectory(resolve(root, "dist"));

let jdkAvailable = true;
let jdkReason = "";
try {
  await detectJdk();
} catch (error) {
  jdkAvailable = false;
  jdkReason = error.message;
}
const sandboxAvailable = Boolean(sandboxKind());
const runtimeTest = !jdkAvailable
  ? { skip: "JDK 21+ unavailable: " + jdkReason }
  : !sandboxAvailable
    ? { skip: "No runtime sandbox (bwrap/sandbox-exec) on this platform" }
    : {};

const modelSolution =
  "class Solution {\n    static int add(int a, int b) {\n        return a + b;\n    }\n}";

function basePayload(overrides = {}) {
  return {
    title: "Add two integers",
    starter:
      "class Solution {\n    static int add(int a, int b) {\n        return 0;\n    }\n}",
    visible: {
      name: "VisibleTest",
      code: `class VisibleTest {
    public static void main(String[] args) {
        Check.eq("positive add", 5, Solution.add(2, 3));
        Check.eq("negative add", -1, Solution.add(-2, 1));
        Check.finish();
    }
}`,
    },
    hidden: {
      name: "HiddenTest",
      code: `class HiddenTest {
    public static void main(String[] args) {
        Check.eq("hidden first", 0, Solution.add(1, -1));
        Check.eq("hidden second secret", 10, Solution.add(7, 3));
        Check.finish();
    }
}`,
    },
    hints: ["Remember what addition does with negative numbers."],
    constraints: ["Keep the method signature static int add(int a, int b)."],
    checks: [
      {
        kind: "bytecode-not-contains",
        label: "No boxed integer helpers",
        patterns: ["java/lang/Integer"],
        message: "Do not delegate to the boxed Integer API.",
      },
    ],
    ...overrides,
  };
}

function contextFor(submission, overrides = {}) {
  const payload = overrides.payload ?? basePayload();
  return {
    chatId: "chat-1",
    problemId: "problem-1",
    contractVersion: 1,
    input: {
      statement: "Implement Solution.add so it returns the sum of two ints.",
      mode: "composition",
      modelSolution,
      payload,
    },
    submission,
    thinking: "I should add the two numbers.",
    signal: new AbortController().signal,
    ...overrides.context,
  };
}

function assertFiniteJson(value, path = "value") {
  if (value === null) return;
  const type = typeof value;
  if (type === "string" || type === "boolean") return;
  if (type === "number") {
    assert.ok(Number.isFinite(value), `${path} must be finite`);
    return;
  }
  assert.equal(type, "object", `${path} must be JSON data`);
  assert.notEqual(value, undefined, `${path} must not be undefined`);
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries())
      assertFiniteJson(item, `${path}[${index}]`);
    return;
  }
  for (const [key, item] of Object.entries(value)) {
    assert.notEqual(item, undefined, `${path}.${key} must not be undefined`);
    assertFiniteJson(item, `${path}.${key}`);
  }
}

test("validateProblem accepts a well-formed payload and rejects unsafe shapes", () => {
  const input = {
    statement: "Implement Solution.add.",
    mode: "composition",
    modelSolution,
    payload: basePayload(),
  };
  assert.deepEqual(
    validateJavaCodingProblem({ chatId: "c", contractVersion: 1, input }),
    [],
  );
  const minimal = {
    ...input,
    payload: basePayload({
      hidden: undefined,
      hints: undefined,
      constraints: undefined,
      checks: undefined,
    }),
  };
  assert.deepEqual(
    validateJavaCodingProblem({
      chatId: "c",
      contractVersion: 1,
      input: minimal,
    }),
    [],
  );
  const check = (payload, pattern, extra = {}) => {
    const errors = validateJavaCodingProblem({
      chatId: "c",
      contractVersion: 1,
      input: { ...input, ...extra, payload },
    });
    assert.ok(
      errors.some((error) => pattern.test(error)),
      `expected ${pattern} in ${JSON.stringify(errors)}`,
    );
  };

  check(
    basePayload({
      visible: { name: "Other", code: basePayload().visible.code },
    }),
    /must declare class Other/,
  );
  check(
    basePayload({
      visible: {
        name: "VisibleTest",
        code: "class VisibleTest { void x() {} }",
      },
    }),
    /at least one Check assertion/,
  );
  check(
    basePayload({
      visible: {
        name: "VisibleTest",
        code: 'class VisibleTest { public static void main(String[] a) { Check.ok("x", true); } }',
      },
    }),
    /Check\.finish\(\);/,
  );
  check(
    basePayload({
      visible: { name: "Solution", code: basePayload().visible.code },
    }),
    /cannot be Solution/,
  );
  check(
    basePayload({
      hidden: { name: "VisibleTest", code: basePayload().visible.code },
    }),
    /must differ from payload\.visible\.name/,
  );
  check(
    basePayload({
      helpers: [{ name: "Solution.java", code: "class Helper {}" }],
    }),
    /unique helper file name/,
  );
  check(
    basePayload({
      helpers: [{ name: "Helper.java", code: "package p; class Other {}" }],
    }),
    /must be in the default package/,
  );
  check(
    basePayload({
      helpers: [{ name: "Helper.java", code: "class Other {}" }],
    }),
    /must declare a top-level type named Helper/,
  );
  check(
    basePayload({
      checks: [{ kind: "bytecode-not-contains", label: "No arrays" }],
    }),
    /patterns must list/,
  );
  check(
    basePayload({
      checks: [
        { kind: "layout-max-size", label: "Tiny", className: "Solution" },
      ],
    }),
    /limit must be an integer/,
  );
  check(
    basePayload({
      checks: [{ kind: "unknown", label: "Nope" }],
    }),
    /kind must be/,
  );
  check(
    basePayload({
      hints: Array.from({ length: 7 }, (_, index) => "Hint " + index),
    }),
    /hints supports at most 6 items/,
  );
  check(
    basePayload({
      visible: {
        name: "VisibleTest",
        code:
          "class VisibleTest { public static void main(String[] a) {\n" +
          'Check.ok("x", true);\n'.repeat(81) +
          "Check.finish(); } }",
      },
    }),
    /keep at most 80 call sites/,
  );
  check(basePayload({ title: "   " }), /payload\.title/);
});

test("buildJavaCodingObservation bounds visible rows and hides hidden rows", () => {
  const rows = Array.from({ length: 45 }, (_, index) => ({
    label: "visible " + index,
    status: index === 44 ? "fail" : "pass",
    expected: index === 44 ? "expected".repeat(200) : undefined,
    actual: index === 44 ? "actual".repeat(200) : undefined,
  }));
  const result = {
    status: "failed",
    compiler: "javac 21.0.11",
    javaVersion: "21.0.11",
    suites: [
      {
        kind: "visible",
        complete: true,
        rows,
        error: "x".repeat(3000),
      },
      {
        kind: "hidden",
        complete: true,
        rows: [
          { label: "first hidden", status: "pass" },
          {
            label: "first hidden failure",
            status: "fail",
            expected: "expected",
            actual: "actual",
            message: "why",
          },
          {
            label: "second hidden failure",
            status: "fail",
            expected: "secret expected",
            actual: "secret actual",
          },
        ],
      },
    ],
    checks: [
      {
        kind: "bytecode-not-contains",
        label: "No boxing",
        pass: false,
        detail: "d".repeat(900),
      },
    ],
  };
  const obs = buildJavaCodingObservation(result, { hasHidden: true });
  assertFiniteJson(obs);
  assert.deepEqual(JSON.parse(JSON.stringify(obs)), obs);
  assert.equal(obs.kind, "java_coding_observation");
  assert.equal(obs.version, 1);
  assert.equal(obs.visible.rows.length, 40);
  assert.equal(obs.visible.rowsOmitted, 5);
  assert.equal(obs.visible.total, 45);
  assert.equal(obs.visible.failed, 1);
  assert.equal(obs.visible.passed, 44);
  assert.equal(obs.visible.error.length, 2001);
  assert.equal(obs.hidden.ran, true);
  assert.equal(obs.hidden.passed, 1);
  assert.equal(obs.hidden.failed, 2);
  assert.equal(obs.hidden.total, 3);
  assert.equal(obs.hidden.firstFailure.label, "first hidden failure");
  assert.equal(obs.hidden.firstFailure.expected, "expected");
  assert.equal(obs.hidden.rows, undefined);
  const hiddenText = JSON.stringify(obs.hidden);
  assert.equal(hiddenText.includes("second hidden failure"), false);
  assert.equal(hiddenText.includes("secret expected"), false);
  assert.equal(obs.checks[0].detail.length, 601);
  assert.equal(obs.checks[0].pass, false);

  const compile = buildJavaCodingObservation(
    {
      status: "compile_error",
      message: "cannot find symbol",
      compiler: "javac 21",
    },
    { hasHidden: true },
  );
  assertFiniteJson(compile);
  assert.equal(compile.visible, null);
  assert.deepEqual(compile.hidden, { present: true, ran: false });
  assert.deepEqual(compile.checks, []);
  assert.match(compile.message, /cannot find symbol/);
});

test(
  "processSubmission returns visible expected/actual and only the first hidden mismatch",
  runtimeTest,
  async () => {
    const wrong = `class Solution {
    static int add(int a, int b) {
        return a - b;
    }
}`;
    const observation = await processJavaSubmission(contextFor(wrong));
    assertFiniteJson(observation);
    assert.deepEqual(JSON.parse(JSON.stringify(observation)), observation);
    assert.equal(observation.kind, "java_coding_observation");
    assert.equal(observation.version, 1);
    assert.equal(observation.status, "failed");
    assert.match(observation.compiler, /^javac /);
    assert.ok(observation.javaVersion.length > 0);
    assert.equal(observation.visible.complete, true);
    assert.equal(observation.visible.total, 2);
    assert.equal(observation.visible.failed, 2);
    assert.equal(observation.visible.rows.length, 2);
    assert.deepEqual(
      observation.visible.rows.map((row) => row.label),
      ["positive add", "negative add"],
    );
    assert.equal(observation.visible.rows[0].status, "fail");
    assert.equal(observation.visible.rows[0].expected, "5");
    assert.equal(observation.visible.rows[0].actual, "-1");
    assert.equal(observation.hidden.ran, true);
    assert.equal(observation.hidden.total, 2);
    assert.equal(observation.hidden.failed, 2);
    assert.equal(observation.hidden.firstFailure.label, "hidden first");
    assert.equal(observation.hidden.firstFailure.expected, "0");
    assert.equal(observation.hidden.firstFailure.actual, "2");
    assert.equal(observation.hidden.rows, undefined);
    const fullText = JSON.stringify(observation);
    assert.equal(fullText.includes("hidden second secret"), false);
    assert.equal(fullText.includes("class HiddenTest"), false);
    assert.equal(observation.checks[0].label, "No boxed integer helpers");
    assert.equal(observation.checks[0].pass, true);

    const passing = await processJavaSubmission(contextFor(modelSolution));
    assert.equal(passing.status, "passed");
    assert.equal(passing.visible.passed, 2);
    assert.equal(passing.hidden.ran, true);
    assert.equal(passing.hidden.passed, 2);
    assert.equal(passing.hidden.failed, 0);
    assert.equal(passing.hidden.firstFailure, null);
    assert.equal(passing.checks[0].pass, true);
  },
);

test(
  "processSubmission returns compile and policy observations, and honors abort",
  runtimeTest,
  async () => {
    const compile = await processJavaSubmission(
      contextFor(
        "class Solution { static int add(int a, int b) { return ; } }",
      ),
    );
    assertFiniteJson(compile);
    assert.equal(compile.status, "compile_error");
    assert.equal(compile.visible, null);
    assert.deepEqual(compile.hidden, { present: true, ran: false });
    assert.ok(compile.message.length > 0);

    const policy = await processJavaSubmission(
      contextFor(
        "class Solution { static int add(int a, int b) { System.exit(0); return a + b; } }",
      ),
    );
    assertFiniteJson(policy);
    assert.equal(policy.status, "policy_error");
    assert.equal(policy.visible, null);
    assert.deepEqual(policy.hidden, { present: true, ran: false });
    assert.match(policy.message, /System\.exit|not allowed|policy/i);

    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
      () =>
        processJavaSubmission(
          contextFor(modelSolution, { context: { signal: controller.signal } }),
        ),
      (error) => error?.name === "AbortError",
    );
  },
);

test("javaCodingProblemType exposes the host registration contract", () => {
  assert.equal(javaCodingProblemType.id, "java_coding");
  assert.equal(javaCodingProblemType.contractVersion, 1);
  assert.equal(javaCodingProblemType.tool.toolName, "java_coding");
  assert.equal(typeof javaCodingProblemType.processSubmission, "function");
  assert.equal(typeof javaCodingProblemType.validateProblem, "function");
  assert.equal(javaCodingProblemType.problemSchema.type, "object");
  assert.equal(javaCodingProblemType.submissionSchema.type, "string");
});
