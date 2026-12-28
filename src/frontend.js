import {
  createElement,
  Binary,
  Boxes,
  Braces,
  TriangleAlert,
  History,
  Gauge,
  GitFork,
  MemoryStick,
  Coffee,
  Play,
  RotateCcw,
  Copy,
  Check,
  Lightbulb,
  CodeXml,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  X,
  CircleCheck,
  Dumbbell,
  BookOpen,
} from "lucide";
import {
  lessons,
  maxCode,
  releaseLabels,
  releases,
  toolNames,
  tools,
} from "./shared.js";
import { topLevelTypes } from "./javasource.js";
import { javaCodingRenderer } from "./java-coding-view.js";
import {
  cacheOptions,
  initialState,
  lockList,
  outcome,
  parseThreads,
  simulateCache,
  stepThread,
  threadStatus,
} from "./models.js";

const icons = {
  java_bytecode: Binary,
  java_layout: Boxes,
  java_types: Braces,
  java_exceptions: TriangleAlert,
  java_resources: History,
  java_benchmark: Gauge,
  java_threads: GitFork,
  java_cache: MemoryStick,
};

const icon = (shape, size = 16) =>
  createElement(shape, {
    width: size,
    height: size,
    "aria-hidden": "true",
    "stroke-width": 1.8,
  });

function el(tag, cls = "", ...parts) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  for (const part of parts.flat(Infinity)) {
    if (part === null || part === undefined || part === false) continue;
    node.append(
      part instanceof Node ? part : document.createTextNode(String(part)),
    );
  }
  return node;
}
const div = (cls = "", ...parts) => el("div", cls, ...parts);

function button(label, shape, run, cls = "") {
  const node = el("button", cls, shape ? icon(shape) : null, label);
  node.type = "button";
  node.onclick = run;
  return node;
}

function copyButton(text, title = "Copy") {
  const node = button(
    "",
    Copy,
    async () => {
      try {
        await navigator.clipboard.writeText(text);
        node.replaceChildren(icon(Check));
        node.title = "Copied";
      } catch {
        node.replaceChildren("Select text to copy");
      }
    },
    "jl-copy",
  );
  node.title = title;
  node.setAttribute("aria-label", title);
  return node;
}

function table(headers, rows) {
  const node = el("table", "");
  node.append(
    el("thead", "", el("tr", "", ...headers.map((text) => el("th", "", text)))),
  );
  const body = el("tbody", "");
  for (const row of rows)
    body.append(el("tr", "", ...row.map((cell) => el("td", "", cell))));
  node.append(body);
  return div("jl-scroll", node);
}

function stepper(count, draw, initial = 0) {
  let position = Math.max(0, Math.min(count - 1, initial));
  const screen = div("jl-frame");
  const back = button("Back", ChevronLeft, () => move(position - 1));
  const next = button("Next", ChevronRight, () => move(position + 1));
  const cursor = el("input", "jl-range");
  cursor.type = "range";
  cursor.setAttribute("aria-label", "Step");
  cursor.min = "1";
  cursor.max = String(count);
  cursor.oninput = () => move(Number(cursor.value) - 1);
  const label = el("code", "");
  function move(index) {
    position = Math.max(0, Math.min(count - 1, index));
    cursor.value = String(position + 1);
    back.disabled = position === 0;
    next.disabled = position === count - 1;
    label.textContent = position + 1 + " / " + count;
    screen.replaceChildren(draw(position));
  }
  move(position);
  return div(
    "jl-stepper",
    screen,
    div("jl-row jl-step-controls", back, cursor, label, next),
  );
}

const tidyType = (text) =>
  String(text ?? "")
    .replaceAll("java.lang.", "")
    .replaceAll("java.util.", "java.util.");

/* ------------------------------------------------------------------ */
/* Compile-time views                                                  */
/* ------------------------------------------------------------------ */

function highlightBytecode(text) {
  const pre = el("pre", "jl-code jl-asm");
  for (const line of text.split("\n")) {
    const match = /^(\s*)(\d+):\s+([a-z][a-z0-9_]*)\s*(.*)$/.exec(line);
    if (match) {
      const rest = match[4];
      const comment = rest.indexOf("//");
      pre.append(
        match[1],
        el("span", "jl-muted", match[2] + ": "),
        el("b", "jl-instruction", match[3]),
        " ",
      );
      if (comment === -1) pre.append(rest);
      else
        pre.append(
          rest.slice(0, comment),
          el("span", "jl-muted", rest.slice(comment)),
        );
      pre.append("\n");
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed) pre.append("\n");
    else if (trimmed.startsWith("//") || trimmed.startsWith("/*"))
      pre.append(el("span", "jl-muted", line), "\n");
    else if (trimmed.endsWith(";") && !trimmed.startsWith('"'))
      pre.append(el("b", "jl-signature", line), "\n");
    else pre.append(el("span", "jl-muted", line), "\n");
  }
  return pre;
}

function bytecodeView(out) {
  const root = div("jl-stack");
  root.append(
    div(
      "jl-caption",
      `javap -p -c · target Java ${out.release} · ${out.outputs.length} class${out.outputs.length === 1 ? "" : "es"}`,
    ),
  );
  const grid = div("jl-grid");
  for (const item of out.outputs) {
    const title = div(
      "jl-row jl-wrap",
      icon(Binary),
      el("strong", "", item.name),
      el("span", "jl-tag", "Java " + (item.javaRelease ?? "?")),
      el("span", "jl-tag", "major " + item.major),
      copyButton(item.javap, "Copy bytecode"),
    );
    grid.append(div("jl-card", title, highlightBytecode(item.javap)));
  }
  root.append(grid);
  if (out.warning) root.append(el("pre", "jl-error", out.warning));
  return root;
}

function layoutView(out) {
  const headerBytes = out.entries
    .filter((entry) => entry.kind === "header")
    .reduce((sum, entry) => sum + entry.size, 0);
  const stats = div("jl-stats");
  for (const [label, value] of [
    ["Instance size", out.size + " B"],
    ["Header", headerBytes + " B"],
    [
      "Internal loss",
      out.internalLoss === null ? "—" : out.internalLoss + " B",
    ],
    [
      "External loss",
      out.externalLoss === null ? "—" : out.externalLoss + " B",
    ],
  ])
    stats.append(
      div("", el("span", "jl-muted", label), el("strong", "", value)),
    );
  const root = div(
    "jl-card",
    div(
      "jl-row jl-wrap",
      icon(Boxes),
      el("strong", "", out.record),
      el(
        "span",
        "jl-tag",
        out.compressedOops ? "compressed oops" : "uncompressed oops",
      ),
      el(
        "span",
        "jl-tag",
        out.compressedClassPointers
          ? "compressed class ptrs"
          : "uncompressed class ptrs",
      ),
    ),
    stats,
  );
  if (out.size <= 256) {
    const fields = out.entries.filter((entry) => entry.kind === "field");
    const map = div("jl-map");
    map.setAttribute("aria-hidden", "true");
    for (let offset = 0; offset < out.size; offset++) {
      const entry = out.entries.find(
        (item) => offset >= item.offset && offset < item.offset + item.size,
      );
      let cls = "jl-byte jl-byte-gap";
      let title = offset + " · unused";
      if (entry) {
        title = offset + " · " + (entry.label || entry.kind);
        if (entry.kind === "header")
          cls =
            "jl-byte jl-byte-header " +
            (entry.label.includes("mark") ? "jl-byte-mark" : "jl-byte-klass");
        else if (entry.kind === "field")
          cls = "jl-byte jl-color-" + (fields.indexOf(entry) % 5);
      }
      const cell = div(cls, String(offset));
      cell.title = title;
      map.append(cell);
    }
    root.append(
      map,
      div(
        "jl-caption",
        "Each cell is one byte. Dark cells are the object header; stripes are padding or alignment gaps. Fields are reordered by HotSpot, not kept in source order.",
      ),
    );
  }
  root.append(
    table(
      ["Offset", "Size", "Type", "Field"],
      out.entries.map((entry) => [
        String(entry.offset),
        entry.size + " B",
        entry.kind === "field" ? el("code", "", entry.type) : "—",
        entry.kind === "field"
          ? el("code", "", entry.member)
          : el("span", "jl-muted", entry.label),
      ]),
    ),
  );
  if (out.raw)
    root.append(
      el(
        "details",
        "jl-details",
        el("summary", "", "Raw JOL output"),
        el("pre", "jl-code", out.raw),
      ),
    );
  if (out.warning) root.append(el("pre", "jl-error", out.warning));
  return root;
}

function typesView(out) {
  return div(
    "jl-card",
    div("jl-caption", "Resolved by javac's attribution. Nothing was executed."),
    table(
      ["Expression / declaration", "Type", "Erased", "Resolved symbol"],
      out.rows.map((row) => [
        div(
          "jl-stack jl-tight",
          div(
            "jl-row jl-wrap",
            el("span", "jl-tag", row.kind === "var" ? "var" : "expr"),
            el("code", "", row.name),
          ),
          row.constant !== "" && row.constant !== undefined
            ? div("jl-caption", "constant value: " + String(row.constant))
            : null,
        ),
        el("code", "", tidyType(row.type)),
        el("code", "", tidyType(row.erased)),
        row.symbol
          ? el("code", "jl-symbol", tidyType(row.symbol))
          : el("span", "jl-muted", "—"),
      ]),
    ),
    out.warning ? el("pre", "jl-error", out.warning) : null,
  );
}

/* ------------------------------------------------------------------ */
/* Runtime views                                                       */
/* ------------------------------------------------------------------ */

function exceptionHint(node) {
  const type = node.simpleType;
  if (/NullPointerException$/.test(type))
    return "Java's helpful message names the null expression (or the call that returned null). Guard that value or fix where it is created.";
  if (/ArrayIndexOutOfBoundsException$|IndexOutOfBoundsException$/.test(type))
    return "The index is outside the valid range. Print the index and the array or list length just before the access.";
  if (/ArithmeticException$/.test(type))
    return "Integer division or remainder by zero throws ArithmeticException. Check the divisor first.";
  if (/ClassCastException$/.test(type))
    return "The object's runtime type is not the cast's type. Check what the variable or collection actually holds.";
  if (/ConcurrentModificationException$/.test(type))
    return "A collection changed while an iterator was active. Remove through the iterator or collect elements first.";
  if (/StackOverflowError$/.test(type))
    return "Recursion ran out of stack. Find the base case that never triggers or the call that repeats.";
  if (/OutOfMemoryError$/.test(type))
    return "The 128 MB heap is full. Release references or allocate less data.";
  if (/UnsupportedOperationException$/.test(type))
    return "This object is immutable or fixed-size (for example List.of or Arrays.asList) and does not support this operation.";
  if (/NumberFormatException$/.test(type))
    return "The text is not a valid number. Print the exact text before parsing it.";
  if (/IllegalStateException$/.test(type))
    return "The object is not in the state this call requires. Check the events before it.";
  return "Read the exception type, the message, and the first stack frame in your class.";
}

function exceptionBlock(node, depth = 0, tags = []) {
  const root = div(depth === 0 ? "jl-exception" : "jl-exception jl-nested");
  root.append(
    div(
      "jl-row jl-wrap",
      icon(TriangleAlert),
      el("strong", "", node.simpleType),
      node.type !== node.simpleType
        ? el("span", "jl-caption jl-symbol", node.type)
        : null,
      ...tags.map((text) => el("span", "jl-tag jl-push", text)),
    ),
  );
  if (node.message)
    root.append(el("pre", "jl-exception-message", node.message));
  root.append(
    div("jl-hint jl-exception-hint", icon(Lightbulb, 14), exceptionHint(node)),
  );
  if (node.frames.length) {
    const list = el("ol", "jl-frames");
    node.frames.forEach((frame, index) => {
      const location =
        (frame.file || "") + (frame.line !== null ? ":" + frame.line : "");
      const item = el(
        "li",
        index === 0 ? "jl-frame jl-frame-top" : "jl-frame",
        el("code", "", frame.method),
        el("span", "jl-muted", " (" + location + ")"),
        index === 0 ? el("span", "jl-tag", "top") : null,
        frame.file === "Trace.java" ? el("span", "jl-tag", "helper") : null,
      );
      if (index === 0) item.title = "Where the exception was created";
      list.append(item);
    });
    root.append(list);
  }
  if (node.cause) {
    root.append(el("div", "jl-caption jl-nested-label", "Caused by"));
    root.append(exceptionBlock(node.cause, depth + 1));
  }
  node.suppressed.forEach((child, index) => {
    root.append(
      el(
        "div",
        "jl-caption jl-nested-label",
        node.suppressed.length > 1
          ? `Suppressed ${index + 1}/${node.suppressed.length}`
          : "Suppressed",
      ),
    );
    root.append(exceptionBlock(child, depth + 1));
  });
  return root;
}

function stdoutBlock(text, label = "stdout") {
  if (!text) return null;
  return el(
    "details",
    "jl-details",
    el("summary", "", label),
    el("pre", "jl-code jl-wrap", text),
  );
}

function exceptionView(out) {
  const root = div("jl-stack");
  if (out.exception) {
    root.append(
      div(
        "jl-card",
        exceptionBlock(out.exception, 0, ["exit " + out.exitCode]),
      ),
    );
    for (const other of out.otherExceptions ?? [])
      root.append(
        div(
          "jl-card",
          div(
            "jl-caption",
            other.thread ? `Thread "${other.thread}"` : "Another thread",
          ),
          exceptionBlock(other.node, 1, ["exit " + out.exitCode]),
        ),
      );
  } else if (out.status === "ok") {
    root.append(
      div(
        "jl-card jl-ok",
        div(
          "jl-row",
          icon(CircleCheck),
          el("strong", "", "No exception escaped"),
        ),
        div("jl-caption", "The program finished normally with exit code 0."),
      ),
    );
  } else {
    root.append(
      div(
        "jl-card",
        div(
          "jl-row",
          icon(TriangleAlert),
          el("strong", "", "Program exited with code " + out.exitCode),
        ),
        div("jl-caption", "No parseable exception trace was printed."),
      ),
    );
  }
  if (out.stdout)
    root.append(stdoutBlock(out.stdout, "Program output (stdout)"));
  if (out.stderr)
    root.append(
      el(
        "details",
        "jl-details",
        el("summary", "", "Raw stderr"),
        el("pre", "jl-code jl-wrap", out.stderr),
      ),
    );
  if (out.warning) root.append(el("pre", "jl-error", out.warning));
  return root;
}

function liveAt(events, index) {
  const live = new Map();
  for (let i = 0; i <= index; i++) {
    const event = events[i];
    if (event.op === "open") live.set(event.id, event.label);
    else live.delete(event.id);
  }
  return live;
}

function resourcesView(out) {
  const root = div("jl-stack");
  const events = out.events;
  const firstClose = events.findIndex((event) => event.op === "close");
  const timeline = stepper(
    events.length,
    (index) => {
      const event = events[index];
      const live = liveAt(events, index);
      const tokens = div("jl-tiles");
      for (const [id, label] of live)
        tokens.append(
          div(
            "jl-token",
            el("strong", "", "Resource #" + id),
            el("span", "jl-tag", label || "trace"),
          ),
        );
      if (!live.size) tokens.append(div("jl-muted", "No open resources"));
      return div(
        "jl-stack jl-tight",
        el(
          "strong",
          "",
          (event.op === "open" ? "open" : "close") +
            " #" +
            event.id +
            (event.label ? " · " + event.label : ""),
        ),
        tokens,
      );
    },
    firstClose === -1 ? events.length - 1 : firstClose,
  );
  root.append(
    div(
      "jl-card",
      div(
        "jl-row jl-wrap",
        icon(History),
        el("strong", "", "Resource lifecycle"),
        el("span", "jl-tag", events.length + " events"),
        copyButton(
          events
            .map((event) => `${event.op} #${event.id} ${event.label}`)
            .join("\n"),
          "Copy event list",
        ),
      ),
      timeline,
      table(
        ["#", "Event", "Resource", "Label"],
        events.map((event, index) => [
          String(index + 1),
          event.op,
          "#" + event.id,
          event.label || "—",
        ]),
      ),
      div(
        "jl-caption",
        "Resources close in reverse order of opening when a try-with-resources block ends, whether it completes normally or throws.",
      ),
    ),
  );
  if (out.exception)
    root.append(
      div(
        "jl-card",
        exceptionBlock(out.exception, 0, ["exit " + out.exitCode]),
      ),
    );
  else if (out.status === "ok")
    root.append(
      div(
        "jl-card jl-ok",
        div(
          "jl-row",
          icon(CircleCheck),
          el("strong", "", "No exception escaped"),
        ),
        div("jl-caption", "Every opened resource was closed."),
      ),
    );
  else
    root.append(
      div(
        "jl-card",
        div(
          "jl-row",
          icon(TriangleAlert),
          el("strong", "", "Program exited with code " + out.exitCode),
        ),
      ),
    );
  if (out.stdout)
    root.append(stdoutBlock(out.stdout, "Program output (stdout)"));
  if (out.warning) root.append(el("pre", "jl-error", out.warning));
  return root;
}

function formatScore(value) {
  if (value === null || value === undefined) return "—";
  if (value >= 100) return value.toFixed(1);
  if (value >= 1) return value.toFixed(3);
  return value.toFixed(3);
}

function benchmarkView(out) {
  const root = div("jl-stack");
  const header = div(
    "jl-row jl-wrap",
    icon(Gauge),
    el("strong", "", "JMH benchmark"),
    el("span", "jl-tag", "AverageTime · ns/op"),
    copyButton(out.raw || "", "Copy raw output"),
  );
  const card = div("jl-card", header);
  const max = Math.max(...out.series.map((s) => s.score ?? 0), 0.000001);
  const bars = div("jl-bars");
  for (const series of out.series) {
    const meter = div("jl-bar-track");
    const fill = div("jl-bar-fill jl-bar-" + series.name);
    fill.style.width = Math.max(2, (100 * (series.score ?? 0)) / max) + "%";
    meter.append(fill);
    const perIteration = series.iterations.length
      ? series.iterations.map(formatScore).join(" · ") + " ns/op"
      : "no printed iterations";
    bars.append(
      div(
        "jl-bar-row",
        div(
          "jl-row jl-wrap",
          el("strong", "", series.name === "a" ? "a(x)" : "b(x)"),
          el(
            "span",
            "jl-tag",
            formatScore(series.score) +
              (series.error !== null ? " ± " + formatScore(series.error) : "") +
              " ns/op",
          ),
        ),
        meter,
        div("jl-caption", "Measurement iterations: " + perIteration),
      ),
    );
  }
  card.append(
    bars,
    div(
      "jl-caption",
      `${out.jmhVersion || "JMH"}${out.vmVersion ? " · " + out.vmVersion : ""} · 1 fork, 1 warmup × 200 ms, 3 measurements × 200 ms`,
    ),
    div(
      "jl-caption",
      "The harness runs x = f(x) | 1 to keep a loop-carried dependency, so the JIT cannot fold pure calls away. Compare A and B, and treat small differences cautiously.",
    ),
  );
  root.append(card);
  if (out.raw)
    root.append(
      el(
        "details",
        "jl-details",
        el("summary", "", "Raw JMH output"),
        el("pre", "jl-code jl-wrap", out.raw),
      ),
    );
  if (out.warning) root.append(el("pre", "jl-error", out.warning));
  return root;
}

/* ------------------------------------------------------------------ */
/* Simulation views                                                    */
/* ------------------------------------------------------------------ */

function threadsView(out) {
  const root = div("jl-stack");
  const summary = div("jl-grid");
  for (const [title, schedule] of [
    ["Serial schedule", out.serial],
    ["Round-robin schedule", out.roundRobin],
  ]) {
    const card = div(
      "jl-card",
      div(
        "jl-row jl-wrap",
        icon(GitFork),
        el("strong", "", title),
        el("span", "jl-tag", schedule.outcome),
        el("span", "jl-tag", "counter = " + schedule.counter),
      ),
    );
    if (schedule.error) card.append(el("pre", "jl-error", schedule.error));
    card.append(
      table(
        ["#", "Thread", "Operation", "Counter after"],
        schedule.steps.map((step, index) => [
          String(index + 1),
          "T" + step.thread,
          el("code", "", step.op),
          String(step.counter),
        ]),
      ),
    );
    summary.append(card);
  }
  root.append(summary);

  let parsed;
  try {
    parsed = parseThreads(out.threads.join("\n"));
  } catch (error) {
    root.append(el("pre", "jl-error", error.message));
    return root;
  }
  const threads = parsed.threads;
  let state = initialState(threads);
  const history = [];
  const panel = div(
    "jl-card",
    div(
      "jl-row jl-wrap",
      icon(Play),
      el("strong", "", "Step through a schedule"),
      el(
        "span",
        "jl-caption",
        "Pick which ready thread runs its next operation.",
      ),
    ),
  );
  const stage = div("jl-stack");
  const undo = button("Undo", ChevronLeft, () => undoStep());
  const reset = button("Reset", RotateCcw, () => {
    state = initialState(threads);
    history.length = 0;
    draw();
  });
  panel.append(stage, div("jl-row jl-wrap jl-step-controls", undo, reset));
  root.append(panel);

  function draw() {
    const status = outcome(threads, state);
    const labels = {
      running: "in progress",
      finished: "finished",
      deadlock: "deadlock",
      error: "error",
    };
    const head = div(
      "jl-row jl-wrap",
      el("span", "jl-tag jl-counter", "counter = " + state.counter),
      el("span", "jl-tag", "step " + history.length),
      el("span", "jl-tag jl-outcome jl-outcome-" + status, labels[status]),
    );
    const cards = div("jl-thread-grid");
    threads.forEach((ops, thread) => {
      const threadState = threadStatus(threads, state, thread);
      const card = div(
        "jl-thread-card" + (threadState === "ready" ? " jl-thread-ready" : ""),
      );
      card.append(
        div(
          "jl-row jl-wrap",
          el("strong", "", "T" + (thread + 1)),
          el("span", "jl-tag", threadState),
          el("span", "jl-caption", "reg = " + state.regs[thread]),
        ),
      );
      const opList = div("jl-ops");
      ops.forEach((op, index) => {
        const cls =
          index < state.pcs[thread]
            ? "jl-op jl-op-done"
            : index === state.pcs[thread]
              ? "jl-op jl-op-current"
              : "jl-op";
        opList.append(el("span", cls, op.raw));
      });
      card.append(opList);
      if (threadState === "ready")
        card.append(
          button(
            "Run T" + (thread + 1),
            ChevronRight,
            () => advance(thread),
            "jl-primary jl-op-run",
          ),
        );
      else if (threadState === "blocked")
        card.append(
          div("jl-caption", "Waiting for lock " + ops[state.pcs[thread]].lock),
        );
      cards.append(card);
    });
    const locks = lockList(state);
    const lockRow = div(
      "jl-row jl-wrap jl-locks",
      el("span", "jl-caption", "Locks:"),
      ...(locks.length
        ? locks.map((lock) =>
            el(
              "span",
              "jl-tag",
              `${lock.lock} held by T${lock.thread + 1}` +
                (lock.count > 1 ? " ×" + lock.count : ""),
            ),
          )
        : [el("span", "jl-caption", "none")]),
    );
    const message =
      status === "finished"
        ? "All threads finished. The counter ended at " + state.counter + "."
        : status === "deadlock"
          ? "Deadlock: every unfinished thread waits for a lock held by another thread."
          : status === "error"
            ? state.error
            : "Choose a ready thread to run its next instruction. load/add/store model a plain read-modify-write; fetch_add is one atomic step; lock/unlock behave like a mutex.";
    const parts = [head, cards, lockRow, div("jl-caption", message)];
    if (history.length) {
      parts.push(
        el(
          "details",
          "jl-details",
          el("summary", "", "Event log (" + history.length + ")"),
          table(
            ["#", "Thread", "Operation", "Counter after", "What happened"],
            history.map((entry, index) => [
              String(index + 1),
              "T" + (entry.event.thread + 1),
              el("code", "", entry.event.op),
              String(entry.event.counterAfter),
              el("span", "jl-caption", entry.event.note),
            ]),
          ),
        ),
      );
    }
    stage.replaceChildren(...parts);
    undo.disabled = history.length === 0;
    reset.disabled = history.length === 0 && state.counter === 0;
  }
  function advance(thread) {
    const result = stepThread(threads, state, thread);
    history.push({ before: state, event: result.event });
    state = result.state;
    draw();
  }
  function undoStep() {
    const last = history.pop();
    if (!last) return;
    state = last.before;
    draw();
  }
  draw();
  return root;
}

function cacheView(out) {
  const root = div("jl-card");
  const total = out.accesses.length;
  const rate = total ? ((100 * out.hits) / total).toFixed(1) : "0.0";
  root.append(
    div(
      "jl-row jl-wrap",
      icon(MemoryStick),
      el("strong", "", out.hits + " hits · " + out.misses + " misses"),
      el("span", "jl-tag", rate + "% hit rate"),
      el(
        "span",
        "jl-caption",
        `${out.sets * out.ways * out.lineSize} B · ${out.sets} set${out.sets === 1 ? "" : "s"} × ${out.ways} way${out.ways === 1 ? "" : "s"} × ${out.lineSize} B · LRU`,
      ),
    ),
  );
  root.append(
    stepper(out.accesses.length, (index) => {
      const access = out.accesses[index];
      const sets = div("jl-sets");
      access.sets.forEach((lines, setIndex) => {
        const box = div(
          "jl-set" + (setIndex === access.set ? " jl-set-active" : ""),
          el("span", "jl-set-index", "S" + setIndex),
        );
        if (!lines.length) box.append(el("span", "jl-caption", "empty"));
        for (const line of lines)
          box.append(
            el("span", "jl-tag", "block " + line.block + " · tag " + line.tag),
          );
        sets.append(box);
      });
      return div(
        "jl-stack jl-tight",
        div(
          "jl-row jl-wrap",
          el("strong", "", "address " + access.address),
          el("span", "jl-tag", "block " + access.block),
          el("span", "jl-tag", "set " + access.set),
          el("span", "jl-tag", "tag " + access.tag),
          el(
            "span",
            access.hit ? "jl-tag jl-hit" : "jl-tag jl-miss",
            access.hit ? "Hit" : "Miss",
          ),
          access.evicted !== null
            ? el("span", "jl-tag", "evicted block " + access.evicted)
            : null,
        ),
        sets,
      );
    }),
  );
  root.append(
    div(
      "jl-caption",
      "Each box is one set, most-recently-used line first. The highlighted set is the one this address maps to.",
    ),
  );
  root.append(
    table(
      ["Address", "Block", "Set", "Result", "Evicted"],
      out.accesses.map((access) => [
        String(access.address),
        String(access.block),
        String(access.set),
        el(
          "span",
          access.hit ? "jl-tag jl-hit" : "jl-tag jl-miss",
          access.hit ? "Hit" : "Miss",
        ),
        access.evicted === null ? "—" : String(access.evicted),
      ]),
    ),
  );
  return root;
}

function renderResult(out) {
  switch (out.tool) {
    case "java_bytecode":
      return bytecodeView(out);
    case "java_layout":
      return layoutView(out);
    case "java_types":
      return typesView(out);
    case "java_exceptions":
      return exceptionView(out);
    case "java_resources":
      return resourcesView(out);
    case "java_benchmark":
      return benchmarkView(out);
    case "java_threads":
      return threadsView(out);
    case "java_cache":
      return cacheView(out);
    default:
      return el("pre", "jl-error", "Unknown result.");
  }
}

/* ------------------------------------------------------------------ */
/* Runtime review dialog                                               */
/* ------------------------------------------------------------------ */

function askToRun(ctx, input, signal, lesson = false) {
  return new Promise((resolve) => {
    let handle;
    let settled = false;
    const finish = (allowed) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", cancel);
      resolve(allowed);
      handle?.dispose();
    };
    const cancel = () => finish(false);
    if (signal.aborted) return cancel();
    signal.addEventListener("abort", cancel, { once: true });
    const tool = tools[input.tool];
    const title = "Review Java · " + tool.label;
    const limits =
      input.tool === "java_benchmark"
        ? "JMH compiles the benchmark and runs it in forked JVMs with OS restrictions. It can take several seconds and stops after 45 seconds."
        : "The program runs with OS restrictions, a four-second limit and a 64 KiB output cap.";
    handle = ctx.ui.openDialog(
      {
        title,
        onClose: cancel,
        content(container) {
          const root = div(
            "jl-app jl-review",
            el("strong", "", title),
            el(
              "p",
              "",
              "Run only code you trust. " +
                limits +
                (lesson ? " The tutor receives the output." : ""),
            ),
            el("pre", "jl-code", input.code),
            div(
              "jl-row jl-wrap",
              button("Cancel", X, cancel),
              button("Run once", Play, () => finish(true), "jl-primary"),
            ),
          );
          container.append(root);
          return () => root.remove();
        },
      },
      { signal },
    );
  });
}

function listenForReviews(ctx) {
  const dialogs = new Map();
  ctx.onNotification(async ({ topic, data }) => {
    if (topic === "review-ended") {
      dialogs.get(data.id)?.abort();
      return;
    }
    if (
      topic !== "review" ||
      dialogs.has(data.id) ||
      !tools[data.input?.tool]?.runtime
    )
      return;
    const controller = new AbortController();
    dialogs.set(data.id, controller);
    const signal = AbortSignal.any([ctx.signal, controller.signal]);
    try {
      const allowed = await askToRun(ctx, data.input, signal, true);
      if (!signal.aborted) await ctx.call("decision", { id: data.id, allowed });
    } catch {
      /* The backend rejects abandoned requests after 90 seconds. */
    } finally {
      dialogs.delete(data.id);
      controller.abort();
    }
  });
}

/* ------------------------------------------------------------------ */
/* Practice area (E1/E2)                                               */
/* ------------------------------------------------------------------ */

function inlineNodes(text) {
  const nodes = [];
  String(text)
    .split("`")
    .forEach((part, index) => {
      if (!part) return;
      nodes.push(
        index % 2 ? el("code", "", part) : document.createTextNode(part),
      );
    });
  return nodes;
}

/** Tiny, safe formatter for bank statements: paragraphs, "- " lists, `code` spans. */
function richText(text) {
  const root = div("jl-statement");
  let paragraph = [];
  let list = null;
  const flushParagraph = () => {
    if (!paragraph.length) return;
    root.append(el("p", "", ...inlineNodes(paragraph.join(" "))));
    paragraph = [];
  };
  for (const raw of String(text ?? "")
    .trim()
    .split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      flushParagraph();
      list = null;
      continue;
    }
    const bullet = /^[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      flushParagraph();
      if (!list) {
        list = el("ul", "");
        root.append(list);
      }
      list.append(el("li", "", ...inlineNodes(bullet[1])));
      continue;
    }
    list = null;
    paragraph.push(line);
  }
  flushParagraph();
  return root;
}

function practiceRowView(row) {
  const item = div(
    "jl-ex-row " +
      (row.status === "pass" ? "jl-ex-row-pass" : "jl-ex-row-fail"),
  );
  item.append(
    el(
      "span",
      "jl-tag " + (row.status === "pass" ? "jl-hit" : "jl-miss"),
      row.status === "pass" ? "PASS" : "FAIL",
    ),
    el("span", "jl-ex-row-label", row.label),
  );
  if (row.status === "fail") {
    const detail = div("jl-ex-row-detail");
    if (row.expected !== undefined)
      detail.append(
        el("span", "jl-caption", "expected "),
        el("code", "", row.expected),
      );
    if (row.actual !== undefined)
      detail.append(
        el("span", "jl-caption", " got "),
        el("code", "", row.actual),
      );
    if (row.message) detail.append(div("jl-caption", row.message));
    item.append(detail);
  }
  return item;
}

function practiceResultView(result, exercise) {
  const wrap = div("jl-stack jl-practice-result");
  if (result.status === "compile_error") {
    wrap.append(
      div(
        "jl-card jl-ex-fail",
        div(
          "jl-row jl-wrap",
          icon(TriangleAlert),
          el("strong", "", "Compilation failed"),
        ),
        div("jl-caption", "Fix the javac message, then run again."),
        el("pre", "jl-error", result.message || "javac failed."),
      ),
    );
    return wrap;
  }
  if (result.status === "error") {
    wrap.append(
      div(
        "jl-card jl-ex-fail",
        div(
          "jl-row jl-wrap",
          icon(TriangleAlert),
          el("strong", "", "Could not run tests"),
        ),
        el("pre", "jl-error", result.message || "Unknown error."),
      ),
    );
    return wrap;
  }
  const suites = result.suites ?? [];
  const checks = result.checks ?? [];
  const hasHiddenRun = suites.some((suite) => suite.kind === "hidden");
  const allPassed = result.status === "passed";
  const failedChecks = checks.filter((check) => !check.pass);
  const banner = div("jl-card " + (allPassed ? "jl-ok" : "jl-ex-fail"));
  banner.append(
    div(
      "jl-row jl-wrap",
      icon(allPassed ? CircleCheck : TriangleAlert),
      el(
        "strong",
        "",
        allPassed
          ? hasHiddenRun
            ? "All checks passed"
            : "Sample checks passed"
          : result.status === "runtime_error"
            ? "The test run stopped early"
            : "Not yet",
      ),
    ),
  );
  let summary = `${result.passed ?? 0}/${result.total ?? 0} test checks passed`;
  if (failedChecks.length)
    summary += ` · ${failedChecks.length} compiled-code check${failedChecks.length === 1 ? "" : "s"} failed`;
  if (!hasHiddenRun && exercise.hasHidden && allPassed)
    summary += " · press Submit to run hidden checks";
  banner.append(div("jl-caption", summary));
  wrap.append(banner);

  for (const check of checks) {
    const card = div("jl-card jl-ex-check-card");
    card.append(
      div(
        "jl-row jl-wrap",
        el(
          "span",
          "jl-tag " + (check.pass ? "jl-hit" : "jl-miss"),
          check.pass ? "PASS" : "FAIL",
        ),
        el(
          "strong",
          "",
          (check.kind === "layout-max-size"
            ? "Layout check: "
            : "Bytecode check: ") + check.label,
        ),
      ),
    );
    if (!check.pass)
      card.append(el("pre", "jl-error", check.detail || "Check failed."));
    wrap.append(card);
  }

  for (const suite of suites) {
    const card = div("jl-card jl-ex-suite");
    const passedCount = suite.rows.filter(
      (row) => row.status === "pass",
    ).length;
    card.append(
      div(
        "jl-row jl-wrap",
        el("strong", "", suite.title),
        el("span", "jl-tag", `${passedCount}/${suite.rows.length}`),
      ),
    );
    if (suite.rows.length) {
      const rows = div("jl-ex-rows");
      for (const row of suite.rows) rows.append(practiceRowView(row));
      card.append(rows);
    }
    if (suite.error) card.append(el("pre", "jl-error", suite.error));
    if (suite.output)
      card.append(
        el(
          "details",
          "jl-details",
          el("summary", "", "Printed output"),
          el("pre", "jl-code jl-wrap", suite.output),
        ),
      );
    if (suite.stderr)
      card.append(
        el(
          "details",
          "jl-details",
          el("summary", "", "Raw stderr"),
          el("pre", "jl-code jl-wrap", suite.stderr),
        ),
      );
    wrap.append(card);
  }
  return wrap;
}

function practiceView(ctx, practice, actions) {
  const root = div("jl-practice");
  if (!practice.loaded) {
    const card = div(
      "jl-card",
      div("jl-caption", practice.error ? practice.error : "Loading exercises…"),
    );
    if (practice.error)
      card.append(
        button("Retry", RotateCcw, () => actions.retry(), "jl-primary"),
      );
    root.append(card);
    return root;
  }
  if (!practice.exercises.length) {
    root.append(
      div("jl-card", div("jl-caption", "No exercises are available.")),
    );
    return root;
  }
  if (!practice.writable)
    root.append(
      div(
        "jl-hint",
        icon(Lightbulb, 14),
        "Practice progress is read-only: the progress file was written by a newer version of Java Lab.",
      ),
    );

  const list = div("jl-ex-list");
  for (const ex of practice.exercises) {
    const record = practice.progress[ex.id] ?? {};
    const selected = ex.id === practice.selected;
    const item = el(
      "button",
      "jl-ex-item" + (selected ? " jl-ex-item-active" : ""),
    );
    item.type = "button";
    item.setAttribute("aria-pressed", selected ? "true" : "false");
    item.onclick = () => actions.select(ex.id);
    const badge = record.solved
      ? el("span", "jl-ex-badge jl-ex-badge-solved", icon(Check, 12))
      : record.attempts
        ? el("span", "jl-ex-badge", icon(History, 12))
        : el("span", "jl-ex-badge jl-ex-badge-new");
    item.append(
      badge,
      div(
        "jl-ex-item-text",
        el("strong", "", ex.title),
        div(
          "jl-ex-meta",
          el("span", "jl-tag", ex.topic),
          el("span", "jl-caption", ex.difficulty),
        ),
      ),
    );
    list.append(item);
  }

  const ex =
    practice.exercises.find((item) => item.id === practice.selected) ??
    practice.exercises[0];
  const record = practice.progress[ex.id] ?? {};
  const solved = Boolean(record.solved);
  const running = practice.running?.id === ex.id;
  const busy = Boolean(practice.running);
  const detail = div("jl-ex-detail");

  detail.append(
    div(
      "jl-row jl-wrap jl-ex-header",
      icon(Dumbbell, 18),
      el("strong", "jl-ex-title", ex.title),
      el("span", "jl-tag", ex.topic),
      el("span", "jl-tag", ex.difficulty),
      solved
        ? el("span", "jl-tag jl-ex-solved-tag", icon(Check, 12), "solved")
        : null,
      button(
        "Open " + tools[ex.lab].label + " lab",
        icons[ex.lab],
        () => actions.openLab(ex.lab),
        "jl-ex-lab-link",
      ),
    ),
  );
  detail.append(richText(ex.statement));

  if (ex.examples?.length) {
    const examples = div(
      "jl-ex-examples",
      el("span", "jl-caption", "Examples"),
    );
    for (const example of ex.examples)
      examples.append(
        div(
          "jl-ex-example",
          el("code", "", example.call),
          el("span", "jl-muted", "→"),
          el("code", "", example.result),
        ),
      );
    detail.append(examples);
  }
  if (ex.checks?.length)
    detail.append(
      div(
        "jl-ex-note",
        icon(Lightbulb, 14),
        el(
          "span",
          "",
          "Also checked after compiling: " + ex.checks.join("; ") + ".",
        ),
      ),
    );

  const draft = practice.drafts[ex.id] ?? ex.starter;
  const editor = el("textarea", "jl-code");
  editor.value = draft;
  editor.spellcheck = false;
  editor.autocapitalize = "off";
  editor.maxLength = maxCode;
  editor.wrap = "off";
  editor.disabled = busy;
  editor.setAttribute("aria-label", "Your solution");
  editor.rows = Math.min(18, Math.max(9, draft.split("\n").length + 1));
  editor.oninput = () => {
    practice.drafts[ex.id] = editor.value;
  };
  const reset = button("", RotateCcw, () => actions.reset(ex), "jl-reset");
  reset.title = "Reset to the starter code";
  reset.setAttribute("aria-label", reset.title);
  reset.disabled = busy;
  detail.append(
    div(
      "jl-source",
      div(
        "jl-row jl-wrap",
        icon(CodeXml),
        el("span", "jl-caption", "Your solution"),
        reset,
      ),
      editor,
    ),
  );

  const runButton = button(
    "Run sample tests",
    Play,
    () => actions.run(ex, false),
    "jl-run",
  );
  runButton.disabled = busy;
  const submitButton = button(
    "Submit",
    CircleCheck,
    () => actions.run(ex, true),
    "jl-primary",
  );
  submitButton.disabled = busy;
  const controls = div("jl-controls", runButton, submitButton);
  if (running)
    controls.append(
      el(
        "span",
        "jl-caption",
        practice.running.hidden
          ? "Compiling and running sample + hidden checks…"
          : "Compiling and running sample tests…",
      ),
    );
  detail.append(controls);
  detail.append(
    div(
      "jl-caption",
      ex.hasHidden
        ? "Both buttons compile and run in the local sandbox after your click. Submit adds hidden checks on top of the sample tests."
        : "Run and Submit compile and run in the local sandbox after your click.",
    ),
  );

  if (ex.hints?.length) {
    const shown = Math.min(
      ex.hints.length,
      Math.max(0, practice.hintsShown[ex.id] ?? 0),
    );
    const hints = div("jl-ex-hints");
    if (shown > 0) {
      const listEl = el("ol", "jl-ex-hint-list");
      for (let index = 0; index < shown; index++) {
        const item = el("li", "jl-ex-hint");
        item.append(
          icon(Lightbulb, 14),
          el("span", "", ...inlineNodes(ex.hints[index])),
        );
        listEl.append(item);
      }
      hints.append(listEl);
    }
    if (shown < ex.hints.length)
      hints.append(
        button(
          `Show hint ${shown + 1} of ${ex.hints.length}`,
          Lightbulb,
          () => actions.hint(ex),
          "jl-hint-button",
        ),
      );
    detail.append(hints);
  }

  const result = practice.results[ex.id];
  if (result) detail.append(practiceResultView(result, ex));
  else if (!running)
    detail.append(
      div(
        "jl-caption",
        "Run the sample tests or submit your solution to see results here.",
      ),
    );

  if (solved && ex.inspectLabs?.length) {
    const row = div("jl-row jl-wrap");
    for (const labId of ex.inspectLabs)
      row.append(
        button(
          "Open in " + tools[labId].label,
          icons[labId],
          () => actions.inspect(ex, labId),
          "jl-inspect-button",
        ),
      );
    detail.append(
      div(
        "jl-card jl-ex-inspect",
        div(
          "jl-row jl-wrap",
          icon(CodeXml),
          el("strong", "", "Inspect your solution"),
          el(
            "span",
            "jl-caption",
            "Open your current code in a lab without retyping it.",
          ),
        ),
        row,
      ),
    );
  }

  const revealed = practice.revealed[ex.id];
  if (revealed) {
    detail.append(
      div(
        "jl-card jl-ex-solution",
        div(
          "jl-row jl-wrap",
          icon(CodeXml),
          el("strong", "", "Solution & explanation"),
          copyButton(revealed.solution, "Copy solution"),
        ),
        el("pre", "jl-code", revealed.solution),
        richText(revealed.explanation),
      ),
    );
  } else {
    const canReveal = Boolean(result) || (record.attempts ?? 0) > 0 || solved;
    const reveal = button(
      "Show solution & explanation",
      CodeXml,
      () => actions.reveal(ex),
      "jl-reveal",
    );
    reveal.disabled = !canReveal || practice.revealedLoading === ex.id;
    reveal.title = canReveal ? "" : "Run or submit once first";
    if (practice.revealError?.id === ex.id)
      detail.append(el("pre", "jl-error", practice.revealError.message));
    detail.append(div("jl-row jl-wrap jl-ex-reveal", reveal));
  }

  root.append(div("jl-ex-layout", list, detail));
  return root;
}

/* ------------------------------------------------------------------ */
/* Sidebar view                                                        */
/* ------------------------------------------------------------------ */

function nowTryButtons(name, practice, actions) {
  const lesson = lessons[name];
  const nodes = [];
  for (const id of lesson?.exercises ?? []) {
    const exercise = practice.exercises.find((item) => item.id === id);
    nodes.push(
      button(
        exercise ? "Now try: " + exercise.title : "Now try an exercise",
        Dumbbell,
        () => actions.openExercise(id),
        "jl-now-try",
      ),
    );
  }
  if (!lesson?.exercises?.length)
    nodes.push(
      button(
        "Browse practice exercises",
        Dumbbell,
        () => actions.browsePractice(),
        "jl-now-try",
      ),
    );
  return nodes;
}

function lessonNode(name, practice, draft, actions) {
  const lesson = lessons[name];
  if (!lesson) return null;
  const details = el("details", "jl-lesson");
  details.open = true;
  const summary = el(
    "summary",
    "jl-lesson-summary",
    icon(BookOpen),
    el("strong", "", "Concept"),
    el("span", "jl-caption", "Read, predict, then run."),
  );
  const list = el("ul", "jl-lesson-list");
  for (const line of lesson.explain)
    list.append(el("li", "", ...inlineNodes(line)));
  const predictInput = el("input", "jl-predict-input");
  predictInput.type = "text";
  predictInput.placeholder = "Write your prediction (optional)";
  predictInput.value = draft.prediction ?? "";
  predictInput.setAttribute("aria-label", "Your prediction");
  predictInput.oninput = () => {
    draft.prediction = predictInput.value;
  };
  const predict = div(
    "jl-predict",
    icon(Lightbulb, 14),
    div(
      "jl-predict-body",
      el("strong", "", "Predict first"),
      el("span", "jl-predict-question", ...inlineNodes(lesson.predict)),
      predictInput,
    ),
  );
  const nowTryRow = div(
    "jl-row jl-wrap jl-now-try-row",
    ...nowTryButtons(name, practice, actions),
  );
  details.append(summary, div("jl-lesson-body", list, predict, nowTryRow));
  return { node: details, nowTryRow };
}

function defaultsFor(name) {
  return {
    code: tools[name].sample,
    prediction: "",
    release: "21",
    record: "Sample",
    compressedOops: true,
    compressedClassPointers: true,
    lineSize: 64,
    sets: 4,
    ways: 1,
  };
}

function sampleUnchanged(name, draft) {
  if (draft.code !== tools[name].sample) return false;
  if (name === "java_bytecode") return draft.release === "21";
  if (name === "java_layout")
    return (
      draft.record === "Sample" &&
      draft.compressedOops === true &&
      draft.compressedClassPointers === true
    );
  if (name === "java_cache")
    return draft.sets === 4 && draft.ways === 1 && draft.lineSize === 64;
  return true;
}

const categories = [
  ["compile", "Compile"],
  ["runtime", "Runtime"],
  ["simulation", "Simulate"],
];

function mountLab(ctx, container, signal, drafts, practice) {
  let current = toolNames[0];
  let generation = 0;
  let alive = true;
  let refreshNowTry = null;
  const root = div("jl-app jl-view");
  const status = el("span", "jl-caption jl-status", "Checking JDK…");
  const header = div(
    "jl-row jl-wrap jl-header",
    icon(Coffee, 18),
    el("strong", "jl-title", "Java Lab"),
    status,
  );
  const tabs = div("jl-tabs");
  const tabButtons = {};
  for (const [category, label] of categories) {
    const row = div("jl-tab-row");
    for (const name of toolNames.filter(
      (tool) => tools[tool].category === category,
    )) {
      const tab = button(
        tools[name].label,
        icons[name],
        () => show(name),
        "jl-tab",
      );
      tabButtons[name] = tab;
      row.append(tab);
    }
    tabs.append(div("jl-tab-group", el("span", "jl-group-label", label), row));
  }
  const practiceRow = div("jl-tab-row");
  const practiceTab = button(
    "Exercises",
    Dumbbell,
    () => show("exercises"),
    "jl-tab",
  );
  tabButtons.exercises = practiceTab;
  practiceRow.append(practiceTab);
  tabs.append(
    div("jl-tab-group", el("span", "jl-group-label", "Practice"), practiceRow),
  );
  const body = div("jl-body");
  root.append(header, tabs, body);
  container.append(root);

  ctx
    .call("info")
    .then((info) => {
      if (signal.aborted) return;
      status.textContent = info.available
        ? info.compiler + (info.sandbox ? "" : " · no sandbox")
        : "JDK 21+ not found";
      status.title = info.available
        ? `Java ${info.version}` +
          (info.sandbox
            ? " · runtime sandbox: " + info.sandbox
            : " · runtime labs unavailable without a sandbox")
        : info.error;
      const ok = info.available && Boolean(info.sandbox);
      status.classList.toggle("jl-status-ok", ok);
      status.classList.toggle(
        "jl-status-warn",
        info.available && !info.sandbox,
      );
      status.classList.toggle("jl-status-bad", !info.available);
    })
    .catch(() => {
      if (!signal.aborted) status.textContent = "JDK check failed";
    });

  function refreshPractice() {
    if (alive && current === "exercises")
      body.replaceChildren(practiceView(ctx, practice, practiceActions));
  }

  function ensurePractice() {
    if (!practice.loadPromise) {
      practice.loadPromise = Promise.all([
        ctx.call("practiceList"),
        ctx.call("practiceProgress"),
      ])
        .then(([list, progress]) => {
          practice.exercises = Array.isArray(list) ? list : [];
          practice.progress =
            progress?.exercises && typeof progress.exercises === "object"
              ? progress.exercises
              : {};
          practice.writable = progress?.writable !== false;
          for (const exercise of practice.exercises) {
            if (!Object.hasOwn(practice.drafts, exercise.id))
              practice.drafts[exercise.id] = exercise.starter;
            if (!Object.hasOwn(practice.hintsShown, exercise.id))
              practice.hintsShown[exercise.id] = Math.min(
                20,
                Math.max(
                  0,
                  Number(practice.progress[exercise.id]?.hintsUsed) || 0,
                ),
              );
          }
          if (
            !practice.selected ||
            !practice.exercises.some(
              (exercise) => exercise.id === practice.selected,
            )
          )
            practice.selected =
              (
                practice.exercises.find(
                  (exercise) => !practice.progress[exercise.id]?.solved,
                ) ?? practice.exercises[0]
              )?.id ?? null;
          practice.loaded = true;
          practice.error = "";
          if (typeof refreshNowTry === "function") refreshNowTry();
        })
        .catch((error) => {
          practice.error = error?.message || String(error);
          practice.loadPromise = null;
        });
    }
    return practice.loadPromise;
  }

  function showPractice() {
    body.replaceChildren(practiceView(ctx, practice, practiceActions));
    if (!practice.loaded) {
      ensurePractice().then(() => {
        if (alive && current === "exercises") refreshPractice();
      });
    }
  }

  function optimisticProgress(id, patch) {
    const previous = practice.progress[id] ?? {
      solved: false,
      attempts: 0,
      hintsUsed: 0,
      solutionViewed: false,
    };
    practice.progress = {
      ...practice.progress,
      [id]: { ...previous, ...patch },
    };
  }

  async function markPracticeCall(input) {
    try {
      const updated = await ctx.call("practiceMark", input);
      if (updated && typeof updated === "object" && alive) {
        if (updated.exercises && typeof updated.exercises === "object")
          practice.progress = updated.exercises;
        practice.writable = updated.writable !== false;
      }
    } catch {
      /* Local state already reflects the action; a disk failure should not hide the attempt. */
    }
  }

  const practiceActions = {
    select(id) {
      practice.selected = id;
      refreshPractice();
    },
    browsePractice() {
      show("exercises");
    },
    openExercise(id) {
      practice.selected = id;
      show("exercises");
    },
    openLab(labId) {
      if (tools[labId]) show(labId);
    },
    inspect(exercise, labId) {
      const code = practice.drafts[exercise.id] ?? exercise.starter;
      if (labId === "java_bytecode") {
        Object.assign(drafts.java_bytecode, {
          code,
          release: "21",
          output: null,
        });
      } else if (labId === "java_layout") {
        const record = topLevelTypes(code)[0]?.name;
        if (!record) return;
        Object.assign(drafts.java_layout, {
          code,
          record,
          compressedOops: true,
          compressedClassPointers: true,
          output: null,
        });
      } else if (labId === "java_benchmark") {
        Object.assign(drafts.java_benchmark, { code, output: null });
      } else {
        return;
      }
      show(labId);
    },
    reset(exercise) {
      practice.drafts[exercise.id] = exercise.starter;
      delete practice.results[exercise.id];
      refreshPractice();
    },
    retry() {
      practice.error = "";
      practice.loaded = false;
      practice.loadPromise = null;
      if (current === "exercises") showPractice();
    },
    hint(exercise) {
      const total = exercise.hints?.length ?? 0;
      const next = Math.min(total, (practice.hintsShown[exercise.id] ?? 0) + 1);
      practice.hintsShown[exercise.id] = next;
      optimisticProgress(exercise.id, {
        hintsUsed: Math.max(
          practice.progress[exercise.id]?.hintsUsed ?? 0,
          next,
        ),
      });
      markPracticeCall({ id: exercise.id, action: "hint", count: next });
      refreshPractice();
    },
    async reveal(exercise) {
      if (practice.revealedLoading) return;
      if (!practice.revealed[exercise.id]) {
        practice.revealedLoading = exercise.id;
        practice.revealError = null;
        refreshPractice();
        try {
          const data = await ctx.call("practiceReveal", { id: exercise.id });
          practice.revealed[exercise.id] = data;
          optimisticProgress(exercise.id, { solutionViewed: true });
          markPracticeCall({ id: exercise.id, action: "reveal" });
        } catch (error) {
          practice.revealError = {
            id: exercise.id,
            message: error?.message || String(error),
          };
        } finally {
          practice.revealedLoading = null;
        }
      }
      refreshPractice();
    },
    async run(exercise, hidden) {
      if (practice.running) return;
      const code = practice.drafts[exercise.id] ?? exercise.starter;
      practice.running = { id: exercise.id, hidden: hidden === true };
      refreshPractice();
      let out;
      try {
        out = await ctx.call("practiceVerify", {
          exerciseId: exercise.id,
          code,
          hidden: hidden === true,
          confirmed: true,
        });
      } catch (error) {
        out = {
          tool: "java_practice",
          exerciseId: exercise.id,
          status: "error",
          message: error?.message || String(error),
        };
      }
      practice.results[exercise.id] = out;
      practice.running = null;
      const hasHiddenRun =
        Array.isArray(out.suites) &&
        out.suites.some((suite) => suite.kind === "hidden");
      const solvedNow =
        out.status === "passed" && (hasHiddenRun || !exercise.hasHidden);
      const previous = practice.progress[exercise.id] ?? {};
      optimisticProgress(exercise.id, {
        attempts: Math.min(9999, (previous.attempts ?? 0) + 1),
        solved: Boolean(previous.solved || solvedNow),
        lastStatus: String(out.status ?? "failed").slice(0, 40),
      });
      markPracticeCall({
        id: exercise.id,
        action: "result",
        passed: solvedNow,
        status: out.status,
      });
      refreshPractice();
    },
  };

  function show(name) {
    current = name;
    generation++;
    refreshNowTry = null;
    for (const [key, tab] of Object.entries(tabButtons)) {
      tab.classList.toggle("jl-tab-active", key === name);
      tab.setAttribute("aria-pressed", key === name ? "true" : "false");
    }
    if (name === "exercises") {
      showPractice();
      return;
    }
    const tool = tools[name];
    const draft = drafts[name];
    const lesson = lessonNode(name, practice, draft, practiceActions);
    if (lesson) {
      const lessonName = name;
      refreshNowTry = () => {
        if (alive && current === lessonName)
          lesson.nowTryRow.replaceChildren(
            ...nowTryButtons(lessonName, practice, practiceActions),
          );
      };
    }

    const editor = el("textarea", "jl-code");
    editor.value = draft.code;
    editor.spellcheck = false;
    editor.autocapitalize = "off";
    editor.maxLength = maxCode;
    editor.wrap = "off";
    editor.setAttribute("aria-label", "Java source");
    editor.rows = 10;

    const reset = button(
      "",
      RotateCcw,
      () => {
        generation++;
        Object.assign(draft, defaultsFor(name), { output: null });
        show(name);
      },
      "jl-reset",
    );
    reset.title = "Replace the editor with the original example";
    reset.setAttribute("aria-label", reset.title);
    const source = div(
      "jl-source",
      div(
        "jl-row jl-wrap",
        icon(CodeXml),
        el(
          "span",
          "jl-caption",
          tool.model ? "Model input" : tool.runtime ? "Program" : "Java source",
        ),
        reset,
      ),
      editor,
    );

    const bar = div("jl-controls");
    const response = div(
      "jl-results",
      ...(draft.output ? [renderResult(draft.output)] : []),
    );
    response.setAttribute("aria-live", "polite");
    const challenge = div("jl-challenge", icon(Lightbulb), tool.challenge);
    function updateChallenge() {
      challenge.hidden = !sampleUnchanged(name, draft);
    }
    function change(key, value) {
      generation++;
      draft[key] = value;
      updateChallenge();
      draft.output = null;
      response.replaceChildren();
      submit.disabled = false;
    }
    editor.oninput = () => change("code", editor.value);
    function option(key, label, entries) {
      const select = el("select", "");
      select.setAttribute("aria-label", label);
      for (const [value, text] of entries)
        select.add(new Option(text, String(value)));
      const selected =
        entries.find(([value]) => String(value) === String(draft[key])) ??
        entries[0];
      select.value = String(selected[0]);
      select.onchange = () => {
        const found =
          entries.find(([value]) => String(value) === select.value) ??
          entries[0];
        change(key, found[0]);
      };
      bar.append(
        el(
          "label",
          "jl-control",
          el("span", "", label),
          div("jl-select", select, icon(ChevronDown, 15)),
        ),
      );
    }
    if (name === "java_bytecode")
      option(
        "release",
        "Release",
        releases.map((release) => [release, releaseLabels[release]]),
      );
    if (name === "java_layout") {
      const recordInput = el("input", "");
      recordInput.value = draft.record;
      recordInput.placeholder = "Sample";
      recordInput.spellcheck = false;
      recordInput.oninput = () => change("record", recordInput.value);
      bar.append(
        el(
          "label",
          "jl-control jl-record",
          el("span", "", "Top-level type"),
          recordInput,
        ),
      );
      option("compressedOops", "Compressed oops", [
        [true, "On"],
        [false, "Off"],
      ]);
      option("compressedClassPointers", "Compressed class pointers", [
        [true, "On"],
        [false, "Off"],
      ]);
    }
    if (name === "java_cache") {
      option(
        "lineSize",
        "Line bytes",
        cacheOptions.lineSize.map((n) => [n, String(n)]),
      );
      option(
        "sets",
        "Sets",
        cacheOptions.sets.map((n) => [n, String(n)]),
      );
      option(
        "ways",
        "Ways",
        cacheOptions.ways.map((n) => [n, String(n)]),
      );
    }

    const submit = button(
      tool.model ? "Simulate" : tool.runtime ? "Review & run" : "Analyze",
      Play,
      async () => {
        const request = ++generation;
        submit.disabled = true;
        try {
          const { output, ...values } = draft;
          void output;
          const input = { tool: current, ...values };
          if (tool.runtime) {
            const approved = await askToRun(ctx, input, signal);
            if (!approved || request !== generation || signal.aborted) return;
            input.confirmed = true;
          }
          response.replaceChildren(
            div(
              "jl-caption",
              tool.model
                ? "Simulating…"
                : tool.runtime
                  ? "Running locally…"
                  : "Compiling locally…",
            ),
          );
          const out = await ctx.call(tool.runtime ? "run" : "analyze", input);
          if (request !== generation || signal.aborted) return;
          draft.output = out;
          response.replaceChildren(renderResult(out));
        } catch (error) {
          if (request === generation && !signal.aborted)
            response.replaceChildren(
              el("pre", "jl-error", error?.message || String(error)),
            );
        } finally {
          if (request === generation && !signal.aborted)
            submit.disabled = false;
        }
      },
      "jl-primary",
    );
    bar.append(submit);
    updateChallenge();
    body.replaceChildren(
      ...(lesson ? [lesson.node] : []),
      div("jl-hint", icon(Lightbulb, 14), tool.hint),
      source,
      bar,
      challenge,
      response,
    );
  }

  ensurePractice();
  show(current);
  return () => {
    alive = false;
    generation++;
    root.remove();
  };
}

/* ------------------------------------------------------------------ */
/* Plugin activation                                                   */
/* ------------------------------------------------------------------ */

export function activate(ctx) {
  listenForReviews(ctx);
  let unregisterProblemRenderer = null;
  if (typeof ctx.registerProblemRenderer === "function")
    unregisterProblemRenderer = ctx.registerProblemRenderer(javaCodingRenderer);
  const drafts = Object.fromEntries(
    toolNames.map((name) => [name, { ...defaultsFor(name), output: null }]),
  );
  const practice = {
    loaded: false,
    loadPromise: null,
    error: "",
    exercises: [],
    progress: {},
    writable: true,
    drafts: {},
    hintsShown: {},
    results: {},
    revealed: {},
    revealedLoading: null,
    revealError: null,
    selected: null,
    running: null,
  };
  ctx.registerView({
    id: "lab",
    name: "Java Lab",
    mount: (container, signal) =>
      mountLab(ctx, container, signal, drafts, practice),
  });
  ctx.registerAction({
    id: "open-lab",
    name: "Java Lab",
    run: () => ctx.app.openView("lab"),
  });
  ctx.placeAction({
    id: "lab-sidebar",
    actionId: "open-lab",
    location: "sidebar",
  });
  for (const name of toolNames) {
    const tool = tools[name];
    ctx.registerToolRenderer({
      toolName: name,
      mount(container, call) {
        const root = div(
          "jl-app jl-inline",
          div(
            "jl-row jl-wrap",
            icon(icons[name]),
            el("strong", "", "Java Lab · " + tool.label),
          ),
        );
        if (typeof call.input?.code === "string")
          root.append(
            el(
              "details",
              "jl-snippet",
              el(
                "summary",
                "",
                tool.model
                  ? "Model input"
                  : tool.runtime
                    ? "Program"
                    : "Java source",
              ),
              el("pre", "jl-code", call.input.code),
            ),
          );
        if (call.state === "output-available" && call.output?.tool === name)
          root.append(renderResult(call.output));
        else if (call.state === "output-error")
          root.append(
            el("pre", "jl-error", call.errorText || "Analysis failed."),
          );
        else
          root.append(
            div(
              "jl-caption",
              tool.runtime ? "Waiting for review or execution…" : "Analyzing…",
            ),
          );
        container.append(root);
        return () => root.remove();
      },
    });
  }
  ctx.registerSettings((container) => {
    let disposed = false;
    const status = div("jl-caption", "Checking local JDK…");
    const root = div(
      "jl-app jl-settings",
      div("jl-row", icon(Coffee), el("strong", "", "Local JDK")),
      status,
      el(
        "p",
        "",
        "Java Lab needs JDK 21 or newer (java, javac, javap) on the app PATH or JAVA_HOME. Install a JDK, make it visible to the app, then restart LearnHarness.",
      ),
      el(
        "p",
        "",
        "Runtime labs (Exceptions, Resources, Benchmark) execute code only after your approval, with OS restrictions (Bubblewrap on Linux, sandbox-exec on macOS) and a 64 KiB output cap. Programs stop after four seconds; JMH benchmarks after 45 seconds. Compilation itself is not sandboxed, but javac runs with annotation processing disabled.",
      ),
      el(
        "p",
        "",
        "Compile labs (Bytecode, Object layout, Types) never execute your code; the layout probe loads the class without running static initializers. Simulations (Threads, Cache) run in JavaScript only.",
      ),
      el(
        "p",
        "",
        "Practice exercises compile your solution and the test classes, then run them in the same sandbox after you click Run sample tests or Submit. Progress is saved in this plugin's data folder.",
      ),
    );
    container.append(root);
    ctx
      .call("info")
      .then((info) => {
        if (disposed) return;
        const ok = info.available && Boolean(info.sandbox);
        status.classList.toggle("jl-status-ok", ok);
        status.classList.toggle(
          "jl-status-warn",
          info.available && !info.sandbox,
        );
        status.classList.toggle("jl-status-bad", !info.available);
        if (info.available) {
          status.textContent =
            `Detected ${info.compiler} (Java ${info.version}) · runtime sandbox: ` +
            (info.sandbox ?? "unavailable");
        } else {
          status.textContent = info.error;
        }
      })
      .catch(() => {
        if (!disposed) status.textContent = "Could not inspect the local JDK.";
      });
    return () => {
      disposed = true;
      root.remove();
    };
  });
  if (typeof unregisterProblemRenderer === "function")
    return () => {
      try {
        unregisterProblemRenderer();
      } catch {
        // Registration is already being torn down with the plugin.
      }
    };
}
