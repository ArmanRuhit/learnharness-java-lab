import { mkdir, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { compileJava, findMainClass, scrub } from "./jdk.js";
import { sourceFileName } from "./javasource.js";
import { runRestricted } from "./sandbox.js";
import { pluginAssets } from "./assets.js";

const RUNTIME_LIMITS = {
  timeoutMs: 4000,
  maxOutputBytes: 65536,
};

/* ------------------------------------------------------------------ */
/* Java exception / stack-trace parsing                                */
/* ------------------------------------------------------------------ */

function makeException(type, message) {
  const dot = type.lastIndexOf(".");
  return {
    type,
    simpleType: dot === -1 ? type : type.slice(dot + 1),
    message: message ?? "",
    frames: [],
    cause: null,
    suppressed: [],
  };
}

const TYPE = "[A-Za-z_$][\\w$]*(?:\\.[A-Za-z_$][\\w$]*)*";

function parseFrame(line) {
  const match = /^\s*at\s+([^\s(]+)\(([^)]*)\)\s*$/.exec(line);
  if (!match) return null;
  let method = match[1].replace(/^app\/\//, "");
  const modulePrefix = /^[\w.]+(?:\/[\w.]+)?\/(.+)$/.exec(method);
  if (modulePrefix && method.includes("/")) method = modulePrefix[1];
  const location = match[2].trim();
  let file = location;
  let lineNumber = null;
  if (location !== "Native Method" && location !== "Unknown Source") {
    const at = /^(.*?)(?::(\d+))?$/.exec(location);
    file = at[1];
    lineNumber = at[2] ? Number(at[2]) : null;
  }
  return { method, file, line: lineNumber };
}

/**
 * Parse one or more Java stack traces. Handles nested causes and suppressed
 * exceptions using the indentation the JDK prints. Returns roots in order:
 * [{ thread, node }].
 */
export function parseStackTrace(text) {
  const lines = String(text ?? "").split(/\r?\n/);
  const roots = [];
  let nodes = []; // creation order: { node, level }
  let current = null;

  const startRoot = (thread, node) => {
    roots.push({ thread, node });
    nodes = [{ node, level: 0 }];
    current = node;
  };

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (!line.trim()) continue;

    let match = new RegExp(
      `^Exception in thread "([^"]*)"\\s+(${TYPE})(?::\\s?(.*))?$`,
    ).exec(line);
    if (match) {
      startRoot(match[1], makeException(match[2], match[3] ?? ""));
      continue;
    }

    match = new RegExp(`^(\\s*)Caused by:\\s+(${TYPE})(?::\\s?(.*))?$`).exec(
      line,
    );
    if (match && current) {
      const level = match[1].length;
      const parent = [...nodes]
        .reverse()
        .find((entry) => entry.level === level);
      if (parent) {
        const node = makeException(match[2], match[3] ?? "");
        parent.node.cause = node;
        nodes.push({ node, level });
        current = node;
        continue;
      }
    }

    match = new RegExp(`^(\\s*)Suppressed:\\s+(${TYPE})(?::\\s?(.*))?$`).exec(
      line,
    );
    if (match && current) {
      const level = match[1].length;
      const parent = [...nodes]
        .reverse()
        .find((entry) => entry.level === level - 1);
      if (parent) {
        const node = makeException(match[2], match[3] ?? "");
        parent.node.suppressed.push(node);
        nodes.push({ node, level });
        current = node;
        continue;
      }
    }

    if (/^\s*\.\.\.\s+\d+\s+more\s*$/.test(line)) continue;

    const frame = parseFrame(line);
    if (frame && current) {
      current.frames.push(frame);
      continue;
    }

    // printStackTrace() called directly starts with a bare exception header.
    if (!current && /^\S/.test(line)) {
      const bare = new RegExp(`^(${TYPE})(?::\\s?(.*))?$`).exec(line);
      if (bare && /^\s+at\s+/.test(lines[index + 1] ?? "")) {
        startRoot("", makeException(bare[1], bare[2] ?? ""));
        continue;
      }
    }
  }
  return roots;
}

/* ------------------------------------------------------------------ */
/* Shared runtime pipeline                                             */
/* ------------------------------------------------------------------ */

async function compileProgram(state, code, signal, extraSources = []) {
  const { dir } = state;
  const srcDir = join(dir, "src");
  await mkdir(srcDir, { recursive: true });
  const files = [];
  for (const [name, source] of extraSources) {
    const path = join(srcDir, name);
    await writeFile(path, source, "utf8");
    files.push(path);
  }
  const userFile = join(srcDir, sourceFileName(code, "Main"));
  await writeFile(userFile, code, "utf8");
  files.push(userFile);
  // -g keeps local variable names so helpful NullPointerException messages
  // name the variable that was null (e.g. "users[1]").
  const { classes, warnings } = await compileJava(state, files, {
    signal,
    args: ["-g"],
  });
  return { classes, warnings };
}

async function runMain(
  state,
  classes,
  mainClass,
  signal,
  limits = RUNTIME_LIMITS,
) {
  const { jdk, dir } = state;
  const run = await runRestricted(jdk, dir, {
    readPaths: [classes],
    args: [
      "-Xmx128m",
      "-Dfile.encoding=UTF-8",
      "-Duser.language=en",
      "-Duser.country=US",
      "-cp",
      classes,
      mainClass,
    ],
    signal,
    timeoutMs: limits.timeoutMs,
    maxOutputBytes: limits.maxOutputBytes,
    timeoutMessage: "Program exceeded 4 seconds and was stopped.",
    overflowMessage: "Program output limit exceeded. Simplify the example.",
  });
  return {
    stdout: scrub(run.stdout, { dir, jdk }),
    stderr: scrub(run.stderr, { dir, jdk }),
    exitCode: run.code,
    exitSignal: run.signal,
  };
}

function exceptionsFrom(stderr) {
  const roots = parseStackTrace(stderr);
  return {
    roots,
    exception: roots[0]?.node ?? null,
    exceptionThread: roots[0]?.thread ?? "",
    otherExceptions: roots.slice(1),
  };
}

/* ------------------------------------------------------------------ */
/* java_exceptions                                                     */
/* ------------------------------------------------------------------ */

export async function analyzeExceptions(state, input, signal) {
  const { classes, warnings } = await compileProgram(state, input.code, signal);
  const mainClass = await findMainClass(state, classes, signal);
  const run = await runMain(state, classes, mainClass, signal);
  const parsed = exceptionsFrom(run.stderr);
  const status = parsed.exception
    ? "exception"
    : run.exitCode === 0
      ? "ok"
      : "exit";
  return {
    mainClass,
    status,
    stdout: run.stdout,
    stderr: run.stderr,
    exitCode: run.exitCode,
    ...parsed,
    warning: warnings || undefined,
  };
}

/* ------------------------------------------------------------------ */
/* java_resources                                                      */
/* ------------------------------------------------------------------ */

export const TRACE_SOURCE = `class Trace implements AutoCloseable {
    private static int next = 0;
    private final int id = ++next;
    private final String label;
    private final boolean failOnClose;

    Trace() { this("trace", false); }
    Trace(String label) { this(label, false); }
    Trace(String label, boolean failOnClose) {
        this.label = label;
        this.failOnClose = failOnClose;
        log("open");
    }

    public void close() {
        log("close");
        if (failOnClose) throw new IllegalStateException("close failed: " + label);
    }

    private void log(String op) {
        System.err.println("jl-trace " + op + " " + id + " " + (label == null ? "null" : label));
    }
}
`;

export async function analyzeResources(state, input, signal) {
  const { classes, warnings } = await compileProgram(
    state,
    input.code,
    signal,
    [["Trace.java", TRACE_SOURCE]],
  );
  const mainClass = await findMainClass(state, classes, signal);
  const run = await runMain(state, classes, mainClass, signal);

  const events = [];
  const rest = [];
  for (const line of run.stderr.split(/\r?\n/)) {
    const match = /^jl-trace (open|close) (\d+) ?(.*)$/.exec(line);
    if (match)
      events.push({
        op: match[1],
        id: Number(match[2]),
        label: match[3].trim(),
      });
    else rest.push(line);
  }
  if (events.length > 80)
    throw new Error(
      "Too many Trace events. Keep the exercise to at most 80 events.",
    );
  const open = new Set();
  let peak = 0;
  for (const event of events) {
    if (event.op === "open") open.add(event.id);
    else open.delete(event.id);
    peak = Math.max(peak, open.size);
  }
  if (peak > 20)
    throw new Error(
      "Too many live resources. Keep at most 20 Trace objects open at once.",
    );
  if (!events.length)
    throw new Error(
      "Create a Trace resource inside try-with-resources (or call new Trace(...)) so its lifecycle is recorded.",
    );
  const parsed = exceptionsFrom(rest.join("\n"));
  const status = parsed.exception
    ? "exception"
    : run.exitCode === 0
      ? "ok"
      : "exit";
  return {
    mainClass,
    status,
    events,
    stdout: run.stdout,
    stderr: rest.join("\n").trim(),
    exitCode: run.exitCode,
    ...parsed,
    warning: warnings || undefined,
  };
}

/* ------------------------------------------------------------------ */
/* java_benchmark (JMH)                                                */
/* ------------------------------------------------------------------ */

function indent(code, spaces) {
  const pad = " ".repeat(spaces);
  return code
    .split(/\r?\n/)
    .map((line) => (line.trim() ? pad + line : line))
    .join("\n");
}

export function benchSource(code) {
  return `package javalab.bench;

import org.openjdk.jmh.annotations.*;
import java.util.concurrent.TimeUnit;

@BenchmarkMode(Mode.AverageTime)
@OutputTimeUnit(TimeUnit.NANOSECONDS)
@Warmup(iterations = 1, time = 200, timeUnit = TimeUnit.MILLISECONDS)
@Measurement(iterations = 3, time = 200, timeUnit = TimeUnit.MILLISECONDS)
@Fork(1)
@State(Scope.Thread)
public class Bench {
    public long x = 17;

${indent(code, 4)}

    // Feed the result into the next call and keep the seed odd. Without a
    // loop-carried dependency the JIT can hoist or constant-fold a pure call.
    @Benchmark
    public long benchA() {
        return x = a(x) | 1L;
    }

    @Benchmark
    public long benchB() {
        return x = b(x) | 1L;
    }
}
`;
}

function clip(text, limit) {
  return text.length <= limit ? text : text.slice(0, limit) + "\n… [clipped]";
}

export function parseJmhOutput(text) {
  const series = {
    a: {
      name: "a",
      benchmark: "benchA",
      score: null,
      error: null,
      iterations: [],
    },
    b: {
      name: "b",
      benchmark: "benchB",
      score: null,
      error: null,
      iterations: [],
    },
  };
  let current = null;
  for (const line of text.split(/\r?\n/)) {
    let match = /^# Benchmark:\s+\S*Bench\.(benchA|benchB)\s*$/.exec(line);
    if (match) {
      current = match[1] === "benchA" ? "a" : "b";
      continue;
    }
    match = /^Iteration\s+\d+:\s+([\d.eE+-]+)\s+ns\/op\s*$/.exec(line);
    if (match && current) {
      series[current].iterations.push(Number(match[1]));
      continue;
    }
    match =
      /^(?:[\w.$]+\.)?Bench\.(benchA|benchB)\s+avgt\s+(\d+)\s+([\d.eE+-]+)\s*(?:±\s*([\d.eE+-]+))?\s+ns\/op\s*$/.exec(
        line,
      );
    if (match) {
      const target = series[match[1] === "benchA" ? "a" : "b"];
      target.score = Number(match[3]);
      target.error = match[4] ? Number(match[4]) : null;
    }
  }
  // Fallback for the "Result ..." blocks if the summary table was clipped.
  for (const match of text.matchAll(
    /Result "[\w.$]*Bench\.(benchA|benchB)":\s*\n\s*([\d.eE+-]+)(?:\s*±[^\d\n-]*([\d.eE+-]+))?\s+ns\/op/g,
  )) {
    const target = series[match[1] === "benchA" ? "a" : "b"];
    if (target.score === null) {
      target.score = Number(match[2]);
      target.error = match[3] ? Number(match[3]) : null;
    }
  }
  if (series.a.score === null || series.b.score === null)
    throw new Error(
      "JMH did not report both scores. Check that the benchmark compiled and ran.",
    );
  return { series: [series.a, series.b] };
}

export async function analyzeBenchmark(state, input, signal) {
  const { jdk, dir } = state;
  const assets = pluginAssets();
  const compileClasspath = [
    assets.jmhCore,
    assets.jmhProcessor,
    assets.jopt,
    assets.commonsMath,
  ].join(delimiter);
  const srcDir = join(dir, "src", "javalab", "bench");
  await mkdir(srcDir, { recursive: true });
  const file = join(srcDir, "Bench.java");
  await writeFile(file, benchSource(input.code), "utf8");
  let compiled;
  try {
    compiled = await compileJava(state, [file], {
      signal,
      proc: "full",
      args: ["-cp", compileClasspath, "-processorpath", compileClasspath],
      timeoutMs: 30000,
    });
  } catch (error) {
    throw new Error(
      "The benchmark did not compile. Check the two static methods.\n" +
        error.message,
    );
  }
  const runtimeClasspath = [
    compiled.classes,
    assets.jmhCore,
    assets.jopt,
    assets.commonsMath,
  ].join(delimiter);
  const run = await runRestricted(jdk, dir, {
    readPaths: [
      compiled.classes,
      assets.jmhCore,
      assets.jopt,
      assets.commonsMath,
    ],
    args: [
      "-Xmx256m",
      "-Dfile.encoding=UTF-8",
      "-Duser.language=en",
      "-Duser.country=US",
      "-cp",
      runtimeClasspath,
      "org.openjdk.jmh.Main",
      "javalab.bench.Bench",
      "-f",
      "1",
      "-wi",
      "1",
      "-i",
      "3",
      "-w",
      "200ms",
      "-r",
      "200ms",
      "-bm",
      "avgt",
      "-tu",
      "ns",
    ],
    signal,
    timeoutMs: 45000,
    maxOutputBytes: 512 * 1024,
    timeoutMessage: "Benchmark exceeded 45 seconds and was stopped.",
    overflowMessage: "Benchmark output limit exceeded.",
  });
  const output = scrub(run.stdout + "\n" + run.stderr, { dir, jdk });
  if (run.code !== 0) {
    const tail = output.length > 2000 ? "…" + output.slice(-2000) : output;
    throw new Error(tail || "JMH exited with an error.");
  }
  const parsed = parseJmhOutput(output);
  const jmhVersion = /^# JMH version:\s*(.+)$/m.exec(output)?.[1]?.trim() ?? "";
  const vmVersion = /^# VM version:\s*(.+)$/m.exec(output)?.[1]?.trim() ?? "";
  return {
    ...parsed,
    jmhVersion,
    vmVersion,
    settings: {
      forks: 1,
      warmupIterations: 1,
      warmupTime: "200 ms",
      measurementIterations: 3,
      measurementTime: "200 ms",
      mode: "AverageTime ns/op",
    },
    raw: clip(output, 6000),
  };
}
