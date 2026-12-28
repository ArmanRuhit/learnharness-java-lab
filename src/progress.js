import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Practice progress lives in <plugin data>/practice-progress.json.
// Versioned: a file written by a newer version is treated as read-only.
export const PROGRESS_VERSION = 1;
const FILE_NAME = "practice-progress.json";

export function emptyProgress() {
  return { version: PROGRESS_VERSION, writable: true, exercises: {} };
}

function sanitizeRecord(record) {
  if (!record || typeof record !== "object" || Array.isArray(record))
    return null;
  const next = {
    solved: record.solved === true,
    attempts: Math.max(
      0,
      Math.min(9999, Math.floor(Number(record.attempts) || 0)),
    ),
    hintsUsed: Math.max(
      0,
      Math.min(20, Math.floor(Number(record.hintsUsed) || 0)),
    ),
    solutionViewed: record.solutionViewed === true,
  };
  if (typeof record.lastStatus === "string")
    next.lastStatus = record.lastStatus.slice(0, 40);
  if (typeof record.lastAttemptAt === "string")
    next.lastAttemptAt = record.lastAttemptAt.slice(0, 40);
  return next;
}

/** Read progress from disk. Missing or unreadable files start fresh. */
export async function loadProgress(dataDirectory) {
  if (!dataDirectory) return emptyProgress();
  let raw;
  try {
    raw = await readFile(join(dataDirectory, FILE_NAME), "utf8");
  } catch {
    return emptyProgress();
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return emptyProgress();
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    return emptyProgress();
  const version = Number(parsed.version);
  if (version > PROGRESS_VERSION)
    return { version: PROGRESS_VERSION, writable: false, exercises: {} };
  if (version !== PROGRESS_VERSION) return emptyProgress();
  const exercises = {};
  if (parsed.exercises && typeof parsed.exercises === "object") {
    for (const [id, record] of Object.entries(parsed.exercises)) {
      const clean = sanitizeRecord(record);
      if (clean) exercises[String(id).slice(0, 80)] = clean;
    }
  }
  return { version: PROGRESS_VERSION, writable: true, exercises };
}

/** Persist progress atomically (temp file + rename). */
export async function saveProgress(dataDirectory, progress) {
  if (!dataDirectory) return progress;
  if (!progress.writable)
    throw new Error(
      "Practice progress was written by a newer version of Java Lab, so it is read-only.",
    );
  await mkdir(dataDirectory, { recursive: true });
  const file = join(dataDirectory, FILE_NAME);
  const temp = file + ".tmp-" + process.pid;
  await writeFile(temp, JSON.stringify(progress, null, 2) + "\n", "utf8");
  await rename(temp, file);
  return progress;
}

/** Apply one learner action to a progress snapshot, returning a new snapshot. */
export function applyMark(progress, input) {
  if (!progress.writable)
    throw new Error(
      "Practice progress was written by a newer version of Java Lab, so it is read-only.",
    );
  const { id, action } = input ?? {};
  if (typeof id !== "string" || !id) throw new Error("Missing exercise id.");
  const previous = progress.exercises[id] ?? {
    solved: false,
    attempts: 0,
    hintsUsed: 0,
    solutionViewed: false,
  };
  const next = { ...previous };
  if (action === "result") {
    next.attempts = Math.min(9999, (previous.attempts ?? 0) + 1);
    next.solved = Boolean(previous.solved || input.passed === true);
    next.lastStatus = String(
      input.status ?? (input.passed === true ? "passed" : "failed"),
    ).slice(0, 40);
    next.lastAttemptAt = new Date().toISOString();
  } else if (action === "hint") {
    const count = Math.max(
      0,
      Math.min(20, Math.floor(Number(input.count) || 0)),
    );
    next.hintsUsed = Math.max(previous.hintsUsed ?? 0, count);
  } else if (action === "reveal") {
    next.solutionViewed = true;
  } else {
    throw new Error("Unknown practice progress action.");
  }
  return {
    ...progress,
    exercises: { ...progress.exercises, [id]: next },
  };
}
