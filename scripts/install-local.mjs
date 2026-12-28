import {
  readFile,
  cp,
  mkdir,
  rm,
  rename,
  lstat,
  readdir,
  stat,
} from "node:fs/promises";
import { basename, join, resolve } from "node:path";

const pluginsDir = process.argv[2];
if (!pluginsDir) {
  console.error("Usage: node scripts/install-local.mjs <plugins-directory>");
  console.error(
    'Example: npm run install:local -- "$HOME/.config/LearnHarness/data/plugins"',
  );
  process.exit(2);
}

const sourceDist = resolve("dist");
const manifest = JSON.parse(
  await readFile(join(sourceDist, "manifest.json"), "utf8"),
);
if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(manifest.id))
  throw Error("Manifest id is not a valid plugin id.");

async function statOrNull(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function assertRegularTree(dir, label) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    const info = await lstat(path);
    if (info.isSymbolicLink())
      throw Error("Refusing symlink in " + label + ": " + entry.name);
    if (entry.isDirectory())
      await assertRegularTree(path, label + "/" + entry.name);
    else if (!info.isFile())
      throw Error("Refusing non-regular file in " + label + ": " + entry.name);
  }
}

const sourceStat = await statOrNull(sourceDist);
if (!sourceStat?.isDirectory() || sourceStat.isSymbolicLink())
  throw Error(
    "Build output dist/ is missing or unsafe. Run npm run build first.",
  );
if (await statOrNull(join(sourceDist, "data")))
  throw Error("dist/data must not exist; plugin data belongs beside dist/.");
for (const field of ["main", "backend", "styles"]) {
  if (!manifest[field]) continue;
  const file = join(sourceDist, manifest[field]);
  const info = await statOrNull(file);
  if (!info?.isFile() || info.size === 0)
    throw Error(
      "Declared entry " +
        field +
        " (" +
        manifest[field] +
        ") is missing or empty.",
    );
}
await assertRegularTree(sourceDist, "dist");

const root = resolve(pluginsDir);
const rootStat = await statOrNull(root);
if (!rootStat?.isDirectory())
  throw Error("Plugins directory does not exist: " + root);
const target = join(root, manifest.id);
const targetStat = await statOrNull(target);
if (targetStat?.isSymbolicLink())
  throw Error("Refusing symlinked plugin directory: " + target);
if (!targetStat) await mkdir(target, { recursive: true });
const targetDist = join(target, "dist");
const distStat = await statOrNull(targetDist);
if (distStat?.isSymbolicLink())
  throw Error("Refusing symlinked installed dist: " + targetDist);

// Stage a complete replacement, move the old dist aside, then swap.
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const staged = join(target, ".dist-staging-" + stamp);
const backup = join(target, ".dist-previous-" + stamp);
await cp(sourceDist, staged, { recursive: true, dereference: false });
await assertRegularTree(staged, "staged dist");
let hadPrevious = false;
try {
  if (distStat) {
    await rename(targetDist, backup);
    hadPrevious = true;
  }
  await rename(staged, targetDist);
} catch (error) {
  if (hadPrevious) {
    await rename(backup, targetDist).catch(() => {});
  }
  await rm(staged, { recursive: true, force: true }).catch(() => {});
  throw error;
}
if (hadPrevious) await rm(backup, { recursive: true, force: true });

const installed = JSON.parse(
  await readFile(join(targetDist, "manifest.json"), "utf8"),
);
console.log(
  "Installed " +
    installed.name +
    " " +
    installed.version +
    " into " +
    targetDist,
);
console.log(
  "Next: open LearnHarness → Settings → Community plugins → Refresh plugins, enable " +
    installed.name +
    " if needed, and restart LearnHarness after updating loaded code.",
);
console.log("Sibling data/ (if any) was left untouched.");
