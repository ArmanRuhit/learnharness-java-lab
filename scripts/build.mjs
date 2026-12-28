import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import {
  readFile,
  writeFile,
  copyFile,
  mkdir,
  rm,
  lstat,
  readdir,
  stat,
} from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);

const pkg = JSON.parse(await readFile("package.json", "utf8"));
const manifest = JSON.parse(await readFile("manifest.json", "utf8"));
if (manifest.id !== pkg.name || manifest.version !== pkg.version)
  throw Error("Synchronize package and manifest identity.");

async function statOrNull(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return null;
  }
}

const distStat = await statOrNull("dist");
if (distStat?.isSymbolicLink() || (await statOrNull("dist/data")))
  throw Error("Unsafe dist directory. Preserve data outside dist.");
await rm("dist", { recursive: true, force: true });
await mkdir("dist/assets/java", { recursive: true });
await mkdir("build/java-classes", { recursive: true });

for (const [entry, outfile, platform, format, target] of [
  ["frontend", "main.js", "browser", "esm", "es2022"],
  ["backend", "backend.cjs", "node", "cjs", "node22"],
]) {
  await build({
    entryPoints: ["src/" + entry + ".js"],
    outfile: "dist/" + outfile,
    bundle: true,
    platform,
    format,
    target,
    legalComments: "inline",
  });
}

// Java helpers: TypeProbe + Markers (javac API) and JolProbe (JOL).
const jdkBin = process.env.JAVA_HOME
  ? join(process.env.JAVA_HOME, "bin")
  : null;
const tool = (name) =>
  jdkBin && existsSync(join(jdkBin, name)) ? join(jdkBin, name) : name;
let versionText;
try {
  versionText = execFileSync(tool("javac"), ["-version"], {
    encoding: "utf8",
  }).trim();
} catch {
  throw Error(
    "Building Java Lab needs JDK 21+ on PATH or JAVA_HOME (javac not found).",
  );
}
const compiled = versionText.match(/(\d+)(?:\.\d+)*/);
const major = compiled ? Number(compiled[1]) : 0;
if (major < 21)
  throw Error("Building Java Lab needs JDK 21+ (found " + versionText + ").");

await rm("build/java-classes", { recursive: true, force: true });
await mkdir("build/java-classes", { recursive: true });
execFileSync(
  tool("javac"),
  [
    "--release",
    "21",
    "-encoding",
    "UTF-8",
    "-nowarn",
    "-cp",
    "vendor/jol/jol-core-0.17.jar",
    "-d",
    "build/java-classes",
    "java/javalab/Markers.java",
    "java/javalab/TypeProbe.java",
    "java/javalab/JolProbe.java",
  ],
  { stdio: "inherit" },
);
execFileSync(
  tool("jar"),
  [
    "--create",
    "--file",
    "dist/assets/java/javalab.jar",
    "-C",
    "build/java-classes",
    ".",
  ],
  { stdio: "inherit" },
);

// Third-party tools used by the compile-time layout lab and the JMH benchmark lab.
for (const jar of [
  "vendor/jol/jol-core-0.17.jar",
  "vendor/jmh/jmh-core-1.37.jar",
  "vendor/jmh/jmh-generator-annprocess-1.37.jar",
  "vendor/jmh/jopt-simple-5.0.4.jar",
  "vendor/jmh/commons-math3-3.6.1.jar",
]) {
  await copyFile(jar, join("dist/assets/java", jar.split("/").pop()));
}

await copyFile("src/styles.css", "dist/styles.css");
await copyFile("manifest.json", "dist/manifest.json");

// Ship our license and the notices for the bundled third-party jars.
const notices = [
  ["Java Lab", "LICENSE"],
  ["JOL (jol-core 0.17)", "vendor/licenses/jol-LICENSE.txt"],
  [
    "JMH (jmh-core, jmh-generator-annprocess 1.37)",
    "vendor/licenses/jmh-LICENSE.txt",
  ],
  ["jopt-simple 5.0.4", "vendor/licenses/jopt-simple-LICENSE.txt"],
  ["Apache Commons Math 3.6.1", "vendor/licenses/commons-math-LICENSE.txt"],
  [
    "Apache Commons Math 3.6.1 NOTICE",
    "vendor/licenses/commons-math-NOTICE.txt",
  ],
];
let licenses = "";
for (const [title, path] of notices) {
  licenses +=
    "\n\n===== " + title + " =====\n\n" + (await readFile(path, "utf8"));
}
await writeFile("dist/assets/licenses.txt", licenses.trimStart());

async function walk(dir, prefix = "") {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const rel = prefix ? prefix + "/" + entry.name : entry.name;
    if (entry.isDirectory())
      files.push(...(await walk(join(dir, entry.name), rel)));
    else files.push(rel);
  }
  return files;
}
const files = await walk("dist");
let bytes = 0;
for (const file of files) bytes += (await stat(join("dist", file))).size;
console.log(
  "Built dist/ with " +
    files.length +
    " files, " +
    (bytes / 1024).toFixed(0) +
    " KiB.",
);
