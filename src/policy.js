import { tools, releases, maxCode } from "./shared.js";
import { cacheOptions } from "./models.js";
import { stripJavaNoise, topLevelTypes } from "./javasource.js";

const CONTROL = /[\0\u2028-\u202e\u2066-\u2069]/;
const PACKAGE_DECLARATION = /^\s*package\s+[\w.]+\s*;/m;
const IMPORT_DECLARATION =
  /\bimport\s+(?:static\s+)?([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*(?:\.\*)?)\s*;/g;

// Packages that could reach files, the network, the process table or JVM internals
// from an approved runtime exercise. The OS sandbox is the real boundary; this
// policy keeps teaching snippets simple and gives clear early feedback.
const RUNTIME_BLOCKED_IMPORTS = [
  "java.io.",
  "java.nio.",
  "java.net.",
  "java.lang.reflect.",
  "java.lang.invoke.",
  "java.lang.instrument.",
  "java.util.prefs.",
  "java.rmi.",
  "java.security.",
  "javax.",
  "jdk.",
  "sun.",
  "com.sun.",
];
const RUNTIME_BLOCKED_TOKENS =
  /\b(?:Runtime|ProcessBuilder|ProcessImpl|Class\.forName|MethodHandles?|Unsafe|URLClassLoader|ScriptEngine|System\.(?:load|loadLibrary|setSecurityManager)|java\.io|java\.nio|java\.net|java\.lang\.reflect|java\.lang\.invoke|jdk\.internal|sun\.misc)\b/;

function checkRuntimeImports(cleanCode) {
  for (const [, name] of cleanCode.matchAll(IMPORT_DECLARATION)) {
    for (const prefix of RUNTIME_BLOCKED_IMPORTS) {
      if (name === prefix.slice(0, -1) || name.startsWith(prefix))
        throw new Error(
          `Runtime labs cannot import ${name}. File, network, reflection and process APIs are blocked.`,
        );
    }
  }
  const blocked = RUNTIME_BLOCKED_TOKENS.exec(cleanCode);
  if (blocked)
    throw new Error(
      `${blocked[0]} is not available in runtime labs. File, network, reflection and process APIs are blocked.`,
    );
}

/**
 * Validate and normalize a lab request. Throws a learner-readable Error.
 * Language-server style option lists stay enumerated; no compiler arguments
 * or file paths are accepted from the caller.
 */
export function validate(input) {
  const {
    tool,
    code,
    release = "21",
    record,
    compressedOops = true,
    compressedClassPointers = true,
  } = input ?? {};
  if (typeof tool !== "string" || !Object.hasOwn(tools, tool))
    throw new Error("Choose a Java Lab.");
  if (typeof code !== "string" || !code.trim() || code.length > maxCode)
    throw new Error(`Supply 1 to ${maxCode} characters of Java.`);
  if (CONTROL.test(code))
    throw new Error(
      "Remove control characters or unusual line separators from the snippet.",
    );
  const clean = stripJavaNoise(code);
  if (PACKAGE_DECLARATION.test(clean))
    throw new Error(
      "Remove the package declaration. Java Lab snippets live in the default package.",
    );
  if (!releases.includes(String(release)))
    throw new Error("Choose Java 21, 17, 11 or 8 as the release.");
  if (
    typeof compressedOops !== "boolean" ||
    typeof compressedClassPointers !== "boolean"
  )
    throw new Error(
      "Compressed oops and compressed class pointers must be booleans.",
    );

  // Imports: only JDK packages. Scan code with comments and literals blanked so
  // a second import on one line cannot slip past an anchored line check.
  for (const [, name] of clean.matchAll(IMPORT_DECLARATION)) {
    if (!name.startsWith("java."))
      throw new Error(
        `Only JDK imports starting with java. are supported (found ${name}).`,
      );
  }

  const normalized = {
    tool,
    code,
    release: String(release),
    compressedOops,
    compressedClassPointers,
    record: typeof record === "string" ? record.trim() : "",
    lineSize: input?.lineSize,
    sets: input?.sets,
    ways: input?.ways,
  };

  if (tool === "java_layout") {
    if (
      !/^[A-Za-z_$][\w$]*$/.test(normalized.record) ||
      normalized.record.length > 100
    )
      throw new Error(
        "Enter the simple name of a top-level class or record, such as Sample.",
      );
    const types = topLevelTypes(code);
    if (!types.length)
      throw new Error(
        "Define a top-level class or record in the snippet first.",
      );
    if (!types.some((type) => type.name === normalized.record))
      throw new Error(
        `The snippet does not define a top-level type named ${normalized.record}.`,
      );
  }

  if (tool === "java_types") {
    if (!topLevelTypes(code).length)
      throw new Error(
        "Write the marker inside a class, for example: class Demo { void f() { JAVA_LAB(1 + 2); } }",
      );
    const markers = code.match(/\bJAVA_LAB\s*\(/g) ?? [];
    if (markers.length > 12)
      throw new Error(
        "Use at most 12 JAVA_LAB(expression) markers per snippet.",
      );
  }

  if (tool === "java_exceptions") {
    checkRuntimeImports(clean);
    if (!/\bstatic\s+void\s+main\s*\(/.test(clean))
      throw new Error(
        "Write a complete program with a static void main method.",
      );
  }

  if (tool === "java_resources") {
    checkRuntimeImports(clean);
    if (!/\bstatic\s+void\s+main\s*\(/.test(clean))
      throw new Error(
        "Write a complete program with a static void main method.",
      );
  }

  if (tool === "java_benchmark") {
    if (/\bimport\s/.test(clean) || /\bpackage\s+[\w.]+\s*;/.test(clean))
      throw new Error(
        "Supply only the two static method definitions; imports and packages are not supported in benchmarks.",
      );
    if (/\bmain\s*\(/.test(code))
      throw new Error(
        "Do not include a main method. JMH supplies its own harness.",
      );
    if (/\bnative\b/.test(code))
      throw new Error("Native methods cannot be benchmarked here.");
    if (
      !/\bstatic\s+long\s+a\s*\(\s*long\s+[A-Za-z_$][\w$]*\s*\)/.test(code) ||
      !/\bstatic\s+long\s+b\s*\(\s*long\s+[A-Za-z_$][\w$]*\s*\)/.test(code)
    )
      throw new Error(
        "Define static long a(long x) and static long b(long x). Supply only those two method definitions.",
      );
  }

  if (
    tool === "java_bytecode" ||
    tool === "java_layout" ||
    tool === "java_types"
  ) {
    if (tool !== "java_types" && !topLevelTypes(code).length)
      throw new Error(
        "Define at least one top-level class, interface, record or enum.",
      );
  }

  if (tool === "java_cache") {
    for (const [key, allowed] of Object.entries(cacheOptions)) {
      const value = normalized[key] ?? { lineSize: 64, sets: 4, ways: 1 }[key];
      if (!allowed.includes(value))
        throw new Error(`${key} must be one of ${allowed.join(", ")}.`);
      normalized[key] = value;
    }
  }

  return normalized;
}

/**
 * Policy for the solution code a learner writes in a Practice exercise.
 * Same runtime restrictions as approved lab runs, plus System.exit is blocked
 * so a solution cannot end the test program before the checks finish.
 */
export function validatePracticeCode(code) {
  if (typeof code !== "string" || !code.trim() || code.length > maxCode)
    throw new Error(`Supply 1 to ${maxCode} characters of Java.`);
  if (CONTROL.test(code))
    throw new Error(
      "Remove control characters or unusual line separators from the snippet.",
    );
  const clean = stripJavaNoise(code);
  if (PACKAGE_DECLARATION.test(clean))
    throw new Error(
      "Remove the package declaration. Practice solutions live in the default package.",
    );
  if (!topLevelTypes(code).length)
    throw new Error(
      "Write a top-level class (keep the class name from the starter code).",
    );
  for (const [, name] of clean.matchAll(IMPORT_DECLARATION)) {
    if (!name.startsWith("java."))
      throw new Error(
        `Only JDK imports starting with java. are supported (found ${name}).`,
      );
  }
  checkRuntimeImports(clean);
  if (/\bSystem\s*\.\s*exit\b/.test(clean))
    throw new Error(
      "System.exit is not allowed in exercises. Return from the method instead.",
    );
  return code;
}
