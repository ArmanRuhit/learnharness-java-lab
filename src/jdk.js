import { spawn, spawnSync } from "node:child_process";
import {
  access,
  mkdtemp,
  readdir,
  realpath,
  rm,
  stat,
  mkdir,
} from "node:fs/promises";
import { constants as fsConstants, existsSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";

export const minJavaMajor = 21;

async function isExecutable(path) {
  try {
    await access(path, fsConstants.X_OK);
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

async function listDir(path) {
  try {
    return await readdir(path);
  } catch {
    return [];
  }
}

function majorOf(version) {
  const match = /^(\d+)(?:\.(\d+))?/.exec(version ?? "");
  if (!match) return 0;
  return match[1] === "1" ? Number(match[2]) : Number(match[1]);
}

/** Environment for local compile/inspect tools. Keeps user JVM option variables out. */
export function cleanEnv(dir, extra = {}) {
  const env = {
    LANG: "C",
    LC_ALL: "C",
    TZ: "UTC",
    HOME: dir,
    TMPDIR: dir,
    TMP: dir,
    TEMP: dir,
  };
  for (const key of [
    "PATH",
    "SystemRoot",
    "SYSTEMROOT",
    "ProgramFiles",
    "ProgramFiles(x86)",
    "SDKROOT",
    "DEVELOPER_DIR",
  ]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return { ...env, ...extra };
}

/** Replace private paths before text is shown to a learner or sent to a model. */
export function scrub(text, paths = {}) {
  let value = String(text ?? "");
  const replacements = [];
  if (paths.dir) replacements.push([paths.dir, "<temp>"]);
  if (paths.jdk?.home) replacements.push([paths.jdk.home, "<jdk>"]);
  replacements.sort((a, b) => b[0].length - a[0].length);
  for (const [from, to] of replacements) value = value.replaceAll(from, to);
  value = value.replace(
    /(?:\/Users\/|\/home\/|[A-Za-z]:\\Users\\)[^/\\\n]+/g,
    "<home>",
  );
  return value.trim();
}

/**
 * Run a local program without a shell. Resolves for any completed process;
 * rejects only for spawn failures, cancellation, timeout or output overflow.
 */
export function exec(program, args, options = {}) {
  const {
    input = "",
    cwd,
    env,
    signal,
    timeoutMs = 15000,
    maxOutputBytes = 4 * 1024 * 1024,
    notFoundMessage,
    timeoutMessage,
    overflowMessage,
  } = options;
  signal?.throwIfAborted();
  return new Promise((resolvePromise, reject) => {
    let child;
    try {
      child = spawn(program, args, {
        cwd,
        env,
        windowsHide: true,
        shell: false,
        stdio: ["pipe", "pipe", "pipe"],
      });
    } catch (error) {
      reject(
        new Error(
          notFoundMessage || `Could not start ${program}: ${error.message}`,
        ),
      );
      return;
    }
    let failure = null;
    let bytes = 0;
    const stdout = [];
    const stderr = [];
    const stop = (message) => {
      failure ??= new Error(message);
      try {
        child.kill("SIGKILL");
      } catch {
        /* already gone */
      }
    };
    const cancel = () => stop("Java Lab request cancelled.");
    signal?.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(
      () =>
        stop(
          timeoutMessage ||
            `The process exceeded ${Math.max(1, Math.round(timeoutMs / 1000))} seconds and was stopped.`,
        ),
      timeoutMs,
    );
    for (const [stream, chunks] of [
      [child.stdout, stdout],
      [child.stderr, stderr],
    ]) {
      stream.on("data", (chunk) => {
        bytes += chunk.length;
        if (bytes > maxOutputBytes)
          stop(
            overflowMessage || "Output limit exceeded. Simplify the example.",
          );
        else chunks.push(chunk);
      });
    }
    child.on("error", (error) => {
      failure ??= new Error(
        notFoundMessage ||
          (error.code === "ENOENT"
            ? `Could not find ${program}.`
            : `Could not launch ${program} (${error.code}).`),
      );
    });
    child.stdin.on("error", (error) => {
      if (error.code !== "EPIPE")
        stop("Could not send input to " + basename(program) + ".");
    });
    child.stdin.end(input);
    child.on("close", (code, exitSignal) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      if (failure) {
        reject(failure);
        return;
      }
      resolvePromise({
        code,
        signal: exitSignal,
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
      });
    });
  });
}

async function collectCandidates() {
  const list = [];
  const seen = new Set();
  const add = (home) => {
    if (!home) return;
    const absolute = resolve(home);
    if (!seen.has(absolute)) {
      seen.add(absolute);
      list.push(absolute);
    }
  };
  add(process.env.JAVA_HOME);
  for (const dir of (process.env.PATH || "").split(delimiter)) {
    if (!dir) continue;
    const absolute = resolve(dir);
    if (
      !existsSync(join(absolute, "java")) &&
      !existsSync(join(absolute, "javac"))
    )
      continue;
    if (basename(absolute) === "bin") add(dirname(absolute));
    else add(absolute);
  }
  if (process.platform === "darwin") {
    try {
      const result = spawnSync("/usr/libexec/java_home", [], {
        encoding: "utf8",
        timeout: 5000,
      });
      if (result.status === 0 && result.stdout.trim())
        add(result.stdout.trim());
    } catch {
      /* stubs unavailable: keep other candidates */
    }
  }
  const sdkman = join(homedir(), ".sdkman", "candidates", "java");
  add(join(sdkman, "current"));
  for (const entry of await listDir(sdkman)) add(join(sdkman, entry));
  add("/usr/lib/jvm/default");
  for (const entry of await listDir("/usr/lib/jvm"))
    add(join("/usr/lib/jvm", entry));
  for (const entry of await listDir("/Library/Java/JavaVirtualMachines"))
    add(join("/Library/Java/JavaVirtualMachines", entry, "Contents", "Home"));
  for (const entry of await listDir("/opt/homebrew/opt")) {
    if (!entry.startsWith("openjdk")) continue;
    add(
      join(
        "/opt/homebrew/opt",
        entry,
        "libexec",
        "openjdk.jdk",
        "Contents",
        "Home",
      ),
    );
    add(join("/opt/homebrew/opt", entry));
  }
  return list;
}

async function inspectCandidate(home) {
  const java = join(home, "bin", "java");
  if (!(await isExecutable(java))) return null;
  let result;
  try {
    result = await exec(java, ["-XshowSettings:properties", "-version"], {
      env: cleanEnv(tmpdir()),
      timeoutMs: 8000,
      maxOutputBytes: 256 * 1024,
    });
  } catch {
    return null;
  }
  const properties = result.stderr + "\n" + result.stdout;
  const property = (name) =>
    properties
      .match(new RegExp("^\\s*" + name + " = (.+)$", "m"))?.[1]
      ?.trim() ?? "";
  const reportedHome = property("java.home");
  const version = property("java.version");
  if (!reportedHome || !version) return null;
  let realHome;
  try {
    realHome = await realpath(reportedHome);
  } catch {
    return null;
  }
  const javac = join(realHome, "bin", "javac");
  const javap = join(realHome, "bin", "javap");
  if (!(await isExecutable(join(realHome, "bin", "java")))) return null;
  if (!(await isExecutable(javac)) || !(await isExecutable(javap)))
    return { rejected: "no JDK tools (javac/javap) in " + realHome };
  const major = majorOf(version);
  if (major < minJavaMajor)
    return {
      rejected:
        "Java " +
        version +
        " at " +
        realHome +
        " is older than " +
        minJavaMajor,
    };
  let compiler = "javac " + version;
  try {
    const checked = await exec(javac, ["-version"], {
      env: cleanEnv(tmpdir()),
      timeoutMs: 8000,
      maxOutputBytes: 64 * 1024,
    });
    const line = (checked.stdout || checked.stderr).trim().split(/\r?\n/)[0];
    if (line) compiler = line.slice(0, 120);
  } catch {
    /* keep the version-derived label */
  }
  return {
    home: realHome,
    java: join(realHome, "bin", "java"),
    javac,
    javap,
    version,
    major,
    vendor: property("java.vendor"),
    vm: property("java.vm.name"),
    compiler,
  };
}

async function findJdk() {
  const rejected = [];
  for (const candidate of await collectCandidates()) {
    const inspected = await inspectCandidate(candidate);
    if (!inspected) continue;
    if (inspected.rejected) {
      rejected.push(inspected.rejected);
      continue;
    }
    return inspected;
  }
  const detail = rejected.length ? " Found: " + rejected.join("; ") + "." : "";
  throw new Error(
    `Java Lab needs a JDK ${minJavaMajor} or newer (java, javac and javap). ` +
      "Install one, make it visible through JAVA_HOME or PATH, then restart LearnHarness." +
      detail,
  );
}

let cachedJdk = null;

export function detectJdk() {
  if (!cachedJdk) {
    cachedJdk = findJdk().catch((error) => {
      cachedJdk = null;
      throw error;
    });
  }
  return cachedJdk;
}

export function resetJdkCache() {
  cachedJdk = null;
}

let active = 0;

/**
 * Run work inside a fresh temporary directory with a detected JDK.
 * At most three analyses run at once so a burst cannot exhaust the machine.
 */
export async function withJdk(signal, work) {
  signal?.throwIfAborted();
  if (active >= 3)
    throw new Error("Java Lab is busy. Retry after another analysis finishes.");
  active++;
  let dir;
  try {
    const jdk = await detectJdk();
    dir = await mkdtemp(join(tmpdir(), "java-lab-"));
    return await work({ jdk, dir });
  } finally {
    active--;
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}

/**
 * Compile Java sources with javac. Annotation processing is disabled by default,
 * because annotation processors are user code running at compile time.
 */
export async function compileJava(
  { jdk, dir },
  files,
  {
    release,
    output = "classes",
    args = [],
    proc = "none",
    signal,
    timeoutMs = 20000,
  } = {},
) {
  const classes = typeof output === "string" ? join(dir, output) : output;
  await mkdir(classes, { recursive: true });
  const argv = [
    "-proc:" + proc,
    "-encoding",
    "UTF-8",
    "-nowarn",
    "-d",
    classes,
    ...(release ? ["--release", String(release)] : []),
    ...args,
    ...files,
  ];
  const result = await exec(jdk.javac, argv, {
    cwd: dir,
    env: cleanEnv(dir),
    signal,
    timeoutMs,
    maxOutputBytes: 1024 * 1024,
    notFoundMessage:
      "javac was not found. Install a JDK 21+, make it visible on the app PATH and restart LearnHarness.",
    timeoutMessage: "Compilation exceeded 20 seconds. Try a smaller snippet.",
    overflowMessage: "Compiler output limit exceeded. Simplify the example.",
  });
  const warnings = scrub(result.stderr, { dir, jdk });
  if (result.code !== 0)
    throw new Error(
      scrub(result.stderr || result.stdout || "javac failed.", { dir, jdk }) ||
        "javac failed.",
    );
  return { classes, warnings };
}

/** Names of top-level classes in a compiled output directory (default package). */
export async function topLevelClasses(classesDir) {
  let entries;
  try {
    entries = await readdir(classesDir, { recursive: true });
  } catch {
    return [];
  }
  return entries
    .map((entry) => entry.split("\\").join("/"))
    .filter((entry) => entry.endsWith(".class") && !entry.includes("$"))
    .map((entry) => entry.slice(0, -".class".length).split("/").join("."))
    .sort();
}

export async function findMainClass(state, classesDir, signal) {
  const { jdk, dir } = state;
  for (const name of await topLevelClasses(classesDir)) {
    const result = await exec(
      jdk.javap,
      ["-p", "-classpath", classesDir, name],
      {
        cwd: dir,
        env: cleanEnv(dir),
        signal,
        timeoutMs: 15000,
        maxOutputBytes: 512 * 1024,
      },
    );
    if (
      result.code === 0 &&
      /public static void main\(java\.lang\.String\[\]\);/.test(result.stdout)
    )
      return name;
  }
  throw new Error(
    "No class with `public static void main(String[] args)` was found. Add a main method to one top-level class.",
  );
}
