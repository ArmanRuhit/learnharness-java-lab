import { validate } from "./policy.js";
import { withJdk } from "./jdk.js";
import { tools } from "./shared.js";
import { parseThreads, simulateCache, simulateSchedule } from "./models.js";
import { analyzeBytecode, analyzeLayout, analyzeTypes } from "./compile.js";
import {
  analyzeBenchmark,
  analyzeExceptions,
  analyzeResources,
} from "./runtime.js";

const analyzers = {
  java_bytecode: analyzeBytecode,
  java_layout: analyzeLayout,
  java_types: analyzeTypes,
  java_exceptions: analyzeExceptions,
  java_resources: analyzeResources,
  java_benchmark: analyzeBenchmark,
};

function summarizeSchedule(schedule) {
  return {
    strategy: schedule.strategy,
    outcome: schedule.outcome,
    counter: schedule.final.counter,
    registers: schedule.final.registers,
    locks: schedule.final.locks,
    error: schedule.error || undefined,
    steps: schedule.steps.map((step) => ({
      thread: step.thread + 1,
      op: step.op,
      counter: step.counterAfter,
      note: step.note,
    })),
  };
}

export function analyzeThreads(input) {
  const { threads, lines } = parseThreads(input.code);
  return {
    tool: input.tool,
    threads: lines,
    ops: threads.map((ops) => ops.map((op) => op.raw)),
    serial: summarizeSchedule(simulateSchedule(threads, "serial")),
    roundRobin: summarizeSchedule(simulateSchedule(threads, "round-robin")),
  };
}

/**
 * Run one Java Lab analysis.
 *
 * approve is required for runtime labs; it resolves to true only after the
 * learner reviewed the exact source. Simulations and compile-time labs never
 * call it.
 */
export async function analyze(raw, signal, approve) {
  const input = validate(raw);
  if (input.tool === "java_threads") return analyzeThreads(input);
  if (input.tool === "java_cache")
    return { tool: input.tool, ...simulateCache(input) };
  const runtime = Boolean(tools[input.tool].runtime);
  if (runtime && (!approve || !(await approve(input))))
    throw new Error("Run cancelled. No program was executed.");
  signal?.throwIfAborted();
  return withJdk(signal, async (state) => {
    const output = await analyzers[input.tool](state, input, signal);
    signal?.throwIfAborted();
    return {
      tool: input.tool,
      compiler: state.jdk.compiler,
      javaVersion: state.jdk.version,
      runtime: runtime || undefined,
      ...output,
    };
  });
}
