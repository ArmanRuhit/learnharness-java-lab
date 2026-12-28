import { exercises } from "./exercise-bank.js";
import { verifyExercise } from "./verify.js";
import { applyMark, loadProgress, saveProgress } from "./progress.js";

const byId = new Map(exercises.map((exercise) => [exercise.id, exercise]));

// Labs where a solved exercise's code can be inspected as-is. Exercises with
// bank helpers (extra source files) cannot run standalone in a lab, so they
// only get the related-lab link instead.
function inspectLabsFor(exercise) {
  if (exercise.helpers?.length) return [];
  const labs = ["java_bytecode", "java_layout"];
  if (
    /\bstatic\s+long\s+a\s*\(\s*long\b/.test(exercise.solution) &&
    /\bstatic\s+long\s+b\s*\(\s*long\b/.test(exercise.solution)
  )
    labs.push("java_benchmark");
  return labs;
}

/** Public catalog for the sidebar Practice area: no tests, solution or explanation. */
export function listExercises() {
  return exercises.map((exercise) => ({
    id: exercise.id,
    title: exercise.title,
    topic: exercise.topic,
    lab: exercise.lab,
    difficulty: exercise.difficulty,
    statement: exercise.statement,
    examples: exercise.examples ?? [],
    starter: exercise.starter,
    hints: exercise.hints,
    hasHidden: Boolean(exercise.hidden),
    checks: (exercise.checks ?? []).map((check) => check.label),
    inspectLabs: inspectLabsFor(exercise),
  }));
}

export function exerciseById(id) {
  return typeof id === "string" ? (byId.get(id) ?? null) : null;
}

/** Solution and explanation, fetched only when the learner asks to reveal them. */
export function revealExercise(id) {
  const exercise = exerciseById(id);
  if (!exercise) throw new Error("Unknown exercise: " + id);
  return {
    id: exercise.id,
    solution: exercise.solution,
    explanation: exercise.explanation,
  };
}

/**
 * Run a practice submission or sample-test run. `confirmed` is the learner's
 * explicit Run/Submit click (the code is visible in the editor); the runner
 * still applies the sandbox, limits and practice input policy.
 */
export async function verifyPractice(input, signal) {
  const exercise = exerciseById(input?.exerciseId);
  if (!exercise) throw new Error("Unknown exercise.");
  if (input.confirmed !== true)
    throw new Error("Run cancelled. No program was executed.");
  return verifyExercise(exercise, input.code, {
    hidden: input.hidden === true,
    signal,
    approve: () => true,
  });
}

export function practiceProgress(dataDirectory) {
  return loadProgress(dataDirectory);
}

/** Record an attempt, hint reveal or solution reveal for a known exercise. */
export async function markPractice(dataDirectory, input) {
  const exercise = exerciseById(input?.id);
  if (!exercise) throw new Error("Unknown exercise.");
  const progress = await loadProgress(dataDirectory);
  const next = applyMark(progress, input);
  await saveProgress(dataDirectory, next);
  return next;
}
