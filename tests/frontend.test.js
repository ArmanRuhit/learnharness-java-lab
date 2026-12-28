import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { analyze } from "../src/analyze.js";
import { tools, toolNames } from "../src/shared.js";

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
  let settingsFn = null;
  let notification = null;
  let openedView = null;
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
      throw Error("unexpected handle " + name);
    },
  };
  return {
    ctx,
    view,
    renderers,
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
