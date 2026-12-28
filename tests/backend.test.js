import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tools, toolNames } from "../src/shared.js";
import { detectJdk } from "../src/jdk.js";
import { sandboxKind } from "../src/sandbox.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = resolve(root, "dist");
const require = createRequire(import.meta.url);
const backend = require(join(dist, "backend.cjs"));

let jdkAvailable = true;
let jdkReason = "";
try {
  await detectJdk();
} catch (error) {
  jdkAvailable = false;
  jdkReason = error.message;
}

function fakeContext(directory, dataDirectory) {
  const handlers = new Map();
  const registered = [];
  const instructions = [];
  const problemTypes = [];
  const emitted = [];
  let hook = null;
  const ctx = {
    directory,
    dataDirectory,
    signal: new AbortController().signal,
    handle(name, fn) {
      handlers.set(name, fn);
    },
    events: {
      emit(topic, data) {
        emitted.push({ topic, data });
        hook?.(topic, data);
      },
    },
    registerInstructions(entry) {
      instructions.push(entry);
      return () => {
        const index = instructions.indexOf(entry);
        if (index >= 0) instructions.splice(index, 1);
      };
    },
    registerProblemType(definition) {
      problemTypes.push(definition);
      return () => {
        const index = problemTypes.indexOf(definition);
        if (index >= 0) problemTypes.splice(index, 1);
      };
    },
    registerTools(entry) {
      registered.push(...entry.create());
    },
  };
  return {
    ctx,
    handlers,
    registered,
    instructions,
    problemTypes,
    emitted,
    onEmit(fn) {
      hook = fn;
    },
  };
}

test("bundled backend registers every tool, handles and instructions", () => {
  const { ctx, handlers, registered, instructions } = fakeContext(dist);
  backend.activate(ctx);
  assert.deepEqual(
    registered.map((tool) => tool.name),
    toolNames,
  );
  for (const name of toolNames) {
    const tool = registered.find((item) => item.name === name);
    assert.equal(tool.label, "Java Lab · " + tools[name].label);
    assert.equal(tool.parameters.type, "object");
    assert.equal(tool.parameters.additionalProperties, false);
    assert.ok(tool.description.length > 30);
    assert.deepEqual(tool.parameters.required, [
      "code",
      ...(name === "java_layout" ? ["record"] : []),
    ]);
  }
  const layout = registered.find((tool) => tool.name === "java_layout");
  assert.deepEqual(layout.parameters.properties.release, undefined);
  assert.equal(layout.parameters.properties.compressedOops.type, "boolean");
  assert.ok(handlers.has("analyze"));
  assert.ok(handlers.has("run"));
  assert.ok(handlers.has("decision"));
  assert.ok(handlers.has("info"));
  assert.deepEqual(instructions[0].agents, ["teacher", "practice"]);
  assert.match(instructions[0].text, /learner approval/);
});

test("backend registers the java_coding problem type and practice instructions", () => {
  const { ctx, problemTypes, instructions } = fakeContext(dist);
  const cleanup = backend.activate(ctx);
  assert.equal(problemTypes.length, 1);
  const type = problemTypes[0];
  assert.equal(type.id, "java_coding");
  assert.equal(type.label, "Java coding problem");
  assert.equal(type.contractVersion, 1);
  assert.equal(type.tool.toolName, "java_coding");
  assert.ok(type.tool.description.length > 40);
  assert.equal(type.problemSchema.type, "object");
  assert.equal(type.problemSchema.additionalProperties, false);
  assert.deepEqual(type.problemSchema.required, [
    "title",
    "starter",
    "visible",
  ]);
  assert.equal(type.submissionSchema.type, "string");
  assert.equal(type.submissionSchema.maxLength, 12000);
  assert.equal(typeof type.validateProblem, "function");
  assert.equal(typeof type.processSubmission, "function");
  assert.deepEqual(
    JSON.parse(JSON.stringify(type.problemSchema)),
    type.problemSchema,
  );
  assert.equal(instructions.length, 2);
  assert.deepEqual(instructions[1].agents, ["practice"]);
  assert.match(instructions[1].text, /Check\.eq/);
  assert.match(instructions[1].text, /conclude/);
  assert.equal(typeof cleanup, "function");
  cleanup();
  assert.equal(problemTypes.length, 0);
  assert.equal(instructions.length, 0);
});

test(
  "info reports the local JDK and sandbox",
  { skip: jdkAvailable ? false : jdkReason },
  async () => {
    const { ctx, handlers } = fakeContext(dist);
    backend.activate(ctx);
    const info = await handlers.get("info")();
    assert.equal(info.available, true);
    assert.ok(info.major >= 21);
    assert.match(info.compiler, /^javac /);
    assert.ok(["bwrap", "sandbox-exec", null].includes(info.sandbox));
  },
);

test(
  "tool execute returns content and details, stripping raw output",
  { skip: jdkAvailable ? false : jdkReason },
  async () => {
    const { ctx, registered } = fakeContext(dist);
    backend.activate(ctx);
    const tool = registered.find((item) => item.name === "java_layout");
    const result = await tool.execute(
      "call-1",
      { code: tools.java_layout.sample, record: "Sample" },
      undefined,
    );
    assert.equal(result.details.tool, "java_layout");
    assert.equal(result.details.record, "Sample");
    assert.equal(result.content[0].type, "text");
    const summary = JSON.parse(result.content[0].text);
    assert.equal(summary.record, "Sample");
    assert.equal(summary.raw, undefined); // raw JOL text stays in details only
    assert.equal(summary.tool, "java_layout");
  },
);

test(
  "runtime tool asks for learner approval through review events",
  { skip: jdkAvailable ? false : jdkReason },
  async () => {
    const { ctx, handlers, registered, emitted, onEmit } = fakeContext(dist);
    backend.activate(ctx);
    const tool = registered.find((item) => item.name === "java_exceptions");

    onEmit((topic, data) => {
      if (topic === "review") {
        assert.equal(data.input.tool, "java_exceptions");
        assert.match(data.input.code, /class ExceptionsSample/);
        queueMicrotask(() => {
          assert.equal(
            handlers.get("decision")({ id: data.id, allowed: true }),
            true,
          );
        });
      }
    });
    const result = await tool.execute(
      "call-2",
      { code: tools.java_exceptions.sample },
      undefined,
    );
    assert.equal(result.details.status, "exception");
    assert.equal(result.details.exception.simpleType, "NullPointerException");
    assert.ok(emitted.some((event) => event.topic === "review"));
    assert.ok(emitted.some((event) => event.topic === "review-ended"));
    // A second decision for the same id is rejected as already settled.
    assert.equal(
      handlers.get("decision")({ id: "missing", allowed: true }),
      false,
    );

    onEmit((topic, data) => {
      if (topic === "review")
        queueMicrotask(() =>
          handlers.get("decision")({ id: data.id, allowed: false }),
        );
    });
    await assert.rejects(
      tool.execute("call-3", { code: tools.java_exceptions.sample }, undefined),
      /Run cancelled. No program was executed\./,
    );
  },
);

test(
  "confirmed sidebar runs bypass the review queue but unconfirmed runs do not",
  { skip: jdkAvailable ? false : jdkReason },
  async () => {
    const { ctx, handlers, emitted } = fakeContext(dist);
    backend.activate(ctx);
    const details = await handlers.get("run")({
      tool: "java_exceptions",
      code: 'class Fine { public static void main(String[] args) { System.out.println("fine"); } }',
      confirmed: true,
    });
    assert.equal(details.status, "ok");
    assert.equal(details.stdout, "fine");
    assert.equal(emitted.length, 0); // no review events for the direct sidebar path
    await assert.rejects(
      handlers.get("run")({
        tool: "java_exceptions",
        code: "class Fine { public static void main(String[] args) {} }",
      }),
      /Run cancelled/,
    );
  },
);

test(
  "practice handles work through the bundled backend",
  {
    skip: !jdkAvailable
      ? jdkReason
      : !sandboxKind()
        ? "No runtime sandbox on this platform"
        : false,
  },
  async () => {
    const dataDirectory = await mkdtemp(join(tmpdir(), "java-lab-practice-"));
    try {
      const { ctx, handlers } = fakeContext(dist, dataDirectory);
      backend.activate(ctx);
      for (const name of [
        "practiceList",
        "practiceReveal",
        "practiceProgress",
        "practiceMark",
        "practiceVerify",
      ])
        assert.ok(handlers.has(name), name);

      const list = await handlers.get("practiceList")();
      assert.ok(Array.isArray(list) && list.length >= 8);
      assert.equal(JSON.stringify(list).includes("HiddenTests"), false);
      assert.equal(typeof list[0].hints?.[0], "string");

      const revealed = await handlers.get("practiceReveal")({
        id: "string-comparison",
      });
      assert.match(revealed.solution, /Objects\.equals/);
      assert.ok(revealed.explanation.length > 40);

      const before = await handlers.get("practiceProgress")();
      assert.deepEqual(before.exercises, {});
      const marked = await handlers.get("practiceMark")({
        id: "string-comparison",
        action: "result",
        passed: true,
        status: "passed",
      });
      assert.equal(marked.exercises["string-comparison"].solved, true);
      const after = await handlers.get("practiceProgress")();
      assert.equal(after.exercises["string-comparison"].attempts, 1);

      const verified = await handlers.get("practiceVerify")({
        exerciseId: "string-comparison",
        code: revealed.solution,
        hidden: true,
        confirmed: true,
      });
      assert.equal(verified.status, "passed");
      assert.equal(verified.hiddenRun, true);
      assert.equal(verified.suites.length, 2);

      await assert.rejects(
        handlers.get("practiceVerify")({
          exerciseId: "string-comparison",
          code: revealed.solution,
          hidden: false,
        }),
        /Run cancelled/,
      );
    } finally {
      await rm(dataDirectory, { recursive: true, force: true });
    }
  },
);
