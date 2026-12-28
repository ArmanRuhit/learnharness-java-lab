import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { analyze } from "../src/analyze.js";
import { setPluginDirectory } from "../src/assets.js";
import { compileJava, detectJdk, withJdk } from "../src/jdk.js";
import { sandboxKind, runRestricted } from "../src/sandbox.js";
import { tools } from "../src/shared.js";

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
const compileTest = jdkAvailable
  ? {}
  : { skip: "JDK 21+ unavailable: " + jdkReason };
const runtimeTest = !jdkAvailable
  ? compileTest
  : !sandboxAvailable
    ? { skip: "No runtime sandbox (bwrap/sandbox-exec) on this platform" }
    : {};

const request = (tool, overrides = {}) => ({
  tool,
  code: tools[tool].sample,
  record: "Sample",
  ...overrides,
});
const run = (tool, overrides, approve = () => true) =>
  analyze(request(tool, overrides), undefined, approve);

test(
  "bytecode: Java 21 uses invokedynamic, Java 8 uses StringBuilder",
  compileTest,
  async () => {
    const modern = await run("java_bytecode");
    assert.equal(modern.outputs.length, 1);
    const [output] = modern.outputs;
    assert.equal(output.name, "BytecodeSample");
    assert.equal(output.major, 65);
    assert.equal(output.javaRelease, 21);
    assert.match(output.javap, /invokedynamic .*makeConcatWithConstants/);
    assert.match(output.javap, /lambda\$task\$0/);
    assert.match(output.javap, /checkcast .*java\/lang\/Integer/);
    assert.match(output.javap, /iconst_5/);

    const legacy = await run("java_bytecode", { release: "8" });
    assert.equal(legacy.outputs[0].major, 52);
    assert.equal(legacy.outputs[0].javaRelease, 8);
    assert.match(legacy.outputs[0].javap, /java\/lang\/StringBuilder/);
    assert.doesNotMatch(legacy.outputs[0].javap, /makeConcatWithConstants/);
  },
);

test(
  "bytecode: compile errors are reported, not swallowed",
  compileTest,
  async () => {
    await assert.rejects(
      run("java_bytecode", {
        code: "class Broken { static int f() { return missing; } }",
      }),
      /cannot find symbol/,
    );
  },
);

test(
  "layout: field offsets, padding and compressed-pointer modes",
  compileTest,
  async () => {
    const modern = await run("java_layout");
    const fields = Object.fromEntries(
      modern.entries
        .filter((entry) => entry.kind === "field")
        .map((entry) => [entry.member, entry]),
    );
    assert.deepEqual(
      Object.fromEntries(
        Object.entries(fields).map(([name, field]) => [
          name,
          [field.offset, field.size],
        ]),
      ),
      {
        id: [12, 4],
        value: [16, 8],
        tag: [24, 2],
        flag: [26, 1],
        name: [28, 4],
      },
    );
    assert.equal(modern.size, 32);
    assert.equal(modern.internalLoss, 1);
    assert.equal(modern.externalLoss, 0);
    assert.deepEqual(
      modern.entries
        .filter((entry) => entry.kind === "header")
        .map((entry) => entry.size),
      [8, 4],
    );

    const noOops = await run("java_layout", { compressedOops: false });
    assert.equal(noOops.size, 40);
    assert.equal(
      noOops.entries.find((entry) => entry.member === "name").size,
      8,
    );

    const noKlass = await run("java_layout", {
      compressedClassPointers: false,
    });
    assert.equal(noKlass.size, 40);
    assert.equal(
      noKlass.entries
        .filter((entry) => entry.kind === "header")
        .reduce((sum, e) => sum + e.size, 0),
      16,
    );
  },
);

test("layout: static initializers are not executed", compileTest, async () => {
  const code = `class Boom {
    static { if (true) throw new RuntimeException("static init ran"); }
    int value;
}`;
  const result = await run("java_layout", { code, record: "Boom" });
  assert.equal(result.size, 16);
  assert.match(result.raw, /Boom object internals/);
});

test(
  "types: resolved types, erased types, overloads and var inference",
  compileTest,
  async () => {
    const result = await run("java_types");
    const rows = result.rows;
    const vars = rows.filter((row) => row.kind === "var");
    assert.deepEqual(
      vars.map((row) => [row.name, row.type]),
      [
        ["total", "double"],
        ["names", "java.util.List<java.lang.String>"],
      ],
    );
    const max = rows.find((row) => row.name === "Math.max(1, 2)");
    assert.equal(max.type, "int");
    assert.equal(max.symbol, "java.lang.Math.max(int, int)");
    const list = rows.find((row) => row.name === "names");
    assert.equal(list.erased, "java.util.List");
    assert.equal(list.type, "java.util.List<java.lang.String>");
    const get = rows.find((row) => row.name === "names.get(0)");
    assert.equal(get.symbol, "java.util.List.get(int)");
    assert.equal(get.type, "java.lang.String");
  },
);

test(
  "types: constants, literal values and compile errors",
  compileTest,
  async () => {
    const result = await run("java_types", {
      code: `class Probe {
    void inspect() {
        int answer = 42;
        JAVA_LAB("hi");
        JAVA_LAB(answer);
        JAVA_LAB(Math.abs(-3L));
    }
}`,
    });
    const byName = Object.fromEntries(
      result.rows.map((row) => [row.name, row]),
    );
    assert.equal(byName['"hi"'].constant, "hi");
    assert.equal(byName["answer"].type, "int");
    assert.equal(byName["answer"].symbol, "local_variable answer");
    assert.equal(byName["Math.abs(-3L)"].symbol, "java.lang.Math.abs(long)");

    await assert.rejects(
      run("java_types", {
        code: "class Probe { void f() { JAVA_LAB(missing); } }",
      }),
      /cannot find symbol/,
    );
    await assert.rejects(
      run("java_types", { code: "class Probe { void f() { int x = 1; } }" }),
      /at least one JAVA_LAB/,
    );
  },
);

test(
  "exceptions: parses the helpful NPE message, frame and stdout",
  runtimeTest,
  async () => {
    const result = await run("java_exceptions");
    assert.equal(result.status, "exception");
    assert.equal(result.exitCode, 1);
    assert.equal(result.stdout, "first: 3");
    assert.equal(result.exception.simpleType, "NullPointerException");
    assert.match(result.exception.message, /because "users\[1\]" is null/);
    assert.deepEqual(
      result.exception.frames.map((frame) => [
        frame.method,
        frame.file,
        frame.line,
      ]),
      [["ExceptionsSample.main", "ExceptionsSample.java", 8]],
    );
  },
);

test(
  "exceptions: a normal program reports ok; unapproved runs never execute",
  runtimeTest,
  async () => {
    const ok = await run("java_exceptions", {
      code: 'class Fine { public static void main(String[] args) { System.out.println("fine"); } }',
    });
    assert.equal(ok.status, "ok");
    assert.equal(ok.exception, null);
    assert.equal(ok.stdout, "fine");
    assert.equal(ok.stderr, "");

    await assert.rejects(
      analyze(request("java_exceptions"), undefined, undefined),
      /Run cancelled. No program was executed\./,
    );
    await assert.rejects(
      analyze(request("java_exceptions"), undefined, () => false),
      /Run cancelled/,
    );
  },
);

test(
  "resources: closes in reverse order, records failures and suppressed exceptions",
  runtimeTest,
  async () => {
    const simple = await run("java_resources");
    assert.equal(simple.status, "ok");
    assert.deepEqual(
      simple.events.map((event) => `${event.op}:${event.label}`),
      ["open:a", "open:b", "close:b", "close:a"],
    );
    assert.equal(simple.stdout, "inside try");

    const failing = await run("java_resources", {
      code: `class Nested {
    static void body() { throw new RuntimeException("body failed"); }
    public static void main(String[] args) {
        try (Trace a = new Trace("a", true); Trace b = new Trace("b")) {
            try (Trace c = new Trace("c", true)) {
                body();
            }
        }
    }
}`,
    });
    assert.equal(failing.status, "exception");
    assert.equal(failing.exception.simpleType, "RuntimeException");
    assert.equal(failing.exception.message, "body failed");
    assert.deepEqual(
      failing.exception.suppressed.map((node) => node.message),
      ["close failed: c", "close failed: a"],
    );
    assert.deepEqual(
      failing.events.map((event) => `${event.op}:${event.label}`),
      ["open:a", "open:b", "open:c", "close:c", "close:b", "close:a"],
    );
    assert.equal(failing.exception.suppressed[0].frames[0].file, "Trace.java");
  },
);

test(
  "benchmark: JMH reports scores and iterations for both methods",
  runtimeTest,
  async () => {
    const result = await run("java_benchmark");
    assert.equal(result.series.length, 2);
    for (const series of result.series) {
      assert.ok(
        Number.isFinite(series.score) && series.score > 0,
        series.name + " score",
      );
      assert.equal(series.iterations.length, 3);
      assert.ok(series.iterations.every((value) => value > 0));
    }
    assert.ok(result.jmhVersion.startsWith("1."));
    assert.match(result.raw, /Bench\.benchA\s+avgt/);
  },
);

test(
  "sandbox: runtime code cannot read host files or open sockets",
  runtimeTest,
  async () => {
    const code = `import java.nio.file.Files;
import java.nio.file.Path;
import java.net.Socket;

public class Probe {
    public static void main(String[] args) {
        try {
            System.out.println("FILE:" + Files.readString(Path.of("/etc/hostname")));
        } catch (Throwable error) {
            System.out.println("file blocked: " + error.getClass().getSimpleName());
        }
        try (Socket socket = new Socket("127.0.0.1", 1)) {
            System.out.println("NET:connected");
        } catch (Throwable error) {
            System.out.println("net blocked: " + error.getClass().getSimpleName());
        }
    }
}`;
    await withJdk(undefined, async (state) => {
      const srcDir = join(state.dir, "src");
      await mkdir(srcDir, { recursive: true });
      const file = join(srcDir, "Probe.java");
      await writeFile(file, code, "utf8");
      const { classes } = await compileJava(state, [file], {});
      const result = await runRestricted(state.jdk, state.dir, {
        readPaths: [classes],
        args: ["-cp", classes, "Probe"],
        timeoutMs: 8000,
        maxOutputBytes: 65536,
      });
      assert.equal(result.code, 0, result.stderr);
      assert.match(result.stdout, /file blocked: /);
      assert.match(result.stdout, /net blocked: /);
      assert.doesNotMatch(result.stdout, /^FILE:/m);
      assert.doesNotMatch(result.stdout, /NET:connected/);
    });
  },
);
