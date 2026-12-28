import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { analyze } from "../src/analyze.js";
import { tools, toolNames } from "../src/shared.js";
import { listExercises, revealExercise } from "../src/practice.js";
import { applyMark } from "../src/progress.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fixtures = {};
for (const name of toolNames)
  fixtures[name] = JSON.parse(
    await readFile(join(root, "tests", "fixtures", name + ".json"), "utf8"),
  );

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.Node = dom.window.Node;
globalThis.Option = dom.window.Option;
globalThis.HTMLElement = dom.window.HTMLElement;

const { activate } = await import("../src/frontend.js");

const flush = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(check, label = "condition", timeout = 15000) {
  const started = Date.now();
  for (;;) {
    const value = check();
    if (value) return value;
    if (Date.now() - started > timeout)
      throw Error("Timed out waiting for " + label);
    await flush(15);
  }
}

function findButton(rootNode, text) {
  return [...rootNode.querySelectorAll("button")].find((button) =>
    button.textContent.trim().includes(text),
  );
}

function createHarness() {
  const view = {};
  const renderers = {};
  const problemRenderers = {};
  let settingsFn = null;
  let notification = null;
  let openedView = null;
  let progressState = {};
  const calls = [];
  const dialogs = [];
  const actions = [];
  const placements = [];
  const ctx = {
    signal: new AbortController().signal,
    onNotification(handler) {
      notification = handler;
    },
    registerView(registration) {
      Object.assign(view, registration);
    },
    registerAction(action) {
      actions.push(action);
    },
    placeAction(placement) {
      placements.push(placement);
    },
    registerToolRenderer(renderer) {
      renderers[renderer.toolName] = renderer;
    },
    registerProblemRenderer(renderer) {
      problemRenderers[renderer.id] = renderer;
      return () => {
        if (problemRenderers[renderer.id] === renderer)
          delete problemRenderers[renderer.id];
      };
    },
    registerSettings(fn) {
      settingsFn = fn;
    },
    app: {
      openView(id) {
        openedView = id;
      },
    },
    ui: {
      openDialog(options, { signal } = {}) {
        const host = document.createElement("div");
        document.body.append(host);
        const body = document.createElement("div");
        host.append(body);
        let cleanup = null;
        let closed = false;
        const handle = {
          dispose() {
            if (closed) return;
            closed = true;
            cleanup?.();
            host.remove();
          },
        };
        cleanup = options.content(body);
        if (signal) {
          if (signal.aborted) {
            closed = true;
            options.onClose?.();
          } else {
            signal.addEventListener(
              "abort",
              () => {
                if (closed) return;
                closed = true;
                cleanup?.();
                host.remove();
                options.onClose?.();
              },
              { once: true },
            );
          }
        }
        dialogs.push({ options, host, handle });
        return handle;
      },
    },
    async call(name, payload) {
      calls.push({ name, payload });
      if (name === "info")
        return {
          available: true,
          version: "21.0.11",
          major: 21,
          compiler: "javac 21.0.11",
          platform: "linux",
          sandbox: "bwrap",
        };
      if (name === "analyze" || name === "run") {
        if (payload.tool === "java_threads" || payload.tool === "java_cache")
          return analyze(payload, undefined, () => true);
        return fixtures[payload.tool];
      }
      if (name === "decision") return true;
      if (name === "practiceList") return listExercises();
      if (name === "practiceReveal") return revealExercise(payload.id);
      if (name === "practiceProgress")
        return { version: 1, writable: true, exercises: progressState };
      if (name === "practiceMark") {
        const next = applyMark(
          { version: 1, writable: true, exercises: progressState },
          payload,
        );
        progressState = next.exercises;
        return next;
      }
      if (name === "practiceVerify") {
        if (payload.code.includes("CompileError"))
          return {
            tool: "java_practice",
            exerciseId: payload.exerciseId,
            status: "compile_error",
            message: "cannot find symbol",
          };
        if (!payload.code.includes("Objects.equals"))
          return {
            tool: "java_practice",
            exerciseId: payload.exerciseId,
            status: "failed",
            passed: 1,
            failed: 1,
            total: 2,
            checks: [],
            hiddenRun: false,
            suites: [
              {
                kind: "visible",
                title: "Sample tests",
                complete: true,
                rows: [
                  {
                    label: "new String vs literal",
                    status: "fail",
                    expected: "true",
                    actual: "false",
                  },
                  { label: "different text", status: "pass" },
                ],
              },
            ],
          };
        const suites = [
          {
            kind: "visible",
            title: "Sample tests",
            complete: true,
            rows: [{ label: "all visible", status: "pass" }],
          },
        ];
        if (payload.hidden === true)
          suites.push({
            kind: "hidden",
            title: "Hidden checks",
            complete: true,
            rows: [{ label: "runtime-built text", status: "pass" }],
          });
        return {
          tool: "java_practice",
          exerciseId: payload.exerciseId,
          status: "passed",
          hiddenRun: payload.hidden === true,
          passed: suites.length,
          failed: 0,
          total: suites.length,
          checks: [],
          suites,
        };
      }
      throw Error("unexpected handle " + name);
    },
  };
  return {
    ctx,
    view,
    renderers,
    problemRenderers,
    actions,
    placements,
    calls,
    dialogs,
    getSettings: () => settingsFn,
    getNotification: () => notification,
    openedView: () => openedView,
  };
}

test("activation registers sidebar view, action, placement, renderers and settings", () => {
  const harness = createHarness();
  activate(harness.ctx);
  assert.equal(harness.view.id, "lab");
  assert.equal(harness.view.name, "Java Lab");
  assert.equal(harness.actions[0].id, "open-lab");
  assert.equal(harness.placements[0].location, "sidebar");
  assert.deepEqual(
    Object.keys(harness.renderers).sort(),
    [...toolNames].sort(),
  );
  assert.equal(harness.problemRenderers.java_coding.id, "java_coding");
  assert.equal(typeof harness.getSettings(), "function");
  harness.actions[0].run();
  assert.equal(harness.openedView(), "lab");
});

test("every result renderer handles its lab output and removes cleanly", () => {
  const harness = createHarness();
  activate(harness.ctx);
  const expectations = {
    java_bytecode: ["BytecodeSample", "invokedynamic", "Java 21", "major 65"],
    java_layout: [
      "Sample",
      "Instance size",
      "compressed oops",
      "padding gap",
      "Sample.value",
    ],
    java_types: [
      "Math.max(int, int)",
      "Erased",
      "var",
      "java.util.List<String>",
    ],
    java_exceptions: [
      "NullPointerException",
      "users[1]",
      "ExceptionsSample.java:8",
      "first: 3",
    ],
    java_resources: ["Resource lifecycle", "close #2", "#1", "inside try"],
    java_benchmark: [
      "JMH benchmark",
      "a(x)",
      "b(x)",
      "ns/op",
      "Measurement iterations",
    ],
    java_threads: [
      "Serial schedule",
      "Round-robin schedule",
      "Step through a schedule",
      "Run T1",
    ],
    java_cache: ["hit rate", "address 0", "Hit", "Miss", "Evicted"],
  };
  for (const name of toolNames) {
    const container = document.createElement("div");
    const cleanup = harness.renderers[name].mount(container, {
      state: "output-available",
      input: { code: tools[name].sample },
      output: fixtures[name],
    });
    const text = container.textContent;
    for (const expected of expectations[name])
      assert.ok(
        text.includes(expected),
        `${name} should render ${JSON.stringify(expected)}`,
      );
    assert.ok(container.querySelector(".jl-app"), name + " root");
    cleanup();
    assert.equal(container.childNodes.length, 0, name + " cleanup");
  }
  // Error and pending states
  const container = document.createElement("div");
  const cleanup = harness.renderers.java_bytecode.mount(container, {
    state: "output-error",
    input: { code: "class A {}" },
    errorText: "Compilation failed for test",
  });
  assert.match(container.textContent, /Compilation failed for test/);
  cleanup();
  const pending = document.createElement("div");
  harness.renderers.java_exceptions.mount(pending, {
    state: "input-available",
    input: { code: "class A { public static void main(String[] a) {} }" },
  });
  assert.match(pending.textContent, /Waiting for review or execution/);
});

test("threads renderer supports manual stepping, undo and reset", async () => {
  const harness = createHarness();
  activate(harness.ctx);
  const container = document.createElement("div");
  document.body.append(container);
  const cleanup = harness.renderers.java_threads.mount(container, {
    state: "output-available",
    input: { code: tools.java_threads.sample },
    output: fixtures.java_threads,
  });
  assert.match(container.textContent, /step 0/);
  findButton(container, "Run T1").click();
  assert.match(container.textContent, /step 1/);
  assert.match(container.textContent, /counter = 0/);
  findButton(container, "Run T2").click();
  assert.match(container.textContent, /step 2/);
  findButton(container, "Run T1").click();
  findButton(container, "Run T2").click();
  // T1 store writes 1, then T2 store writes 1: classic lost update.
  await waitFor(() => /step 4/.test(container.textContent), "step 4");
  assert.match(container.textContent, /counter = 1/);
  findButton(container, "Undo").click();
  assert.match(container.textContent, /step 3/);
  findButton(container, "Reset").click();
  assert.match(container.textContent, /step 0/);
  assert.match(container.textContent, /counter = 0/);
  cleanup();
  container.remove();
});

test("sidebar view switches labs, simulates threads and cache, and resets drafts", async () => {
  const harness = createHarness();
  activate(harness.ctx);
  const container = document.createElement("div");
  document.body.append(container);
  const controller = new AbortController();
  const unmount = harness.view.mount(container, controller.signal);

  const tabs = [...container.querySelectorAll(".jl-tab")];
  assert.deepEqual(
    tabs.map((tab) => tab.textContent.trim()),
    [
      "Bytecode",
      "Object layout",
      "Types",
      "Exceptions",
      "Resources",
      "Benchmark",
      "Threads",
      "Cache",
      "Exercises",
    ],
  );
  const headerStatus = container.querySelector(".jl-status");
  await waitFor(
    () => /javac 21\.0\.11/.test(headerStatus.textContent),
    "JDK status",
  );
  assert.equal(tabs[0].getAttribute("aria-pressed"), "true");

  // Threads (simulation, local backend, no JDK needed)
  tabs.find((tab) => tab.textContent.trim() === "Threads").click();
  const editor = container.querySelector("textarea.jl-code");
  assert.equal(editor.value, tools.java_threads.sample);
  assert.match(
    container.querySelector(".jl-hint").textContent,
    /One line per thread/,
  );
  assert.equal(container.querySelector(".jl-challenge").hidden, false);
  findButton(container, "Simulate").click();
  await waitFor(
    () =>
      container
        .querySelector(".jl-results")
        ?.textContent.includes("Serial schedule"),
    "threads result",
  );
  assert.match(
    container.querySelector(".jl-results").textContent,
    /counter = 1/,
  );
  findButton(container, "Simulate").click();
  await waitFor(
    () => container.querySelectorAll(".jl-results .jl-card").length > 0,
    "threads result again",
  );
  findButton(container, "Run T1").click();
  assert.match(container.querySelector(".jl-results").textContent, /step 1/);

  // Cache
  tabs.find((tab) => tab.textContent.trim() === "Cache").click();
  assert.equal(
    container.querySelector("textarea.jl-code").value,
    tools.java_cache.sample,
  );
  const controls = [...container.querySelectorAll(".jl-controls select")].map(
    (select) => select.getAttribute("aria-label"),
  );
  assert.deepEqual(controls, ["Line bytes", "Sets", "Ways"]);
  findButton(container, "Simulate").click();
  await waitFor(
    () =>
      container.querySelector(".jl-results")?.textContent.includes("hit rate"),
    "cache result",
  );
  assert.match(
    container.querySelector(".jl-results").textContent,
    /1 hits · 6 misses/,
  );

  // Draft changes invalidate the result; reset restores the sample.
  const cacheEditor = container.querySelector("textarea.jl-code");
  cacheEditor.value = "0 16 0 16";
  cacheEditor.dispatchEvent(new dom.window.Event("input"));
  assert.equal(container.querySelector(".jl-results").textContent, "");
  assert.equal(container.querySelector(".jl-challenge").hidden, true);
  container.querySelector("button.jl-reset").click();
  assert.equal(
    container.querySelector("textarea.jl-code").value,
    tools.java_cache.sample,
  );
  assert.equal(container.querySelector(".jl-challenge").hidden, false);

  unmount();
  assert.equal(container.childNodes.length, 0);
  controller.abort();
  container.remove();
});

test("runtime lab opens a review dialog; Run once confirms, Cancel does not execute", async () => {
  const harness = createHarness();
  activate(harness.ctx);
  const container = document.createElement("div");
  document.body.append(container);
  const unmount = harness.view.mount(container, new AbortController().signal);

  findButton(container, "Exceptions").click();
  findButton(container, "Review & run").click();
  await waitFor(() => harness.dialogs.length === 1, "review dialog");
  const dialog = harness.dialogs[0];
  assert.match(dialog.options.title, /Review Java · Exceptions/);
  assert.match(dialog.host.textContent, /Run only code you trust/);
  assert.match(dialog.host.textContent, /users\[1\]\.name\(\)/); // exact source shown
  assert.equal(dialog.host.isConnected, true);

  findButton(dialog.host, "Run once").click();
  await waitFor(
    () =>
      container
        .querySelector(".jl-results")
        ?.textContent.includes("NullPointerException"),
    "exception result",
  );
  assert.equal(dialog.host.isConnected, false);
  const runs = harness.calls.filter((call) => call.name === "run");
  assert.equal(runs.length, 1);
  assert.equal(runs[0].payload.confirmed, true);
  assert.equal(runs[0].payload.tool, "java_exceptions");
  assert.match(
    container.querySelector(".jl-results").textContent,
    /ExceptionsSample\.java:8/,
  );
  const submit = container.querySelector(".jl-controls button.jl-primary");
  assert.equal(submit.disabled, false);

  // Cancel path
  findButton(container, "Review & run").click();
  await waitFor(() => harness.dialogs.length === 2, "second review dialog");
  findButton(harness.dialogs[1].host, "Cancel").click();
  await flush(30);
  assert.equal(harness.calls.filter((call) => call.name === "run").length, 1);
  assert.equal(harness.dialogs[1].host.isConnected, false);
  assert.equal(submit.disabled, false);

  unmount();
  container.remove();
});

test("agent review events use the same dialog and answer the decision handle", async () => {
  const harness = createHarness();
  activate(harness.ctx);
  const notification = harness.getNotification();
  assert.equal(typeof notification, "function");

  const first = notification({
    topic: "review",
    data: {
      id: "review-1",
      input: { tool: "java_resources", code: tools.java_resources.sample },
    },
  });
  await waitFor(() => harness.dialogs.length === 1, "agent review dialog");
  assert.match(harness.dialogs[0].options.title, /Review Java · Resources/);
  assert.match(harness.dialogs[0].host.textContent, /try \(Trace a/);
  findButton(harness.dialogs[0].host, "Run once").click();
  await first;
  const decision = harness.calls.find((call) => call.name === "decision");
  assert.deepEqual(decision.payload, { id: "review-1", allowed: true });

  // A review-ended event aborts a dialog that is still open.
  const second = notification({
    topic: "review",
    data: {
      id: "review-2",
      input: { tool: "java_benchmark", code: tools.java_benchmark.sample },
    },
  });
  await waitFor(
    () => harness.dialogs.length === 2,
    "second agent review dialog",
  );
  await notification({ topic: "review-ended", data: { id: "review-2" } });
  await second;
  assert.equal(harness.dialogs[1].host.isConnected, false);
  const decisions = harness.calls.filter((call) => call.name === "decision");
  assert.equal(decisions.length, 1); // aborted dialog never answers decision
});

test("settings view reports the detected JDK and sandbox", async () => {
  const harness = createHarness();
  activate(harness.ctx);
  const container = document.createElement("div");
  document.body.append(container);
  const cleanup = harness.getSettings()(container);
  await waitFor(
    () => container.textContent.includes("Detected javac 21.0.11"),
    "settings status",
  );
  assert.match(container.textContent, /runtime sandbox: bwrap/);
  assert.match(container.textContent, /JDK 21 or newer/);
  cleanup();
  assert.equal(container.childNodes.length, 0);
});

test("practice area: load, run samples, hints, submit, solution and progress", async () => {
  const harness = createHarness();
  activate(harness.ctx);
  const container = document.createElement("div");
  document.body.append(container);
  const controller = new AbortController();
  const unmount = harness.view.mount(container, controller.signal);

  findButton(container, "Exercises").click();
  await waitFor(
    () =>
      container.querySelectorAll(".jl-ex-item").length ===
      listExercises().length,
    "exercise list",
  );
  const exercises = listExercises();
  assert.equal(container.querySelectorAll(".jl-ex-item").length, 10);

  const first = exercises[0];
  const detail = () => container.querySelector(".jl-ex-detail");
  assert.equal(detail().querySelector("textarea.jl-code").value, first.starter);
  assert.match(detail().textContent, /Make Point a value type/);
  assert.match(
    detail().querySelector(".jl-statement").textContent,
    /equals and hashCode/,
  );

  // Run sample tests on the starter: fails, call is confirmed and not hidden.
  findButton(detail(), "Run sample tests").click();
  await waitFor(
    () => container.querySelector(".jl-practice-result"),
    "starter result",
  );
  let verify = harness.calls
    .filter((call) => call.name === "practiceVerify")
    .at(-1);
  assert.equal(verify.payload.exerciseId, "equals-contract");
  assert.equal(verify.payload.hidden, false);
  assert.equal(verify.payload.confirmed, true);
  assert.equal(verify.payload.code, first.starter);
  assert.match(
    container.querySelector(".jl-practice-result").textContent,
    /Not yet/,
  );
  assert.match(
    container.querySelector(".jl-practice-result").textContent,
    /FAIL/,
  );
  assert.match(
    container.querySelector(".jl-practice-result").textContent,
    /expected true got false/,
  );
  assert.equal(
    harness.calls.filter(
      (call) =>
        call.name === "practiceMark" && call.payload.action === "result",
    ).length,
    1,
  );

  // Hints reveal one at a time and are recorded.
  findButton(detail(), "Show hint 1 of 3").click();
  assert.match(detail().textContent, /Show hint 2 of 3/);
  assert.equal(detail().querySelectorAll(".jl-ex-hint").length, 1);
  const hintMark = harness.calls.find(
    (call) => call.name === "practiceMark" && call.payload.action === "hint",
  );
  assert.deepEqual(hintMark.payload, {
    id: "equals-contract",
    action: "hint",
    count: 1,
  });

  // Select the string exercise; starter fails; the fixed code passes Submit.
  const stringEx = exercises.find(
    (exercise) => exercise.id === "string-comparison",
  );
  [...container.querySelectorAll(".jl-ex-item")]
    .find((item) => item.textContent.includes("Fix the text comparison"))
    .click();
  assert.equal(
    detail().querySelector("textarea.jl-code").value,
    stringEx.starter,
  );
  findButton(detail(), "Submit").click();
  await waitFor(
    () =>
      /FAIL/.test(
        container.querySelector(".jl-practice-result")?.textContent ?? "",
      ),
    "starter submit fails",
  );
  const editor = detail().querySelector("textarea.jl-code");
  editor.value = `import java.util.Objects;

class Names {
    static boolean same(String first, String second) {
        return Objects.equals(first, second);
    }
}
`;
  editor.dispatchEvent(new dom.window.Event("input"));
  findButton(detail(), "Submit").click();
  await waitFor(
    () =>
      /All checks passed/.test(
        container.querySelector(".jl-practice-result")?.textContent ?? "",
      ),
    "solution submit passes",
  );
  verify = harness.calls
    .filter((call) => call.name === "practiceVerify")
    .at(-1);
  assert.equal(verify.payload.exerciseId, "string-comparison");
  assert.equal(verify.payload.hidden, true);
  assert.equal(verify.payload.confirmed, true);
  assert.match(
    container.querySelector(".jl-practice-result").textContent,
    /Hidden checks/,
  );
  assert.match(detail().textContent, /solved/);
  const solvedItem = [...container.querySelectorAll(".jl-ex-item")].find(
    (item) => item.textContent.includes("Fix the text comparison"),
  );
  assert.ok(solvedItem.querySelector(".jl-ex-badge-solved"));

  // Reveal the solution and explanation.
  findButton(detail(), "Show solution & explanation").click();
  await waitFor(
    () =>
      /Objects\.equals/.test(
        container.querySelector(".jl-ex-solution")?.textContent ?? "",
      ),
    "solution revealed",
  );
  assert.match(
    container.querySelector(".jl-ex-solution").textContent,
    /Solution & explanation/,
  );
  const reveal = harness.calls.find((call) => call.name === "practiceReveal");
  assert.deepEqual(reveal.payload, { id: "string-comparison" });

  // Switching tabs keeps draft, result and revealed solution.
  findButton(container, "Types").click();
  findButton(container, "Exercises").click();
  assert.match(
    container.querySelector(".jl-practice-result")?.textContent ?? "",
    /All checks passed/,
  );
  assert.match(
    detail().querySelector("textarea.jl-code").value,
    /Objects\.equals/,
  );
  assert.ok(container.querySelector(".jl-ex-solution"));

  // E5: after solving, inspect buttons open the learner's code in a lab.
  const inspect = container.querySelector(".jl-ex-inspect");
  assert.ok(inspect, "inspect card appears after solving");
  assert.match(inspect.textContent, /Inspect your solution/);
  assert.ok(findButton(inspect, "Open in Bytecode"));
  assert.ok(findButton(inspect, "Open in Object layout"));
  findButton(inspect, "Open in Bytecode").click();
  assert.equal(
    findButton(container, "Bytecode").getAttribute("aria-pressed"),
    "true",
  );
  assert.match(
    container.querySelector("textarea.jl-code").value,
    /Objects\.equals/,
  );
  assert.equal(container.querySelector(".jl-results").textContent, "");
  assert.ok(container.querySelector(".jl-lesson"), "bytecode lesson visible");
  findButton(container, "Exercises").click();
  assert.match(
    container.querySelector(".jl-practice-result")?.textContent ?? "",
    /All checks passed/,
  );
  assert.match(
    detail().querySelector("textarea.jl-code").value,
    /Objects\.equals/,
  );

  // Reset restores the starter and clears the result.
  detail().querySelector("button.jl-reset").click();
  assert.equal(
    detail().querySelector("textarea.jl-code").value,
    stringEx.starter,
  );
  assert.equal(container.querySelector(".jl-practice-result"), null);

  unmount();
  controller.abort();
  container.remove();
});

test("E3: lesson card shows concept, prediction input and working Now try links", async () => {
  const harness = createHarness();
  activate(harness.ctx);
  const container = document.createElement("div");
  document.body.append(container);
  const controller = new AbortController();
  const unmount = harness.view.mount(container, controller.signal);

  await waitFor(
    () =>
      [...container.querySelectorAll(".jl-now-try")].some((item) =>
        item.textContent.includes("Now try: Sum without boxing in the loop"),
      ),
    "bytecode Now try label",
  );
  const lesson = container.querySelector(".jl-lesson");
  assert.ok(lesson);
  assert.equal(lesson.open, true);
  assert.match(
    lesson.querySelector(".jl-lesson-summary").textContent,
    /Concept/,
  );
  assert.equal(lesson.querySelectorAll(".jl-lesson-list li").length, 5);
  assert.match(
    lesson.querySelector(".jl-lesson-list").textContent,
    /invokedynamic/,
  );
  assert.match(
    lesson.querySelector(".jl-predict-question").textContent,
    /Before pressing Analyze/,
  );

  // Prediction text and the collapsible state stay with the draft when switching tabs.
  const predict = lesson.querySelector(".jl-predict-input");
  predict.value = "two invokedynamic instructions";
  predict.dispatchEvent(new dom.window.Event("input"));
  findButton(container, "Types").click();
  assert.equal(
    container.querySelector(".jl-predict-input").value,
    "",
    "other labs have their own prediction draft",
  );
  findButton(container, "Bytecode").click();
  assert.equal(
    container.querySelector(".jl-predict-input").value,
    "two invokedynamic instructions",
  );

  // Now try from Types opens the matching exercise.
  findButton(container, "Types").click();
  const nowTry = [...container.querySelectorAll(".jl-now-try")];
  const typesNowTry = nowTry.find((item) =>
    item.textContent.includes("Now try: Make Point a value type"),
  );
  assert.ok(typesNowTry, "Types lesson links to equals-contract");
  assert.ok(
    nowTry.some((item) =>
      item.textContent.includes(
        "Now try: Write a generic swap that returns a copy",
      ),
    ),
  );
  typesNowTry.click();
  await waitFor(
    () =>
      /Make Point a value type/.test(
        container.querySelector(".jl-ex-detail")?.textContent ?? "",
      ),
    "exercise opened from lesson",
  );
  assert.equal(
    findButton(container, "Exercises").getAttribute("aria-pressed"),
    "true",
  );
  assert.equal(
    container.querySelector(".jl-ex-detail textarea.jl-code").value,
    listExercises().find((exercise) => exercise.id === "equals-contract")
      .starter,
  );

  // Benchmark has no exercise yet and falls back to browsing practice.
  findButton(container, "Benchmark").click();
  const browse = findButton(
    container.querySelector(".jl-lesson"),
    "Browse practice exercises",
  );
  assert.ok(browse);
  browse.click();
  await waitFor(
    () => container.querySelector(".jl-ex-detail"),
    "practice opened from Benchmark",
  );

  unmount();
  controller.abort();
  container.remove();
});

test("practice compile errors render a readable card and a fresh exercise can be picked", async () => {
  const harness = createHarness();
  activate(harness.ctx);
  const container = document.createElement("div");
  document.body.append(container);
  const unmount = harness.view.mount(container, new AbortController().signal);
  findButton(container, "Exercises").click();
  await waitFor(
    () =>
      container.querySelectorAll(".jl-ex-item").length ===
      listExercises().length,
    "exercise list",
  );
  const detail = () => container.querySelector(".jl-ex-detail");
  const editor = detail().querySelector("textarea.jl-code");
  editor.value = "class CompileError { int x = ; }";
  editor.dispatchEvent(new dom.window.Event("input"));
  findButton(detail(), "Run sample tests").click();
  await waitFor(
    () =>
      /Compilation failed/.test(
        container.querySelector(".jl-practice-result")?.textContent ?? "",
      ),
    "compile error card",
  );
  assert.match(
    container.querySelector(".jl-practice-result").textContent,
    /cannot find symbol/,
  );
  assert.match(
    container.querySelector(".jl-practice-result .jl-error").textContent,
    /cannot find symbol/,
  );
  unmount();
  container.remove();
});

const codingPayload = {
  title: "Add two integers",
  starter:
    "class Solution {\n    static int add(int a, int b) {\n        return 0;\n    }\n}",
  visible: {
    name: "VisibleTest",
    code: 'class VisibleTest { public static void main(String[] a) { Check.eq("x", 5, Solution.add(2, 3)); Check.finish(); } }',
  },
  hidden: {
    name: "HiddenTest",
    code: 'class HiddenTest { public static void main(String[] a) { Check.eq("x", 5, Solution.add(2, 3)); Check.finish(); } }',
  },
  hints: ["Try adding the two parameters."],
  constraints: ["Keep static int add(int a, int b)."],
  checks: [
    {
      kind: "bytecode-not-contains",
      label: "No boxing",
      patterns: ["java/lang/Integer"],
    },
  ],
};

function codingContext(extra = {}) {
  return {
    chatId: "chat-1",
    problemId: "problem-1",
    contractVersion: 1,
    input: {
      statement: "Implement Solution.add.",
      mode: "composition",
      modelSolution:
        "class Solution { static int add(int a, int b) { return a + b; } }",
      payload: codingPayload,
    },
    signal: new AbortController().signal,
    ...extra,
  };
}

test("E4: java_coding editor publishes drafts, inserts newlines and respects abort", () => {
  const harness = createHarness();
  const cleanupActivation = activate(harness.ctx);
  const renderer = harness.problemRenderers.java_coding;
  assert.equal(renderer.id, "java_coding");
  assert.deepEqual(renderer.supportedContractVersions, [1]);
  assert.equal(typeof renderer.mountSubmissionEditor, "function");
  assert.equal(typeof renderer.mountSubmitted, "function");
  assert.equal(typeof renderer.formatProcessingBadge, "function");

  const container = document.createElement("div");
  document.body.append(container);
  const changes = [];
  const controller = new AbortController();
  const handle = renderer.mountSubmissionEditor(container, {
    ...codingContext({ signal: controller.signal }),
    active: true,
    submission: { status: "empty" },
    onChange: (next) => changes.push(next),
  });
  assert.ok(container.querySelector(".jl-app.jl-coding-dock"));
  assert.equal(container.querySelector(".jl-coding-title"), null);
  assert.match(container.textContent, /Keep static int add/);
  assert.match(
    container.querySelector(".jl-coding-hints").textContent,
    /Try adding/,
  );
  const textarea = container.querySelector("textarea.jl-code");
  assert.ok(textarea);
  assert.equal(textarea.value, codingPayload.starter);
  assert.equal(textarea.getAttribute("aria-label"), "Java solution");
  assert.equal(textarea.maxLength, 12000);
  assert.deepEqual(changes.at(-1), {
    status: "ready",
    value: codingPayload.starter,
  });

  textarea.value = "   \n";
  textarea.dispatchEvent(new dom.window.Event("input"));
  assert.deepEqual(changes.at(-1), { status: "unready", value: "   \n" });

  const draft =
    "class Solution {\n    static int add(int a, int b) { return a + b; }\n}";
  textarea.value = draft;
  textarea.dispatchEvent(new dom.window.Event("input"));
  assert.deepEqual(changes.at(-1), { status: "ready", value: draft });

  textarea.value = "ab";
  textarea.setSelectionRange(1, 1);
  assert.equal(handle.handleKeyDown("Enter"), "handled");
  assert.equal(textarea.value, "a\nb");
  assert.deepEqual(changes.at(-1), { status: "ready", value: "a\nb" });
  assert.equal(handle.handleKeyDown("Shift+Enter"), "handled");
  assert.equal(textarea.value, "a\n\nb");
  assert.equal(handle.handleKeyDown("Tab"), "pass");
  assert.equal(handle.handleKeyDown("Escape"), "pass");

  handle.update({ submission: { status: "empty" }, active: false });
  assert.equal(textarea.readOnly, true);
  assert.equal(textarea.value, "a\n\nb");
  const beforeInactiveInput = changes.length;
  textarea.dispatchEvent(new dom.window.Event("input"));
  assert.equal(changes.length, beforeInactiveInput);
  assert.equal(handle.handleKeyDown("Enter"), "pass");
  handle.update({
    submission: { status: "ready", value: "class Solution { int x; }" },
    active: true,
  });
  assert.equal(textarea.readOnly, false);
  assert.equal(textarea.value, "class Solution { int x; }");
  handle.focus();
  assert.equal(document.activeElement, textarea);

  handle.dispose();
  assert.equal(container.querySelector(".jl-coding-dock"), null);
  const beforeDisposedInput = changes.length;
  textarea.dispatchEvent(new dom.window.Event("input"));
  assert.equal(changes.length, beforeDisposedInput);
  assert.equal(handle.handleKeyDown("Enter"), "pass");
  handle.dispose(); // idempotent

  // Existing draft value wins over starter; abort removes the editor.
  const second = document.createElement("div");
  document.body.append(second);
  const secondChanges = [];
  const secondController = new AbortController();
  const secondHandle = renderer.mountSubmissionEditor(second, {
    ...codingContext({ signal: secondController.signal }),
    active: true,
    submission: { status: "ready", value: "class Solution {}" },
    onChange: (next) => secondChanges.push(next),
  });
  const secondTextarea = second.querySelector("textarea.jl-code");
  assert.equal(secondTextarea.value, "class Solution {}");
  assert.deepEqual(secondChanges.at(-1), {
    status: "ready",
    value: "class Solution {}",
  });
  secondController.abort();
  assert.equal(second.querySelector(".jl-coding-dock"), null);
  const afterAbort = secondChanges.length;
  secondTextarea.dispatchEvent(new dom.window.Event("input"));
  assert.equal(secondChanges.length, afterAbort);
  secondHandle.dispose();
  second.remove();

  // A pre-aborted signal renders nothing and publishes nothing.
  const third = document.createElement("div");
  document.body.append(third);
  const aborted = new AbortController();
  aborted.abort();
  const thirdChanges = [];
  const thirdHandle = renderer.mountSubmissionEditor(third, {
    ...codingContext({ signal: aborted.signal }),
    active: true,
    submission: { status: "empty" },
    onChange: (next) => thirdChanges.push(next),
  });
  assert.equal(third.querySelector("textarea"), null);
  assert.equal(thirdChanges.length, 0);
  thirdHandle.dispose();
  third.remove();
  container.remove();

  cleanupActivation();
  assert.equal(harness.problemRenderers.java_coding, undefined);
});

test("E4: java_coding submitted view renders observations without hidden rows or badges", () => {
  const harness = createHarness();
  activate(harness.ctx);
  const renderer = harness.problemRenderers.java_coding;
  const observation = {
    kind: "java_coding_observation",
    version: 1,
    status: "failed",
    compiler: "javac 21.0.11",
    javaVersion: "21.0.11",
    visible: {
      complete: true,
      passed: 1,
      failed: 1,
      total: 2,
      rows: [
        { label: "positive add", status: "pass" },
        {
          label: "negative add",
          status: "fail",
          expected: "5",
          actual: "-1",
          message: "wrong sign",
        },
      ],
    },
    hidden: {
      present: true,
      ran: true,
      complete: true,
      passed: 0,
      failed: 2,
      total: 2,
      firstFailure: {
        label: "hidden first",
        status: "fail",
        expected: "0",
        actual: "2",
      },
    },
    checks: [
      {
        kind: "bytecode-not-contains",
        label: "No boxing",
        pass: false,
        detail: "Unexpected bytecode found (java/lang/Integer)",
      },
    ],
  };
  const container = document.createElement("div");
  document.body.append(container);
  const controller = new AbortController();
  const cleanup = renderer.mountSubmitted(container, {
    ...codingContext({ signal: controller.signal }),
    submission:
      "class Solution { static int add(int a, int b) { return a - b; } }",
    processing: { result: observation },
  });
  assert.ok(container.querySelector(".jl-app.jl-coding-submitted"));
  const text = container.textContent;
  assert.match(text, /Submitted code/);
  assert.match(text, /class Solution \{ static int add/);
  const verified = [...container.querySelectorAll(".jl-caption")].find((node) =>
    node.textContent.startsWith("Verified with"),
  );
  assert.equal(verified.textContent, "Verified with javac 21.0.11");
  assert.match(text, /Sample tests/);
  assert.match(text, /1\/2 passed/);
  assert.match(text, /negative add/);
  assert.match(text, /expected: 5/);
  assert.match(text, /actual: -1/);
  assert.match(text, /wrong sign/);
  assert.match(text, /Hidden tests/);
  assert.match(text, /0\/2 hidden checks passed/);
  assert.match(text, /First mismatch/);
  assert.match(text, /hidden first/);
  assert.match(text, /expected: 0/);
  assert.match(text, /1 more hidden mismatch is counted but not shown/);
  assert.match(text, /No boxing/);
  assert.match(text, /Unexpected bytecode found/);
  assert.equal(text.includes("hidden second"), false);
  assert.equal(text.includes("Some checks failed"), false);
  assert.ok(container.querySelectorAll(".jl-tag.jl-miss").length >= 2);
  assert.equal(container.querySelectorAll(".jl-coding-observations").length, 1);
  cleanup();
  assert.equal(container.textContent, "");
  container.remove();

  const badge = renderer.formatProcessingBadge;
  assert.deepEqual(badge({ result: { ...observation, status: "passed" } }), {
    text: "All checks passed",
    color: "var(--lh-success)",
  });
  assert.deepEqual(badge({ result: observation }), {
    text: "Some checks failed",
    color: "var(--lh-warning)",
  });
  assert.deepEqual(
    badge({ result: { ...observation, status: "compile_error" } }),
    { text: "Compilation failed", color: "var(--lh-error)" },
  );
  assert.deepEqual(
    badge({ result: { ...observation, status: "policy_error" } }),
    { text: "Policy check failed", color: "var(--lh-error)" },
  );
  assert.deepEqual(
    badge({ result: { ...observation, status: "runtime_error" } }),
    { text: "Run stopped", color: "var(--lh-error)" },
  );
  assert.deepEqual(badge({ error: "JDK not found" }), {
    text: "Verification failed",
    color: "var(--lh-error)",
  });
  assert.equal(badge(null), undefined);
  assert.equal(badge({ result: { kind: "other" } }), undefined);
  assert.equal(badge(undefined), undefined);
});

test("E4: java_coding submitted view handles errors, malformed and aborted inputs", () => {
  const harness = createHarness();
  activate(harness.ctx);
  const renderer = harness.problemRenderers.java_coding;
  const mount = (container, extra) =>
    renderer.mountSubmitted(container, {
      ...codingContext(),
      submission: "class Solution {}",
      ...extra,
    });

  const errorContainer = document.createElement("div");
  mount(errorContainer, { processing: { error: "JDK not found" } });
  assert.match(errorContainer.textContent, /Verification could not run/);
  assert.match(errorContainer.textContent, /JDK not found/);
  assert.match(errorContainer.textContent, /Submitted code/);
  errorContainer.remove();

  const pendingContainer = document.createElement("div");
  mount(pendingContainer, {});
  assert.match(pendingContainer.textContent, /Processing this submission/);
  pendingContainer.remove();

  const malformedContainer = document.createElement("div");
  assert.doesNotThrow(() =>
    mount(malformedContainer, {
      processing: { result: { kind: "something_else" } },
    }),
  );
  assert.match(
    malformedContainer.textContent,
    /Saved verification observations are unavailable/,
  );
  malformedContainer.remove();

  const policyContainer = document.createElement("div");
  mount(policyContainer, {
    processing: {
      result: {
        kind: "java_coding_observation",
        version: 1,
        status: "compile_error",
        message: "cannot find symbol",
        visible: null,
        hidden: { present: true, ran: false },
        checks: [],
      },
    },
  });
  assert.match(policyContainer.textContent, /Compilation failed/);
  assert.match(policyContainer.textContent, /cannot find symbol/);
  assert.match(policyContainer.textContent, /Tests were not run/);
  policyContainer.remove();

  const aborted = new AbortController();
  aborted.abort();
  const abortedContainer = document.createElement("div");
  const result = mount(abortedContainer, {
    signal: aborted.signal,
    processing: { error: "x" },
  });
  assert.equal(result, undefined);
  assert.equal(abortedContainer.textContent, "");
  abortedContainer.remove();
});
