import { access, mkdir } from "node:fs/promises";
import { constants as fsConstants, existsSync } from "node:fs";
import { join } from "node:path";
import { exec } from "./jdk.js";

const BWRAP = "/usr/bin/bwrap";
const SANDBOX_EXEC = "/usr/bin/sandbox-exec";

const exists = (path) => existsSync(path);

export function sandboxKind() {
  if (process.platform === "linux" && exists(BWRAP)) return "bwrap";
  if (process.platform === "darwin" && exists(SANDBOX_EXEC))
    return "sandbox-exec";
  return null;
}

export function sandboxHelp() {
  return (
    "Runtime exercises need Bubblewrap (/usr/bin/bwrap) on Linux or /usr/bin/sandbox-exec on macOS. " +
    "Install bubblewrap on Linux. Without a sandbox only compile-time and simulation labs are available."
  );
}

function macProfile(jdk, readPaths, writeDir) {
  const quote = (value) => JSON.stringify(String(value));
  const reads = [
    `(subpath ${quote(jdk.home)})`,
    `(subpath "/System/Library")`,
    `(subpath "/usr/lib")`,
    `(literal "/dev/null")`,
    `(literal "/dev/urandom")`,
    `(subpath ${quote(writeDir)})`,
    ...readPaths.map((path) => `(subpath ${quote(path)})`),
  ];
  return [
    "(version 1)",
    "(deny default)",
    '(import "dyld-support.sb")',
    '(allow process-exec (literal (param "BIN")))',
    "(allow process-fork)",
    "(allow sysctl-read)",
    "(allow mach-lookup)",
    "(allow signal (target self))",
    "(allow file-read* " + reads.join(" ") + ")",
    `(allow file-write* (subpath ${quote(writeDir)}) (literal "/dev/null"))`,
  ].join("\n");
}

/**
 * Run the JDK's java executable with OS restrictions.
 *
 * readPaths are host files or directories the program may read (classes, jars).
 * The sandbox gets no network, no writable host paths except a private scratch
 * directory, and a small fixed environment. Every run has its own timeout and
 * output cap. Throws when no supported sandbox exists on this platform.
 */
export async function runRestricted(
  jdk,
  dir,
  {
    readPaths = [],
    args,
    signal,
    timeoutMs = 4000,
    maxOutputBytes = 65536,
    env = {},
    timeoutMessage = "Program exceeded 4 seconds and was stopped.",
    overflowMessage = "Program output limit exceeded. Simplify the example.",
    allowWrite = false,
  },
) {
  const kind = sandboxKind();
  if (!kind) throw new Error(sandboxHelp());
  const jtmp = join(dir, "jtmp");
  await mkdir(jtmp, { recursive: true });
  const privateArgs = [
    "-Djava.io.tmpdir=" + jtmp,
    "-XX:-UsePerfData",
    "-XX:+DisableAttachMechanism",
  ];

  if (kind === "bwrap") {
    const argv = [
      "--die-with-parent",
      "--unshare-all",
      "--new-session",
      "--cap-drop",
      "ALL",
      "--proc",
      "/proc",
      "--dev",
      "/dev",
      "--tmpfs",
      "/tmp",
      "--chdir",
      "/tmp",
    ];
    for (const systemPath of ["/usr", "/lib", "/lib64", "/bin"]) {
      if (exists(systemPath)) argv.push("--ro-bind", systemPath, systemPath);
    }
    if (exists("/etc/ld.so.cache"))
      argv.push("--ro-bind", "/etc/ld.so.cache", "/etc/ld.so.cache");
    const binds = new Set([jdk.home, ...readPaths.filter(Boolean)]);
    for (const path of binds) {
      // Paths under /usr are already covered by the system read-only bind.
      if (path === "/usr" || path.startsWith("/usr/")) continue;
      argv.push("--ro-bind", path, path);
    }
    argv.push("--bind", jtmp, jtmp);
    if (allowWrite) argv.push("--bind", dir, dir);
    for (const [key, value] of Object.entries({
      LANG: "C",
      LC_ALL: "C",
      TZ: "UTC",
      HOME: "/tmp",
      TMPDIR: jtmp,
      TMP: jtmp,
      TEMP: jtmp,
      ...env,
    }))
      argv.push("--setenv", key, value);
    argv.push(jdk.java, ...privateArgs, ...args);
    try {
      return await exec(BWRAP, argv, {
        env: { PATH: "/usr/bin:/bin", LANG: "C" },
        signal,
        timeoutMs,
        maxOutputBytes,
        timeoutMessage,
        overflowMessage,
        notFoundMessage: sandboxHelp(),
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new Error(
        "The Linux sandbox could not start: " +
          error.message.replace(/\s+/g, " ").slice(0, 400),
      );
    }
  }

  // macOS: sandbox-exec profile. Verified on macOS is still pending (see docs/learnings).
  const profile = macProfile(jdk, readPaths, jtmp);
  const argv = [
    "-D",
    "BIN=" + jdk.java,
    "-D",
    "JDK=" + jdk.home,
    "-D",
    "WORK=" + jtmp,
    "-p",
    profile,
    jdk.java,
    ...privateArgs,
    ...args,
  ];
  return exec(SANDBOX_EXEC, argv, {
    cwd: jtmp,
    env: {
      PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
      LANG: "C",
      LC_ALL: "C",
      TZ: "UTC",
      HOME: jtmp,
      TMPDIR: jtmp,
      TMP: jtmp,
      TEMP: jtmp,
      ...env,
    },
    signal,
    timeoutMs,
    maxOutputBytes,
    timeoutMessage,
    overflowMessage,
    notFoundMessage: sandboxHelp(),
  });
}

export async function canRead(path) {
  return access(path, fsConstants.R_OK).then(
    () => true,
    () => false,
  );
}
