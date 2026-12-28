import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { exercises } from "../src/exercise-bank.js";
import {
  exerciseById,
  listExercises,
  markPractice,
  practiceProgress,
  revealExercise,
  verifyPractice,
} from "../src/practice.js";
import { parseCheckOutput, verifyExercise } from "../src/verify.js";
import { validatePracticeCode } from "../src/policy.js";
import {
  applyMark,
  emptyProgress,
  loadProgress,
  PROGRESS_VERSION,
  saveProgress,
} from "../src/progress.js";
import { detectJdk } from "../src/jdk.js";
import { sandboxKind } from "../src/sandbox.js";
import { setPluginDirectory } from "../src/assets.js";
import { lessons, tools, toolNames } from "../src/shared.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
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

const run = (exercise, code, options = {}) =>
  verifyExercise(exercise, code, { approve: () => true, ...options });

test("exercise bank entries are complete and unique", () => {
  const ids = new Set();
  for (const exercise of exercises) {
    assert.match(exercise.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.equal(ids.has(exercise.id), false, "duplicate id " + exercise.id);
    ids.add(exercise.id);
    for (const field of [
      "title",
      "topic",
      "statement",
      "starter",
      "solution",
      "explanation",
    ])
      assert.ok(
        typeof exercise[field] === "string" &&
          exercise[field].trim().length > 5,
        `${exercise.id}.${field}`,
      );
    assert.ok(Object.hasOwn(tools, exercise.lab), exercise.id + " lab");
    assert.ok(["warmup", "core", "stretch"].includes(exercise.difficulty));
    assert.ok(Array.isArray(exercise.hints) && exercise.hints.length >= 2);
    for (const suite of [exercise.visible, exercise.hidden]) {
      assert.ok(suite && suite.name && suite.code);
      assert.match(suite.code, new RegExp("class\\s+" + suite.name + "\\b"));
      assert.match(suite.code, /Check\.finish\(\);/);
    }
    assert.notEqual(exercise.visible.name, exercise.hidden.name);
    for (const helper of exercise.helpers ?? []) {
      assert.match(helper.name, /^[A-Za-z_$][\w$]*\.java$/);
      assert.ok(helper.code.includes("class "));
    }
    for (const check of exercise.checks ?? []) {
      assert.ok(check.label, exercise.id + " check label");
      if (check.kind === "bytecode-not-contains") {
        assert.ok(check.patterns?.length && check.message, exercise.id);
      } else if (check.kind === "layout-max-size") {
        assert.match(check.className, /^[A-Za-z_$][\w$]*$/);
        assert.ok(Number.isInteger(check.limit) && check.limit > 0);
        assert.ok(
          exercise.starter.includes("class " + check.className),
          exercise.id,
        );
      } else {
        assert.fail(exercise.id + " has unknown check kind " + check.kind);
      }
    }
  }
  assert.ok(exercises.length >= 10);
});

test("every lab has a lesson with concept bullets, a prediction and mapped exercises", () => {
  assert.deepEqual(Object.keys(lessons).sort(), [...toolNames].sort());
  for (const name of toolNames) {
    const lesson = lessons[name];
    assert.ok(lesson, name + " lesson");
    assert.ok(
      Array.isArray(lesson.explain) &&
        lesson.explain.length >= 3 &&
        lesson.explain.length <= 5,
      name + " explain bullets",
    );
    assert.ok(
      lesson.explain.every(
        (line) => typeof line === "string" && line.length > 20,
      ),
    );
    assert.ok(typeof lesson.predict === "string" && lesson.predict.length > 20);
    assert.ok(Array.isArray(lesson.exercises));
    for (const id of lesson.exercises)
      assert.ok(exerciseById(id), `${name} maps to unknown exercise ${id}`);
  }
  for (const exercise of exercises)
    assert.ok(
      lessons[exercise.lab].exercises.includes(exercise.id),
      `${exercise.id} is linked from ${exercise.lab}`,
    );
  const list = listExercises();
  assert.deepEqual(
    list.find((exercise) => exercise.id === "close-every-path").inspectLabs,
    [],
  );
  assert.deepEqual(
    list.find((exercise) => exercise.id === "snapshot-layout").inspectLabs,
    ["java_bytecode", "java_layout"],
  );
  assert.ok(
    list
      .find((exercise) => exercise.id === "sum-without-boxing")
      .inspectLabs.includes("java_bytecode"),
  );
});

test("public listing never exposes tests, solutions or explanations", () => {
  const list = listExercises();
  assert.equal(list.length, exercises.length);
  const serialized = JSON.stringify(list);
  for (const forbidden of [
    "PointHiddenTests",
    "VaultHiddenTests",
    "HiddenTests",
    "Solution & explanation",
  ])
    assert.equal(serialized.includes(forbidden), false, forbidden);
  const allowed = new Set([
    "id",
    "title",
    "topic",
    "lab",
    "difficulty",
    "statement",
    "examples",
    "starter",
    "hints",
    "hasHidden",
    "checks",
    "inspectLabs",
  ]);
  for (const item of list)
    for (const key of Object.keys(item))
      assert.ok(allowed.has(key), "unexpected public field " + key);
  const revealed = revealExercise("string-comparison");
  assert.match(revealed.solution, /Objects\.equals/);
  assert.ok(revealed.explanation.length > 40);
  assert.throws(() => revealExercise("nope"), /Unknown exercise/);
  assert.equal(exerciseById("nope"), null);
});

test("practice code policy blocks packages, unsafe APIs and System.exit", () => {
  for (const exercise of exercises) {
    assert.equal(validatePracticeCode(exercise.starter), exercise.starter);
    assert.equal(validatePracticeCode(exercise.solution), exercise.solution);
  }
  assert.throws(
    () => validatePracticeCode("package demo;\nclass A {}"),
    /package declaration/,
  );
  assert.throws(
    () => validatePracticeCode("import java.io.File;\nclass A {}"),
    /cannot import java\.io\.File/,
  );
  assert.throws(
    () => validatePracticeCode("import org.example.Thing;\nclass A {}"),
    /Only JDK imports/,
  );
  assert.throws(
    () =>
      validatePracticeCode("class A { int f() { System.exit(0); return 1; } }"),
    /System\.exit is not allowed/,
  );
  assert.throws(
    () =>
      validatePracticeCode(
        "class A { int f() { return Runtime.getRuntime().availableProcessors(); } }",
      ),
    /not available in runtime labs/,
  );
  assert.throws(() => validatePracticeCode("   "), /Supply 1 to 12000/);
  assert.throws(() => validatePracticeCode("int x = 1;"), /top-level class/);
  // Comments and strings do not trigger the policy.
  assert.doesNotThrow(() =>
    validatePracticeCode(
      '// System.exit(0)\nclass A { String s = "Runtime"; }',
    ),
  );
});

test("parseCheckOutput reads rows, failures and the END marker", () => {
  const stdout = [
    'jl-check {"status":"pass","label":"first"}',
    "noise from user code",
    'jl-check {"status":"fail","label":"second","expected":"true","actual":"false"}',
    'jl-check {"status":"fail","label":"third","expected":"IllegalStateException","actual":"no exception"}',
    "jl-check END",
  ].join("\n");
  const parsed = parseCheckOutput(stdout);
  assert.equal(parsed.done, true);
  assert.equal(parsed.output, "noise from user code");
  assert.deepEqual(parsed.rows, [
    { label: "first", status: "pass" },
    { label: "second", status: "fail", expected: "true", actual: "false" },
    {
      label: "third",
      status: "fail",
      expected: "IllegalStateException",
      actual: "no exception",
    },
  ]);
  assert.equal(
    parseCheckOutput('jl-check {"status":"pass","label":"x"}').done,
    false,
  );
});

test("progress store: versioned, atomic-ish and refuses newer formats", async () => {
  const dir = await mkdtemp(join(tmpdir(), "java-lab-progress-"));
  try {
    assert.deepEqual(await loadProgress(dir), emptyProgress());
    let progress = emptyProgress();
    progress = applyMark(progress, {
      id: "string-comparison",
      action: "result",
      passed: false,
      status: "failed",
    });
    progress = applyMark(progress, {
      id: "string-comparison",
      action: "hint",
      count: 2,
    });
    progress = applyMark(progress, {
      id: "string-comparison",
      action: "hint",
      count: 1,
    });
    progress = applyMark(progress, {
      id: "string-comparison",
      action: "reveal",
    });
    progress = applyMark(progress, {
      id: "string-comparison",
      action: "result",
      passed: true,
      status: "passed",
    });
    assert.deepEqual(
      {
        solved: progress.exercises["string-comparison"].solved,
        attempts: progress.exercises["string-comparison"].attempts,
        hintsUsed: progress.exercises["string-comparison"].hintsUsed,
        solutionViewed: progress.exercises["string-comparison"].solutionViewed,
        lastStatus: progress.exercises["string-comparison"].lastStatus,
      },
      {
        solved: true,
        attempts: 2,
        hintsUsed: 2,
        solutionViewed: true,
        lastStatus: "passed",
      },
    );
    assert.throws(
      () => applyMark(progress, { id: "x", action: "nope" }),
      /Unknown practice/,
    );
    assert.throws(
      () => applyMark(progress, { action: "result" }),
      /Missing exercise id/,
    );
    await saveProgress(dir, progress);
    assert.deepEqual(await loadProgress(dir), progress);

    // A newer version is read-only: loading returns writable false and saves refuse.
    await writeFile(
      join(dir, "practice-progress.json"),
      JSON.stringify({ version: PROGRESS_VERSION + 1, exercises: {} }),
    );
    const newer = await loadProgress(dir);
    assert.equal(newer.writable, false);
    assert.throws(
      () => applyMark(newer, { id: "x", action: "reveal" }),
      /newer version/,
    );
    await assert.rejects(saveProgress(dir, newer), /newer version/);

    // Corrupt files start fresh instead of crashing.
    await writeFile(join(dir, "practice-progress.json"), "{not json");
    assert.deepEqual(await loadProgress(dir), emptyProgress());
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("markPractice validates ids and persists", async () => {
  const dir = await mkdtemp(join(tmpdir(), "java-lab-mark-"));
  try {
    await assert.rejects(
      markPractice(dir, { id: "nope", action: "reveal" }),
      /Unknown exercise/,
    );
    const marked = await markPractice(dir, {
      id: "generic-swap",
      action: "result",
      passed: true,
      status: "passed",
    });
    assert.equal(marked.exercises["generic-swap"].solved, true);
    const reloaded = await practiceProgress(dir);
    assert.equal(reloaded.exercises["generic-swap"].attempts, 1);
    assert.match(
      await readFile(join(dir, "practice-progress.json"), "utf8"),
      /generic-swap/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test(
  "every model solution passes sample tests, hidden checks and bytecode checks",
  runtimeTest,
  async () => {
    for (const exercise of exercises) {
      const result = await run(exercise, exercise.solution, { hidden: true });
      const summary = JSON.stringify({
        status: result.status,
        message: result.message,
        suites: result.suites?.map((suite) => ({
          kind: suite.kind,
          error: suite.error,
          rows: suite.rows.filter((row) => row.status === "fail"),
        })),
        checks: result.checks,
      });
      assert.equal(result.status, "passed", exercise.id + ": " + summary);
      assert.equal(result.failed, 0, exercise.id);
      assert.equal(result.hiddenRun, true, exercise.id);
      assert.ok(
        result.suites.length === 2,
        exercise.id + " runs visible + hidden",
      );
      assert.ok(
        result.suites.every((suite) => suite.complete),
        exercise.id,
      );
      assert.ok(
        (result.checks ?? []).every((check) => check.pass),
        exercise.id + " bytecode checks",
      );
    }
  },
);

test(
  "every starter fails the exercise it is meant to fix",
  runtimeTest,
  async () => {
    for (const exercise of exercises) {
      const visible = await run(exercise, exercise.starter);
      assert.notEqual(
        visible.status,
        "compile_error",
        exercise.id + " starter must compile",
      );
      if (exercise.id === "thread-safe-counter") {
        // The buggy counter is correct single-threaded; only hidden checks expose it.
        assert.equal(visible.status, "passed", exercise.id + " visible");
        const hidden = await run(exercise, exercise.starter, { hidden: true });
        assert.notEqual(hidden.status, "passed", exercise.id + " hidden");
        continue;
      }
      assert.notEqual(
        visible.status,
        "passed",
        exercise.id + " starter must not pass",
      );
    }
  },
);

test(
  "hidden checks catch an int accumulator that passes every sample test",
  runtimeTest,
  async () => {
    const exercise = exerciseById("sum-without-boxing");
    const intTotal = `import java.util.List;

class Sums {
    static long sum(List<Integer> values) {
        int total = 0;
        for (Integer value : values) {
            total += value;
        }
        return total;
    }
}
`;
    const visible = await run(exercise, intTotal);
    assert.equal(visible.status, "passed");
    assert.equal(visible.hiddenRun, false);
    const submitted = await run(exercise, intTotal, { hidden: true });
    assert.equal(submitted.status, "failed");
    const hidden = submitted.suites.find((suite) => suite.kind === "hidden");
    assert.ok(
      hidden.rows.some(
        (row) => row.status === "fail" && row.label.includes("overflow"),
      ),
    );
  },
);

test(
  "layout check measures HotSpot instance size with JOL",
  runtimeTest,
  async () => {
    const exercise = exerciseById("snapshot-layout");
    const starter = await run(exercise, exercise.starter);
    assert.equal(starter.status, "failed");
    assert.ok(starter.suites[0].rows.every((row) => row.status === "pass"));
    const failing = starter.checks.find(
      (check) => check.kind === "layout-max-size",
    );
    assert.equal(failing.pass, false);
    assert.match(failing.detail, /40 bytes/);
    const solution = await run(exercise, exercise.solution, { hidden: true });
    assert.equal(solution.status, "passed");
    const passing = solution.checks.find(
      (check) => check.kind === "layout-max-size",
    );
    assert.equal(passing.pass, true);
    assert.match(passing.detail, /24 bytes/);
  },
);

test(
  "bytecode check rejects boxed sums while tests still pass",
  runtimeTest,
  async () => {
    const exercise = exerciseById("sum-without-boxing");
    const result = await run(exercise, exercise.starter, { hidden: false });
    assert.equal(result.status, "failed");
    const check = result.checks.find(
      (item) => item.kind === "bytecode-not-contains",
    );
    assert.equal(check.pass, false);
    assert.match(check.detail, /Long\.valueOf/);
    assert.ok(result.suites[0].rows.every((row) => row.status === "pass"));
  },
);

test(
  "compile errors are structured; policy errors and missing approval throw",
  runtimeTest,
  async () => {
    const exercise = exerciseById("equals-contract");
    const broken = await run(exercise, "class Point { int x = ; } ");
    assert.equal(broken.status, "compile_error");
    assert.match(broken.message, /error:/);
    assert.match(broken.compiler, /^javac /);

    await assert.rejects(
      run(exercise, "class Point { int f() { System.exit(0); return 1; } }"),
      /System\.exit is not allowed/,
    );
    await assert.rejects(
      verifyExercise(exercise, exercise.solution, { approve: undefined }),
      /Run cancelled/,
    );
  },
);

test(
  "verifyPractice requires confirmed true and defaults hidden to false",
  runtimeTest,
  async () => {
    const exercise = exerciseById("generic-swap");
    const result = await verifyPractice({
      exerciseId: exercise.id,
      code: exercise.solution,
      confirmed: true,
    });
    assert.equal(result.status, "passed");
    assert.equal(result.hiddenRun, false);
    assert.equal(result.suites.length, 1);
    await assert.rejects(
      verifyPractice({ exerciseId: exercise.id, code: exercise.solution }),
      /Run cancelled/,
    );
    await assert.rejects(
      verifyPractice({
        exerciseId: "nope",
        code: exercise.solution,
        confirmed: true,
      }),
      /Unknown exercise/,
    );
  },
);
