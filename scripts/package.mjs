import { zipSync } from "fflate";
import { readFile, writeFile, mkdir, readdir, lstat } from "node:fs/promises";
import { join, resolve } from "node:path";

const manifest = JSON.parse(await readFile("dist/manifest.json", "utf8"));
const pkg = JSON.parse(await readFile("package.json", "utf8"));
if (manifest.id !== pkg.name || manifest.version !== pkg.version)
  throw Error("Synchronize package and manifest identity.");

async function walk(dir, prefix = "") {
  const entries = {};
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    const rel = prefix ? prefix + "/" + entry.name : entry.name;
    const info = await lstat(full);
    if (info.isSymbolicLink()) throw Error("Refusing symlink in dist: " + rel);
    if (entry.isDirectory()) Object.assign(entries, await walk(full, rel));
    else entries[rel] = new Uint8Array(await readFile(full));
  }
  return entries;
}

const files = await walk(resolve("dist"));
const zip = zipSync(files, { level: 9 });
const name = manifest.id + "-" + manifest.version + ".zip";
await mkdir("release", { recursive: true });
await writeFile(join("release", name), zip);
let expanded = 0;
for (const data of Object.values(files)) expanded += data.length;
console.log(
  "Packaged release/" +
    name +
    " (" +
    (zip.length / 1048576).toFixed(2) +
    " MiB compressed, " +
    (expanded / 1048576).toFixed(2) +
    " MiB expanded, " +
    Object.keys(files).length +
    " files).",
);
