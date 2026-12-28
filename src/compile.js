import { mkdir, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { cleanEnv, compileJava, exec, scrub, topLevelClasses } from "./jdk.js";
import { sourceFileName } from "./javasource.js";
import { runRestricted } from "./sandbox.js";
import { pluginAssets } from "./assets.js";

function clip(text, limit) {
  return text.length <= limit ? text : text.slice(0, limit) + "\n… [clipped]";
}

async function writeSource(dir, code, fallback) {
  const srcDir = join(dir, "src");
  await mkdir(srcDir, { recursive: true });
  const file = join(srcDir, sourceFileName(code, fallback));
  await writeFile(file, code, "utf8");
  return file;
}

/** java_bytecode: compile and disassemble top-level classes with javap. */
export async function analyzeBytecode(state, input, signal) {
  const { jdk, dir } = state;
  const file = await writeSource(dir, input.code, "BytecodeSample");
  const { classes, warnings } = await compileJava(state, [file], {
    release: input.release,
    signal,
  });
  const names = await topLevelClasses(classes);
  if (!names.length) throw new Error("javac produced no class files.");
  const notes = [];
  if (names.length > 8)
    notes.push("Only the first 8 top-level classes are shown.");
  if (warnings) notes.push(warnings);
  const outputs = [];
  for (const name of names.slice(0, 8)) {
    const disassembled = await exec(
      jdk.javap,
      ["-p", "-c", "-classpath", classes, name],
      {
        cwd: dir,
        env: cleanEnv(dir),
        signal,
        timeoutMs: 15000,
        maxOutputBytes: 2 * 1024 * 1024,
        notFoundMessage:
          "javap was not found. Install a JDK 21+ and restart LearnHarness.",
      },
    );
    if (disassembled.code !== 0)
      throw new Error(
        scrub(disassembled.stderr || disassembled.stdout || "javap failed.", {
          dir,
          jdk,
        }),
      );
    const verbose = await exec(jdk.javap, ["-v", "-classpath", classes, name], {
      cwd: dir,
      env: cleanEnv(dir),
      signal,
      timeoutMs: 15000,
      maxOutputBytes: 2 * 1024 * 1024,
    });
    const major = Number(
      /major version:\s*(\d+)/.exec(verbose.stdout)?.[1] ?? 0,
    );
    outputs.push({
      name,
      javap: clip(disassembled.stdout.trim(), 9000),
      major,
      javaRelease: major ? major - 44 : null,
    });
  }
  return {
    release: input.release,
    outputs,
    warning: notes.join(" ") || undefined,
  };
}

/** java_types: resolve JAVA_LAB markers and var declarations with javac's API. */
export async function analyzeTypes(state, input, signal) {
  const { jdk, dir } = state;
  const assets = pluginAssets();
  const file = await writeSource(dir, input.code, "TypesSample");
  const result = await exec(
    jdk.java,
    [
      "-XX:-UsePerfData",
      "-XX:+DisableAttachMechanism",
      "-cp",
      assets.jar,
      "javalab.TypeProbe",
      file,
    ],
    {
      cwd: dir,
      env: cleanEnv(dir),
      signal,
      timeoutMs: 25000,
      maxOutputBytes: 1024 * 1024,
      timeoutMessage:
        "Type inspection exceeded 25 seconds. Try a smaller snippet.",
    },
  );
  if (result.code !== 0)
    throw new Error(
      scrub(result.stderr || result.stdout || "Type inspection failed.", {
        dir,
        jdk,
      }) || "Type inspection failed.",
    );
  let parsed;
  try {
    parsed = JSON.parse(result.stdout.trim().split(/\r?\n/).pop() ?? "");
  } catch {
    throw new Error("Could not read the type probe output.");
  }
  if (Array.isArray(parsed.errors) && parsed.errors.length)
    throw new Error(parsed.errors.join("\n"));
  const rows = Array.isArray(parsed.rows) ? parsed.rows : [];
  if (!rows.length)
    throw new Error(
      "Add at least one JAVA_LAB(expression); statement or a var declaration inside a method.",
    );
  const clipped = rows.length > 40;
  return {
    rows: rows.slice(0, 40),
    warning: clipped
      ? "Only the first 40 types are shown. Use fewer markers or var declarations."
      : undefined,
  };
}

/** Parse the textual output of JOL's ClassLayout.toPrintable(). */
export function parseJol(raw, recordName) {
  const rows = [];
  let size = null;
  let internalLoss = null;
  let externalLoss = null;
  let inTable = false;
  for (const line of raw.split(/\r?\n/)) {
    let match = /^Instance size:\s+(\d+)\s+bytes/.exec(line);
    if (match) {
      size = Number(match[1]);
      continue;
    }
    match =
      /^Space losses:\s+(\d+)\s+bytes internal\s*\+\s*(\d+)\s+bytes external\s*=\s*(\d+)\s+bytes total/.exec(
        line,
      );
    if (match) {
      internalLoss = Number(match[1]);
      externalLoss = Number(match[2]);
      continue;
    }
    if (/^\s*OFF\s+SZ\s+TYPE\s+DESCRIPTION\s+VALUE\s*$/.test(line)) {
      inTable = true;
      continue;
    }
    if (!inTable) continue;
    if (/^Instance size:/.test(line)) {
      inTable = false;
      continue;
    }
    match = /^\s*(\d+)\s+(\d+)\s+(\S.*?)\s*$/.exec(line);
    if (!match) continue;
    const offset = Number(match[1]);
    const width = Number(match[2]);
    let rest = match[3].trim();
    if (rest.startsWith("(object header")) {
      rows.push({
        kind: "header",
        offset,
        size: width,
        label: rest.replace(/\s+N\/A$/, "").trim(),
      });
      continue;
    }
    const gap = /^\((alignment\/padding gap|object alignment gap)\)/.exec(rest);
    if (gap) {
      rows.push({
        kind: "gap",
        offset,
        size: width,
        label:
          gap[1] === "object alignment gap"
            ? "Object alignment gap"
            : "Alignment/padding gap",
      });
      continue;
    }
    rest = rest.replace(/\s+N\/A$/, "").trim();
    const field = /^(\S+)\s+(\S+)$/.exec(rest);
    if (!field) continue;
    const type = field[1];
    const qualified = field[2];
    const member = qualified.slice(qualified.lastIndexOf(".") + 1);
    rows.push({
      kind: "field",
      offset,
      size: width,
      type,
      member,
      label: qualified,
    });
  }
  if (size === null) throw new Error("JOL did not report an instance size.");
  if (!rows.some((row) => row.kind === "field"))
    throw new Error("JOL reported no instance fields for this type.");
  return {
    record: recordName,
    size,
    internalLoss,
    externalLoss,
    totalLoss:
      internalLoss !== null && externalLoss !== null
        ? internalLoss + externalLoss
        : null,
    entries: rows,
  };
}

/** java_layout: compile then print the HotSpot layout with JOL in the sandbox. */
export async function analyzeLayout(state, input, signal) {
  const { jdk, dir } = state;
  const assets = pluginAssets();
  const typeName = input.record;
  const file = await writeSource(dir, input.code, typeName);
  const { classes, warnings } = await compileJava(state, [file], { signal });
  // JOL loads the class without initializing it; the JVM still runs in the sandbox.
  const cp = [assets.jol, assets.jar, classes].join(delimiter);
  const result = await runRestricted(jdk, dir, {
    readPaths: [assets.jol, assets.jar, classes],
    args: [
      input.compressedOops
        ? "-XX:+UseCompressedOops"
        : "-XX:-UseCompressedOops",
      input.compressedClassPointers
        ? "-XX:+UseCompressedClassPointers"
        : "-XX:-UseCompressedClassPointers",
      "-Xmx128m",
      "-cp",
      cp,
      "javalab.JolProbe",
      typeName,
    ],
    signal,
    timeoutMs: 8000,
    maxOutputBytes: 128 * 1024,
    timeoutMessage: "Layout inspection exceeded 8 seconds and was stopped.",
  });
  if (result.code !== 0) {
    if (/ClassNotFoundException/.test(result.stderr + result.stdout))
      throw new Error(
        `No top-level class or record named ${typeName} was loaded. Check the record name.`,
      );
    const useful = scrub(result.stderr || result.stdout, { dir, jdk });
    throw new Error(useful || "JOL could not inspect this layout.");
  }
  const raw = result.stdout
    .split(/\r?\n/)
    .filter((line) => !line.startsWith("# WARNING"))
    .join("\n")
    .trim();
  return {
    ...parseJol(raw, typeName),
    compressedOops: input.compressedOops,
    compressedClassPointers: input.compressedClassPointers,
    raw,
    warning: warnings || undefined,
  };
}
