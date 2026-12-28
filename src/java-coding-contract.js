// Shared contract between the backend problem type and the frontend renderer.
// Keep this file free of Node imports: the frontend bundles it.

import { maxCode } from "./shared.js";

export const PROBLEM_TYPE_ID = "java_coding";
export const CONTRACT_VERSION = 1;
export const JAVA_CODING_TOOL_NAME = "java_coding";
export const JAVA_CODING_LABEL = "Java coding problem";

const maxStatement = 6000;
const maxTitle = 120;
const maxTestName = 80;
const maxTestSource = maxCode;
const maxHelpers = 4;
const maxHints = 6;
const maxHint = 400;
const maxConstraints = 10;
const maxConstraint = 300;
const maxChecks = 6;
const maxAssertionSites = 80;
const maxLayoutBytes = 1000000;

const javaId = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const checkCall = /\bCheck\.(?:eq|call|ok|close|run|throwsType)\s*\(/g;
const checkFinish = /Check\.finish\s*\(\s*\)\s*;/;
const packageDeclaration = /^\s*package\b/m;

const testSchema = {
  type: "object",
  additionalProperties: false,
  required: ["name", "code"],
  properties: {
    name: {
      type: "string",
      minLength: 1,
      maxLength: maxTestName,
      pattern: "^[A-Za-z_$][A-Za-z0-9_$]*$",
      description:
        "Public Java class name for the test (default package), e.g. SolutionTest. Must match the class declared in code.",
    },
    code: {
      type: "string",
      minLength: 1,
      maxLength: maxTestSource,
      description:
        "Complete Java test class in the default package using the injected Check helper. End with Check.finish(); and use at least one Check assertion.",
    },
  },
};

export const javaCodingProblemSchema = {
  type: "object",
  additionalProperties: false,
  required: ["title", "starter", "visible"],
  properties: {
    title: {
      type: "string",
      minLength: 1,
      maxLength: maxTitle,
      description: "Short lesson-facing title shown above the editor.",
    },
    starter: {
      type: "string",
      maxLength: maxCode,
      description:
        "Initial Java source shown in the editor. Use the expected Solution class so the tests can call it.",
    },
    visible: {
      ...testSchema,
      description:
        "Visible test class. Its expected/actual rows are shown to the learner and reported to the model with full detail.",
    },
    hidden: {
      ...testSchema,
      description:
        "Optional hidden test class. Only counts, the first mismatch and run errors are reported; never its source.",
    },
    hints: {
      type: "array",
      maxItems: maxHints,
      items: { type: "string", minLength: 1, maxLength: maxHint },
      description:
        "Optional progressive hints. The dock collects them in a collapsed section.",
    },
    constraints: {
      type: "array",
      maxItems: maxConstraints,
      items: { type: "string", minLength: 1, maxLength: maxConstraint },
      description: "Optional short constraints shown above the editor.",
    },
    helpers: {
      type: "array",
      maxItems: maxHelpers,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "code"],
        properties: {
          name: {
            type: "string",
            minLength: 5,
            maxLength: 84,
            pattern: "^[A-Za-z_$][A-Za-z0-9_$]*\\.java$",
            description:
              "Helper source file name including .java, e.g. Money.java. The public type name must match the file name.",
          },
          code: {
            type: "string",
            minLength: 1,
            maxLength: maxCode,
            description: "Complete helper source file in the default package.",
          },
        },
      },
      description:
        "Optional helper Java source files compiled beside Solution.",
    },
    checks: {
      type: "array",
      maxItems: maxChecks,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["kind", "label"],
        properties: {
          kind: {
            type: "string",
            enum: ["bytecode-not-contains", "layout-max-size"],
            description:
              "Structural check kind. bytecode-not-contains inspects learner bytecode with javap; layout-max-size measures a learner class with JOL in the sandbox.",
          },
          label: { type: "string", minLength: 1, maxLength: 120 },
          patterns: {
            type: "array",
            minItems: 1,
            maxItems: 20,
            items: { type: "string", minLength: 1, maxLength: 120 },
            description:
              "Required for bytecode-not-contains: javap text fragments that must be absent.",
          },
          message: {
            type: "string",
            maxLength: 300,
            description: "Optional failure message for bytecode-not-contains.",
          },
          className: {
            type: "string",
            minLength: 1,
            maxLength: maxTestName,
            pattern: "^[A-Za-z_$][A-Za-z0-9_$]*$",
            description:
              "Required for layout-max-size: learner class to measure, e.g. Snapshot.",
          },
          limit: {
            type: "integer",
            minimum: 1,
            maximum: maxLayoutBytes,
            description:
              "Required for layout-max-size: maximum instance bytes.",
          },
        },
      },
      description: "Optional structural checks run after the test suites.",
    },
  },
};

export const javaCodingSubmissionSchema = {
  type: "string",
  pattern: "\\S",
  maxLength: maxCode,
  description: "The learner's submitted Java source, untrimmed.",
};

export const JAVA_CODING_TOOL_DESCRIPTION =
  "Pose a native Java practice problem in the host dock. Use for Java-specific method tasks, bug fixes, constrained refactors and predict-then-verify exercises where code should run in Java Lab's sandbox. The host owns Submit and thinking; the learner's submission is compiled and tested with Java Lab's verifier, which returns factual observations only. Only the native conclude call grades the problem and reveals modelSolution.";

export const JAVA_CODING_INSTRUCTIONS = `Native Java coding problems: use the java_coding tool when the learner should write, fix or refactor Java code and sandboxed verification is useful. Do not use it for non-Java or purely conceptual questions. Fill the shared statement, mode, target (when useful) and modelSolution (a working solution revealed only by conclude), plus payload: title, starter, visible test class, optional hidden test class, hints, constraints, optional helpers and optional structural checks.

The learner receives the host's native dock with your statement, Java Lab's editor and one Submit button. Submit runs javac and the test classes inside the OS sandbox after the learner explicitly clicks it; it is the approval for this run. Do not ask for a separate confirmation.

Visible and hidden tests are default-package Java classes compiled with the learner's Solution and an injected Check helper. Available assertions:
- Check.eq("label", expected, actual)
- Check.ok("label", condition)
- Check.call("label", expected, () -> expression())
- Check.close("label", expected, actual, epsilon)
- Check.run("label", () -> { ... })
- Check.throwsType("label", SomeException.class, () -> { ... })
Always end each test class with Check.finish(); and include at least one Check assertion (up to ${maxAssertionSites} assertion call sites). Tests must be self-contained, deterministic, in the default package, and follow the sandbox policy (no file/network/process/reflection access, no System.exit, no package declarations).

Starter and helper source files must use the default package. Solution is the learner's file name; helpers are additional top-level public types with matching file names. Runtime failures and compile errors are observations, not exceptions you need to handle.

processSubmission returns a bounded JSON observation: status plus compiler/version, visible suite rows (label, pass/fail, expected, actual, message), hidden suite counts and only the first hidden mismatch, and structural check results. It never returns a final verdict or score. Read the observation, explain the concrete error or property to the learner, then call conclude with your assessment. Never paste hidden test source or hidden expected values to the learner; use only the first mismatch information given to you.`;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function checkName(name, label, errors) {
  if (!nonEmptyString(name) || name.length > maxTestName || !javaId.test(name))
    errors.push(
      `payload.${label}.name must be a valid Java class identifier (1-${maxTestName} characters).`,
    );
  else if (name === "Solution" || name === "Check")
    errors.push(`payload.${label}.name cannot be ${name}.`);
  return typeof name === "string" ? name : "";
}

function validateTest(test, label, errors) {
  if (!isRecord(test)) {
    errors.push(`payload.${label} must be an object with name and code.`);
    return null;
  }
  const name = checkName(test.name, label, errors);
  if (typeof test.code !== "string" || !test.code.trim()) {
    errors.push(`payload.${label}.code must be a non-empty Java test class.`);
    return { name };
  }
  if (test.code.length > maxTestSource)
    errors.push(
      `payload.${label}.code exceeds ${maxTestSource} characters; split the problem or tighten the tests.`,
    );
  if (packageDeclaration.test(test.code))
    errors.push(`payload.${label}.code must be in the default package.`);
  if (
    name &&
    !new RegExp(`\\bclass\\s+${escapeRegex(name)}\\b`).test(test.code)
  )
    errors.push(
      `payload.${label}.code must declare class ${name} (the class name and name field must match).`,
    );
  if (!checkFinish.test(test.code))
    errors.push(
      `payload.${label}.code must end with Check.finish(); so partial runs are detectable.`,
    );
  const assertions = test.code.match(checkCall) ?? [];
  if (assertions.length === 0)
    errors.push(
      `payload.${label}.code needs at least one Check assertion (eq, ok, call, close, run or throwsType).`,
    );
  else if (assertions.length > maxAssertionSites)
    errors.push(
      `payload.${label}.code has ${assertions.length} Check assertions; keep at most ${maxAssertionSites} call sites.`,
    );
  return { name };
}

function validateHelpers(helpers, reservedNames, errors) {
  if (helpers === undefined) return;
  if (!Array.isArray(helpers)) {
    errors.push("payload.helpers must be an array.");
    return;
  }
  if (helpers.length > maxHelpers)
    errors.push(`payload.helpers supports at most ${maxHelpers} helper files.`);
  const seen = new Set();
  for (const [index, helper] of helpers.entries()) {
    const label = `helpers[${index}]`;
    if (!isRecord(helper)) {
      errors.push(`payload.${label} must be an object with name and code.`);
      continue;
    }
    const fileName = typeof helper.name === "string" ? helper.name : "";
    const base = fileName.endsWith(".java")
      ? fileName.slice(0, -".java".length)
      : "";
    if (
      !fileName.endsWith(".java") ||
      !javaId.test(base) ||
      base === "Solution" ||
      base === "Check" ||
      reservedNames.has(base)
    )
      errors.push(
        `payload.${label}.name must be a unique helper file name such as Money.java (not Solution.java, Check.java or a test class).`,
      );
    else if (seen.has(fileName))
      errors.push(`payload.${label}.name duplicates ${fileName}.`);
    else seen.add(fileName);
    if (typeof helper.code !== "string" || !helper.code.trim()) {
      errors.push(`payload.${label}.code must be non-empty Java source.`);
      continue;
    }
    if (helper.code.length > maxCode)
      errors.push(`payload.${label}.code exceeds ${maxCode} characters.`);
    if (packageDeclaration.test(helper.code))
      errors.push(`payload.${label}.code must be in the default package.`);
    if (
      base &&
      !new RegExp(
        `\\b(?:class|interface|enum|record)\\s+${escapeRegex(base)}\\b`,
      ).test(helper.code)
    )
      errors.push(
        `payload.${label}.code must declare a top-level type named ${base} to match ${fileName}.`,
      );
  }
}

function validateChecks(checks, errors) {
  if (checks === undefined) return;
  if (!Array.isArray(checks)) {
    errors.push("payload.checks must be an array.");
    return;
  }
  if (checks.length > maxChecks)
    errors.push(`payload.checks supports at most ${maxChecks} checks.`);
  for (const [index, check] of checks.entries()) {
    const label = `checks[${index}]`;
    if (!isRecord(check)) {
      errors.push(`payload.${label} must be an object.`);
      continue;
    }
    if (!nonEmptyString(check.label) || check.label.length > maxTitle)
      errors.push(`payload.${label}.label must be a short non-empty label.`);
    if (check.kind === "bytecode-not-contains") {
      if (
        !Array.isArray(check.patterns) ||
        check.patterns.length === 0 ||
        check.patterns.length > 20 ||
        check.patterns.some(
          (pattern) =>
            typeof pattern !== "string" ||
            !pattern.trim() ||
            pattern.length > 120,
        )
      )
        errors.push(
          `payload.${label}.patterns must list 1-20 non-empty javap patterns.`,
        );
      if (
        check.message !== undefined &&
        (typeof check.message !== "string" || check.message.length > 300)
      )
        errors.push(`payload.${label}.message must be at most 300 characters.`);
      if (check.className !== undefined || check.limit !== undefined)
        errors.push(
          `payload.${label} is bytecode-not-contains; omit className and limit.`,
        );
    } else if (check.kind === "layout-max-size") {
      if (typeof check.className !== "string" || !javaId.test(check.className))
        errors.push(
          `payload.${label}.className must be a valid Java class name for layout-max-size.`,
        );
      if (
        !Number.isSafeInteger(check.limit) ||
        check.limit < 1 ||
        check.limit > maxLayoutBytes
      )
        errors.push(
          `payload.${label}.limit must be an integer from 1 to ${maxLayoutBytes}.`,
        );
      if (check.patterns !== undefined || check.message !== undefined)
        errors.push(
          `payload.${label} is layout-max-size; omit patterns and message.`,
        );
    } else
      errors.push(
        `payload.${label}.kind must be bytecode-not-contains or layout-max-size.`,
      );
  }
}

function validateStringList(value, field, maxItems, maxLength, errors) {
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    errors.push(`payload.${field} must be an array.`);
    return;
  }
  if (value.length > maxItems)
    errors.push(`payload.${field} supports at most ${maxItems} items.`);
  for (const [index, item] of value.entries()) {
    if (!nonEmptyString(item) || item.length > maxLength)
      errors.push(
        `payload.${field}[${index}] must be a non-empty string of at most ${maxLength} characters.`,
      );
  }
}

/**
 * Synchronous, side-effect-free validation for the practice agent's pose call.
 * Schema validation runs first in the host; this adds semantic guards that
 * keep agent-authored tests compilable in shape and bounded in size.
 */
export function validateJavaCodingProblem(context) {
  const errors = [];
  const input = context?.input;
  if (!isRecord(input)) return ["Problem input must be an object."];
  if (!nonEmptyString(input.statement))
    errors.push("statement must be a non-empty string.");
  else if (input.statement.length > maxStatement)
    errors.push(`statement exceeds ${maxStatement} characters.`);
  if (typeof input.modelSolution !== "string" || !input.modelSolution.trim())
    errors.push("modelSolution must be a non-empty Java solution.");
  else if (input.modelSolution.length > maxCode)
    errors.push(`modelSolution exceeds ${maxCode} characters.`);
  const payload = input.payload;
  if (!isRecord(payload)) {
    errors.push("payload must be an object.");
    return errors;
  }
  if (!nonEmptyString(payload.title) || payload.title.length > maxTitle)
    errors.push(`payload.title must be 1-${maxTitle} characters.`);
  if (typeof payload.starter !== "string")
    errors.push("payload.starter must be a Java source string.");
  else if (payload.starter.length > maxCode)
    errors.push(`payload.starter exceeds ${maxCode} characters.`);
  const visible = validateTest(payload.visible, "visible", errors);
  const hidden =
    payload.hidden === undefined
      ? null
      : validateTest(payload.hidden, "hidden", errors);
  if (visible?.name && hidden?.name && visible.name === hidden.name)
    errors.push("payload.hidden.name must differ from payload.visible.name.");
  const reservedNames = new Set([visible?.name, hidden?.name].filter(Boolean));
  validateHelpers(payload.helpers, reservedNames, errors);
  validateStringList(payload.hints, "hints", maxHints, maxHint, errors);
  validateStringList(
    payload.constraints,
    "constraints",
    maxConstraints,
    maxConstraint,
    errors,
  );
  validateChecks(payload.checks, errors);
  return errors;
}
