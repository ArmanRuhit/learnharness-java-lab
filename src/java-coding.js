// Backend adapter for the native `java_coding` practice problem type (E4).
// processSubmission runs E1's verifier and returns bounded, factual JSON
// observations for the practice agent; it never grades or concludes.

import { validatePracticeCode } from "./policy.js";
import { verifyExercise } from "./verify.js";
import {
  CONTRACT_VERSION,
  JAVA_CODING_LABEL,
  JAVA_CODING_TOOL_DESCRIPTION,
  JAVA_CODING_TOOL_NAME,
  PROBLEM_TYPE_ID,
  javaCodingProblemSchema,
  javaCodingSubmissionSchema,
  validateJavaCodingProblem,
} from "./java-coding-contract.js";

const MAX_VISIBLE_ROWS = 40;
const MAX_MESSAGE = 2000;
const MAX_ROW_FIELD = 500;
const MAX_CHECK_DETAIL = 600;

function clip(value, limit) {
  if (typeof value !== "string") return undefined;
  return value.length > limit ? value.slice(0, limit) + "…" : value;
}

function withString(target, key, value, limit) {
  const clipped = clip(value, limit);
  if (clipped !== undefined && clipped !== "") target[key] = clipped;
  return target;
}

function rowObservation(row) {
  if (!row || typeof row !== "object") return null;
  const status = row.status === "pass" ? "pass" : "fail";
  const result = {
    label: typeof row.label === "string" ? clip(row.label, MAX_ROW_FIELD) : "",
    status,
  };
  if (status === "fail") {
    withString(result, "expected", row.expected, MAX_ROW_FIELD);
    withString(result, "actual", row.actual, MAX_ROW_FIELD);
    withString(result, "message", row.message, MAX_ROW_FIELD);
  }
  return result;
}

function suiteCounts(rows) {
  let passed = 0;
  let failed = 0;
  for (const row of rows) {
    if (row && row.status === "pass") passed++;
    else if (row && row.status === "fail") failed++;
  }
  return { passed, failed, total: passed + failed };
}

function visibleObservation(suite) {
  const rows = Array.isArray(suite?.rows) ? suite.rows : [];
  const observations = rows
    .slice(0, MAX_VISIBLE_ROWS)
    .map(rowObservation)
    .filter(Boolean);
  const result = {
    complete: suite?.complete === true,
    ...suiteCounts(rows),
    rows: observations,
  };
  if (rows.length > observations.length)
    result.rowsOmitted = rows.length - observations.length;
  const error = clip(suite?.error, MAX_MESSAGE);
  if (error) result.error = error;
  return result;
}

function hiddenObservation(suite) {
  const rows = Array.isArray(suite?.rows) ? suite.rows : [];
  const firstFailure = rows.find((row) => row && row.status === "fail");
  const result = {
    present: true,
    ran: true,
    complete: suite?.complete === true,
    ...suiteCounts(rows),
    firstFailure: firstFailure ? rowObservation(firstFailure) : null,
  };
  const error = clip(suite?.error, MAX_MESSAGE);
  if (error) result.error = error;
  return result;
}

function checksObservation(checks) {
  if (!Array.isArray(checks)) return [];
  return checks.map((check) => ({
    kind: typeof check?.kind === "string" ? check.kind : "",
    label: typeof check?.label === "string" ? clip(check.label, 200) : "",
    pass: check?.pass === true,
    detail:
      typeof check?.detail === "string"
        ? clip(check.detail, MAX_CHECK_DETAIL)
        : "",
  }));
}

export function buildJavaCodingObservation(result, { hasHidden = false } = {}) {
  const status =
    typeof result?.status === "string" ? result.status : "runtime_error";
  const observation = {
    kind: "java_coding_observation",
    version: 1,
    status,
  };
  withString(observation, "compiler", result?.compiler, 120);
  withString(observation, "javaVersion", result?.javaVersion, 80);
  if (status === "compile_error") {
    observation.message =
      clip(result?.message, MAX_MESSAGE) || "Compilation failed.";
    observation.visible = null;
    observation.hidden = hasHidden ? { present: true, ran: false } : null;
    observation.checks = [];
    return observation;
  }
  const suites = Array.isArray(result?.suites) ? result.suites : [];
  const visible = suites.find((suite) => suite?.kind === "visible");
  const hidden = suites.find((suite) => suite?.kind === "hidden");
  observation.visible = visible ? visibleObservation(visible) : null;
  observation.hidden = hasHidden
    ? hidden
      ? hiddenObservation(hidden)
      : { present: true, ran: false }
    : null;
  observation.checks = checksObservation(result?.checks);
  return observation;
}

function policyObservation(error, hasHidden) {
  const message =
    clip(
      error instanceof Error ? error.message : String(error ?? ""),
      MAX_MESSAGE,
    ) || "Submission rejected by the Java Lab policy.";
  return {
    kind: "java_coding_observation",
    version: 1,
    status: "policy_error",
    message,
    visible: null,
    hidden: hasHidden ? { present: true, ran: false } : null,
    checks: [],
  };
}

export async function processJavaSubmission(context) {
  const { problemId, input, submission, signal } = context ?? {};
  signal?.throwIfAborted();
  const payload = input?.payload ?? {};
  const hasHidden = Boolean(payload.hidden);
  try {
    validatePracticeCode(submission);
  } catch (error) {
    if (signal?.aborted) throw error;
    return policyObservation(error, hasHidden);
  }
  const exercise = {
    id: problemId || "java_coding",
    visible: payload.visible,
    hidden: payload.hidden,
    helpers: payload.helpers,
    checks: payload.checks,
  };
  const result = await verifyExercise(exercise, submission, {
    hidden: hasHidden,
    signal,
    approve: () => true,
  });
  signal?.throwIfAborted();
  return buildJavaCodingObservation(result, { hasHidden });
}

export const javaCodingProblemType = {
  id: PROBLEM_TYPE_ID,
  label: JAVA_CODING_LABEL,
  contractVersion: CONTRACT_VERSION,
  tool: {
    toolName: JAVA_CODING_TOOL_NAME,
    description: JAVA_CODING_TOOL_DESCRIPTION,
  },
  problemSchema: javaCodingProblemSchema,
  submissionSchema: javaCodingSubmissionSchema,
  validateProblem: (context) => validateJavaCodingProblem(context),
  processSubmission: processJavaSubmission,
};
