import { mkdir, readdir, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { compileJava, cleanEnv, exec, scrub, withJdk } from "./jdk.js";
import { runRestricted } from "./sandbox.js";
import { sourceFileName, topLevelTypes } from "./javasource.js";
import { validatePracticeCode } from "./policy.js";
import { pluginAssets } from "./assets.js";

/**
 * Plain-Java test helper compiled next to the learner's solution and test class.
 * It prints one `jl-check {...}` JSON line per assertion and `jl-check END` when
 * finish() runs. No JUnit, no dependencies, author-controlled labels.
 */
export const CHECK_SOURCE = String.raw`import java.lang.reflect.Array;

final class Check {
    private Check() {}

    interface Body { void run() throws Throwable; }
    interface Supplier { Object get() throws Throwable; }

    static void eq(String label, Object expected, Object actual) {
        if (deepEquals(expected, actual)) {
            print("pass", label, null, null, null);
        } else {
            print("fail", label, render(expected), render(actual), null);
        }
    }

    static void call(String label, Object expected, Supplier actual) {
        Object value;
        try {
            value = actual.get();
        } catch (Throwable error) {
            print("fail", label, render(expected), null, "threw " + describe(error));
            return;
        }
        eq(label, expected, value);
    }

    static void ok(String label, boolean condition) {
        if (condition) print("pass", label, null, null, null);
        else print("fail", label, "true", "false", null);
    }

    static void close(String label, double expected, double actual, double epsilon) {
        boolean same = Double.isNaN(expected)
                ? Double.isNaN(actual)
                : Math.abs(expected - actual) <= epsilon;
        if (same) print("pass", label, null, null, null);
        else print("fail", label, render(expected), render(actual), null);
    }

    static void run(String label, Body body) {
        try {
            body.run();
            print("pass", label, null, null, null);
        } catch (Throwable error) {
            print("fail", label, null, null, "threw " + describe(error));
        }
    }

    static void throwsType(String label, Class<? extends Throwable> expected, Body body) {
        try {
            body.run();
            print("fail", label, expected.getSimpleName(), "no exception", null);
        } catch (Throwable error) {
            if (expected.isInstance(error)) {
                print("pass", label, null, null, null);
            } else {
                print("fail", label, expected.getSimpleName(),
                        error.getClass().getSimpleName(), "threw " + describe(error));
            }
        }
    }

    static void finish() {
        System.out.println("jl-check END");
    }

    private static boolean deepEquals(Object expected, Object actual) {
        if (expected == actual) return true;
        if (expected == null || actual == null) return false;
        if (expected instanceof Double && actual instanceof Double) {
            double a = (Double) expected;
            double b = (Double) actual;
            return (Double.isNaN(a) && Double.isNaN(b)) || a == b;
        }
        if (expected instanceof Float && actual instanceof Float) {
            float a = (Float) expected;
            float b = (Float) actual;
            return (Float.isNaN(a) && Float.isNaN(b)) || a == b;
        }
        if (expected.getClass().isArray() && actual.getClass().isArray()) {
            int length = Array.getLength(expected);
            if (length != Array.getLength(actual)) return false;
            for (int i = 0; i < length; i++) {
                if (!deepEquals(Array.get(expected, i), Array.get(actual, i))) return false;
            }
            return true;
        }
        return expected.equals(actual);
    }

    private static String render(Object value) {
        if (value == null) return "null";
        if (value.getClass().isArray()) {
            StringBuilder out = new StringBuilder("[");
            int length = Array.getLength(value);
            for (int i = 0; i < length; i++) {
                if (i > 0) out.append(", ");
                out.append(render(Array.get(value, i)));
            }
            return out.append("]").toString();
        }
        if (value instanceof String) return "\"" + value + "\"";
        if (value instanceof Character) return "'" + value + "'";
        return String.valueOf(value);
    }

    private static String describe(Throwable error) {
        String message = error.getMessage();
        return error.getClass().getName()
                + (message == null || message.isEmpty() ? "" : ": " + message);
    }

    private static void print(String status, String label, String expected, String actual, String message) {
        StringBuilder out = new StringBuilder("jl-check {\"status\":");
        out.append(json(status)).append(",\"label\":").append(json(label));
        if (expected != null) out.append(",\"expected\":").append(json(expected));
        if (actual != null) out.append(",\"actual\":").append(json(actual));
        if (message != null) out.append(",\"message\":").append(json(message));
        out.append('}');
        System.out.println(out);
    }

    private static String json(String value) {
        if (value == null) return "null";
        StringBuilder out = new StringBuilder("\"");
        for (char c : value.toCharArray()) {
            switch (c) {
                case '"' -> out.append("\\\"");
                case '\\' -> out.append("\\\\");
                case '\n' -> out.append("\\n");
                case '\r' -> out.append("\\r");
                case '\t' -> out.append("\\t");
                default -> {
                    if (c < 0x20) out.append(String.format("\\u%04x", (int) c));
                    else out.append(c);
                }
            }
        }
        return out.append('"').toString();
    }
}
`;

const SUITE_LIMITS = {
  timeoutMs: 4000,
  maxOutputBytes: 65536,
};

function rowFrom(payload) {
  const row = {
    label: String(payload.label ?? "check"),
    status: payload.status === "pass" ? "pass" : "fail",
  };
  if (row.status === "fail") {
    if (typeof payload.expected === "string") row.expected = payload.expected;
    if (typeof payload.actual === "string") row.actual = payload.actual;
    if (typeof payload.message === "string") row.message = payload.message;
  }
  return row;
}

/** Parse the `jl-check` lines a test helper prints. */
export function parseCheckOutput(stdout) {
  const rows = [];
  const other = [];
  let done = false;
  for (const line of String(stdout ?? "").split(/\r?\n/)) {
    if (!line.startsWith("jl-check ")) {
      if (line.trim()) other.push(line);
      continue;
    }
    const payload = line.slice("jl-check ".length);
    if (payload === "END") {
      done = true;
      continue;
    }
    try {
      const parsed = JSON.parse(payload);
      if (parsed && typeof parsed === "object") rows.push(rowFrom(parsed));
      else other.push(line);
    } catch {
      other.push(line);
    }
  }
  return { rows, done, output: other.join("\n") };
}

async function runSuite(state, classes, kind, testName, signal) {
  const { jdk, dir } = state;
  const title = kind === "hidden" ? "Hidden checks" : "Sample tests";
  try {
    const run = await runRestricted(jdk, dir, {
      readPaths: [classes],
      args: [
        "-Xmx128m",
        "-Dfile.encoding=UTF-8",
        "-Duser.language=en",
        "-Duser.country=US",
        "-cp",
        classes,
        testName,
      ],
      signal,
      timeoutMs: SUITE_LIMITS.timeoutMs,
      maxOutputBytes: SUITE_LIMITS.maxOutputBytes,
      timeoutMessage:
        "Tests exceeded 4 seconds. Look for an infinite loop, a deadlock or runaway recursion.",
      overflowMessage:
        "Test output limit exceeded. Remove debug printing from your solution and try again.",
    });
    const stdout = scrub(run.stdout, { dir, jdk });
    const stderr = scrub(run.stderr, { dir, jdk });
    const parsed = parseCheckOutput(stdout);
    let error = "";
    if (run.code !== 0)
      error =
        stderr || "The test program stopped with exit code " + run.code + ".";
    else if (!parsed.done)
      error =
        "The test program ended before all checks ran. Did your code call System.exit?";
    return {
      kind,
      title,
      rows: parsed.rows,
      complete: parsed.done && run.code === 0,
      error: error || undefined,
      output: parsed.output || undefined,
      stderr: stderr || undefined,
    };
  } catch (error) {
    if (signal?.aborted) throw error;
    return {
      kind,
      title,
      rows: [],
      complete: false,
      error: error.message,
    };
  }
}

async function bytecodeFor(state, classes, userTypes, signal) {
  const { jdk, dir } = state;
  const files = await readdir(classes, { recursive: true });
  const names = files
    .map((file) => file.split("\\").join("/"))
    .filter((file) => file.endsWith(".class"))
    .map((file) => file.slice(0, -".class".length).split("/").join("."))
    .filter((name) =>
      userTypes.some((type) => name === type || name.startsWith(type + "$")),
    );
  let bytecode = "";
  for (const name of names) {
    const disassembled = await exec(
      jdk.javap,
      ["-p", "-c", "-classpath", classes, name],
      {
        cwd: dir,
        env: cleanEnv(dir),
        signal,
        timeoutMs: 15000,
        maxOutputBytes: 2 * 1024 * 1024,
      },
    );
    if (disassembled.code === 0) bytecode += "\n" + disassembled.stdout;
  }
  return bytecode;
}

async function layoutSizeCheck(state, classes, check, signal) {
  const { jdk, dir } = state;
  try {
    const assets = pluginAssets();
    const classpath = [assets.jol, assets.jar, classes].join(delimiter);
    const run = await runRestricted(jdk, dir, {
      readPaths: [assets.jol, assets.jar, classes],
      args: [
        "-XX:+UseCompressedOops",
        "-XX:+UseCompressedClassPointers",
        "-Xmx128m",
        "-cp",
        classpath,
        "javalab.JolProbe",
        check.className,
      ],
      signal,
      timeoutMs: 8000,
      maxOutputBytes: 128 * 1024,
      timeoutMessage: "Layout check exceeded 8 seconds and was stopped.",
    });
    const size = Number(
      /Instance size:\s+(\d+)\s+bytes/.exec(run.stdout || "")?.[1] ?? 0,
    );
    if (run.code !== 0 || !size) {
      const detail = scrub((run.stderr || "") + "\n" + (run.stdout || ""), {
        dir,
        jdk,
      });
      return {
        kind: check.kind,
        label: check.label,
        pass: false,
        detail:
          `Could not inspect the layout of ${check.className}. ` +
          detail.slice(0, 500),
      };
    }
    const pass = size <= check.limit;
    return {
      kind: check.kind,
      label: check.label,
      pass,
      detail: pass
        ? `Instance size is ${size} bytes.`
        : `Instance size is ${size} bytes; the budget is at most ${check.limit} bytes.`,
    };
  } catch (error) {
    if (signal?.aborted) throw error;
    return {
      kind: check.kind,
      label: check.label,
      pass: false,
      detail: error.message,
    };
  }
}

/**
 * Static checks run after compilation: bytecode patterns via javap on learner
 * classes only, and HotSpot instance-size budgets via JOL in the sandbox.
 */
async function runStaticChecks(state, classes, userTypes, checks, signal) {
  if (!checks?.length) return [];
  let bytecode = null;
  const results = [];
  for (const check of checks) {
    if (check.kind === "bytecode-not-contains") {
      if (bytecode === null)
        bytecode = await bytecodeFor(state, classes, userTypes, signal);
      const found = (check.patterns ?? []).find((pattern) =>
        bytecode.includes(pattern),
      );
      results.push({
        kind: check.kind,
        label: check.label,
        pass: !found,
        detail: found
          ? (check.message || "Unexpected bytecode found.") + " (" + found + ")"
          : "",
      });
    } else if (check.kind === "layout-max-size") {
      results.push(await layoutSizeCheck(state, classes, check, signal));
    }
  }
  return results;
}

/**
 * Compile a learner's exercise code with the injected Check helper and the
 * visible (and optionally hidden) test class, then run the tests in the OS
 * sandbox. Returns a structured result; policy violations throw.
 */
export async function verifyExercise(exercise, rawCode, options = {}) {
  const { hidden = false, signal, approve } = options;
  const code = validatePracticeCode(rawCode);
  if (!approve || !(await approve({ exerciseId: exercise.id, code })))
    throw new Error("Run cancelled. No program was executed.");
  signal?.throwIfAborted();
  return withJdk(signal, async (state) => {
    const { jdk, dir } = state;
    const base = {
      tool: "java_practice",
      exerciseId: exercise.id,
      compiler: jdk.compiler,
      javaVersion: jdk.version,
    };
    const srcDir = join(dir, "src");
    await mkdir(srcDir, { recursive: true });
    const files = [];
    const add = async (name, source) => {
      const file = join(srcDir, name);
      await writeFile(file, source, "utf8");
      files.push(file);
    };
    await add("Check.java", CHECK_SOURCE);
    for (const helper of exercise.helpers ?? [])
      await add(helper.name, helper.code);
    await add(sourceFileName(code, "Solution"), code);
    await add(exercise.visible.name + ".java", exercise.visible.code);
    const wantHidden = hidden === true && Boolean(exercise.hidden);
    if (wantHidden)
      await add(exercise.hidden.name + ".java", exercise.hidden.code);

    let compiled;
    try {
      compiled = await compileJava(state, files, { signal, args: ["-g"] });
    } catch (error) {
      return { ...base, status: "compile_error", message: error.message };
    }

    const userTypes = topLevelTypes(code).map((type) => type.name);
    const suites = [
      await runSuite(
        state,
        compiled.classes,
        "visible",
        exercise.visible.name,
        signal,
      ),
    ];
    if (wantHidden && !suites[0].error)
      suites.push(
        await runSuite(
          state,
          compiled.classes,
          "hidden",
          exercise.hidden.name,
          signal,
        ),
      );
    const checks = await runStaticChecks(
      state,
      compiled.classes,
      userTypes,
      exercise.checks,
      signal,
    );

    const rows = suites.flatMap((suite) => suite.rows);
    const passed = rows.filter((row) => row.status === "pass").length;
    const failed = rows.filter((row) => row.status === "fail").length;
    const checksFailed = checks.some((check) => !check.pass);
    const suiteError = suites.some((suite) => suite.error);
    let status;
    if (suiteError) status = "runtime_error";
    else if (failed || checksFailed) status = "failed";
    else if (!suites.every((suite) => suite.complete)) status = "runtime_error";
    else status = "passed";
    return {
      ...base,
      status,
      hiddenRun: wantHidden,
      suites,
      checks,
      passed,
      failed,
      total: passed + failed,
    };
  });
}
