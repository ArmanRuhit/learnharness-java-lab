// Deterministic, language-neutral simulation engines. Shared by the Node
// backend (tool results) and the browser view (interactive stepping).

export const cacheOptions = {
  lineSize: [16, 32, 64, 128],
  sets: [1, 2, 4, 8, 16, 32, 64],
  ways: [1, 2, 4, 8],
};

/* ------------------------------------------------------------------ */
/* Threads: one shared counter, sequentially consistent atomics, locks */
/* ------------------------------------------------------------------ */

function parseAmount(text, raw) {
  const value = Number(text);
  if (!Number.isSafeInteger(value))
    throw Error(`"${raw}" needs a whole number that fits in a safe integer.`);
  return value;
}

export function parseThreads(code) {
  if (typeof code !== "string")
    throw Error("Supply thread instructions as text.");
  const lines = code
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length < 2 || lines.length > 4)
    throw Error("Use 2 to 4 lines, one per thread.");
  const threads = lines.map((line, index) => {
    const parts = line
      .split(",")
      .map((part) => part.trim().replace(/\s+/g, " "))
      .filter((part) => part.length > 0);
    if (!parts.length || parts.length > 16)
      throw Error(
        `Thread ${index + 1}: use 1 to 16 comma-separated operations.`,
      );
    const ops = parts.map((raw) => {
      let match;
      if (raw === "load") return { raw, kind: "load" };
      if (raw === "store") return { raw, kind: "store" };
      if ((match = /^add (-?\d+)$/.exec(raw)))
        return { raw, kind: "add", value: parseAmount(match[1], raw) };
      if ((match = /^fetch_add (-?\d+)$/.exec(raw)))
        return { raw, kind: "fetch_add", value: parseAmount(match[1], raw) };
      if ((match = /^lock ([A-Za-z_]\w*)$/.exec(raw)))
        return { raw, kind: "lock", lock: match[1] };
      if ((match = /^unlock ([A-Za-z_]\w*)$/.exec(raw)))
        return { raw, kind: "unlock", lock: match[1] };
      throw Error(
        `Thread ${index + 1}: "${raw}" is not an operation. Use load, add N, store, fetch_add N, lock X or unlock X.`,
      );
    });
    // Every lock a thread takes must be released by that same thread.
    const held = new Map();
    for (const op of ops) {
      if (op.kind === "lock") held.set(op.lock, (held.get(op.lock) || 0) + 1);
      if (op.kind === "unlock") {
        const count = held.get(op.lock) || 0;
        if (!count)
          throw Error(
            `Thread ${index + 1}: unlock ${op.lock} has no matching earlier lock ${op.lock}.`,
          );
        held.set(op.lock, count - 1);
      }
    }
    for (const [lock, count] of held)
      if (count > 0)
        throw Error(
          `Thread ${index + 1}: lock ${lock} is never unlocked. Match every lock with an unlock.`,
        );
    return ops;
  });
  return { threads, lines };
}

export function initialState(threads) {
  return {
    counter: 0,
    regs: threads.map(() => 0),
    pcs: threads.map(() => 0),
    owners: {},
    error: null,
  };
}

export function lockOwner(state, lock) {
  const held = state.owners[lock];
  return held ? held.thread : null;
}

export function threadStatus(threads, state, thread) {
  if (state.error) return "stopped";
  if (state.pcs[thread] >= threads[thread].length) return "done";
  const op = threads[thread][state.pcs[thread]];
  if (op.kind === "lock") {
    const owner = lockOwner(state, op.lock);
    if (owner !== null && owner !== thread) return "blocked";
  }
  return "ready";
}

export function runnableThreads(threads, state) {
  const list = [];
  for (let t = 0; t < threads.length; t++)
    if (threadStatus(threads, state, t) === "ready") list.push(t);
  return list;
}

export function outcome(threads, state) {
  if (state.error) return "error";
  if (threads.every((_, t) => state.pcs[t] >= threads[t].length))
    return "finished";
  if (runnableThreads(threads, state).length === 0) return "deadlock";
  return "running";
}

export function lockList(state) {
  return Object.entries(state.owners)
    .map(([lock, held]) => ({ lock, thread: held.thread, count: held.count }))
    .sort((a, b) => a.lock.localeCompare(b.lock));
}

/**
 * Execute the current operation of one runnable thread.
 * Returns a fresh state plus the event that happened.
 */
export function stepThread(threads, state, thread) {
  if (state.error)
    throw Error("The simulation has stopped on an error. Reset to continue.");
  if (threadStatus(threads, state, thread) !== "ready")
    throw Error(`Thread ${thread + 1} cannot run now.`);
  const op = threads[thread][state.pcs[thread]];
  const next = {
    counter: state.counter,
    regs: [...state.regs],
    pcs: [...state.pcs],
    owners: Object.fromEntries(
      Object.entries(state.owners).map(([lock, held]) => [lock, { ...held }]),
    ),
    error: null,
  };
  const before = next.counter;
  let note = "";
  switch (op.kind) {
    case "load":
      next.regs[thread] = next.counter;
      note = `T${thread + 1}.reg = counter (${next.regs[thread]})`;
      break;
    case "add":
      next.regs[thread] += op.value;
      note = `T${thread + 1}.reg = ${next.regs[thread]}`;
      break;
    case "store":
      next.counter = next.regs[thread];
      note = `counter = T${thread + 1}.reg (${next.counter})`;
      break;
    case "fetch_add":
      next.counter += op.value;
      note = `counter += ${op.value} atomically`;
      break;
    case "lock": {
      const held = next.owners[op.lock];
      if (held) held.count += 1;
      else next.owners[op.lock] = { thread, count: 1 };
      note = `T${thread + 1} holds ${op.lock}`;
      break;
    }
    case "unlock": {
      const held = next.owners[op.lock];
      if (!held || held.thread !== thread) {
        next.error = `T${thread + 1} cannot unlock ${op.lock}: that thread does not hold it.`;
        note = next.error;
      } else if (--held.count === 0) {
        delete next.owners[op.lock];
        note = `T${thread + 1} released ${op.lock}`;
      } else {
        note = `T${thread + 1} released one level of ${op.lock}`;
      }
      break;
    }
    default:
      throw Error("Unknown operation.");
  }
  next.pcs[thread] += 1;
  if (!Number.isSafeInteger(next.counter))
    throw Error(
      "Counter left the safe integer range. Use smaller add amounts.",
    );
  return {
    state: next,
    event: {
      thread,
      op: op.raw,
      kind: op.kind,
      counterBefore: before,
      counterAfter: next.counter,
      note,
    },
  };
}

export function simulateSchedule(threads, strategy) {
  let state = initialState(threads);
  const steps = [];
  if (strategy === "serial") {
    for (let thread = 0; thread < threads.length; thread++) {
      while (threadStatus(threads, state, thread) === "ready") {
        const result = stepThread(threads, state, thread);
        state = result.state;
        steps.push(result.event);
      }
    }
  } else if (strategy === "round-robin") {
    let cursor = 0;
    const limit = threads.reduce((sum, ops) => sum + ops.length, 0) + 1;
    for (let guard = 0; guard < limit; guard++) {
      if (outcome(threads, state) !== "running") break;
      const runnable = runnableThreads(threads, state);
      let chosen = runnable[0];
      // Pick the runnable thread that comes next in cyclic order.
      for (let offset = 0; offset < threads.length; offset++) {
        const candidate = (cursor + offset) % threads.length;
        if (runnable.includes(candidate)) {
          chosen = candidate;
          break;
        }
      }
      const result = stepThread(threads, state, chosen);
      state = result.state;
      steps.push(result.event);
      cursor = (chosen + 1) % threads.length;
    }
  } else {
    throw Error("Unknown schedule strategy.");
  }
  const finalOutcome =
    strategy === "serial" && outcome(threads, state) === "deadlock"
      ? "finished"
      : outcome(threads, state);
  return {
    strategy,
    steps,
    outcome: finalOutcome,
    error: state.error ?? "",
    final: {
      counter: state.counter,
      registers: state.regs,
      pcs: state.pcs,
      locks: lockList(state),
    },
  };
}

/* ------------------------------------------------------------------ */
/* Cache: cold set-associative LRU                                     */
/* ------------------------------------------------------------------ */

export function simulateCache({ code, lineSize = 64, sets = 4, ways = 1 }) {
  for (const [key, value] of Object.entries({ lineSize, sets, ways }))
    if (!cacheOptions[key].includes(value))
      throw Error(`${key} must be one of ${cacheOptions[key].join(", ")}.`);
  if (typeof code !== "string" || !code.trim())
    throw Error("Supply 1 to 128 byte addresses in decimal or hex.");
  const tokens = code.trim().split(/[\s,]+/);
  if (tokens.length > 128)
    throw Error("Use at most 128 addresses in one trace.");
  const addresses = tokens.map((token) => {
    if (!/^(?:0x[\da-f]+|\d+)$/i.test(token))
      throw Error(
        `"${token}" is not a nonnegative decimal or hex byte address.`,
      );
    const value = Number(token);
    if (!Number.isSafeInteger(value))
      throw Error("Addresses must be safe integers up to 2^53 - 1.");
    return value;
  });
  const buckets = Array.from({ length: sets }, () => []);
  let hits = 0;
  const accesses = addresses.map((address) => {
    const block = Math.floor(address / lineSize);
    const set = block % sets;
    const tag = Math.floor(block / sets);
    const bucket = buckets[set];
    const index = bucket.findIndex((entry) => entry.block === block);
    const hit = index !== -1;
    if (hit) {
      hits++;
      bucket.splice(index, 1);
    }
    const evicted = !hit && bucket.length === ways ? bucket.pop() : null;
    bucket.unshift({ block, tag });
    return {
      address,
      block,
      set,
      tag,
      hit,
      evicted: evicted ? evicted.block : null,
      lines: bucket.map((entry) => ({ ...entry })),
      sets: buckets.map((entries) => entries.map((entry) => ({ ...entry }))),
    };
  });
  return {
    lineSize,
    sets,
    ways,
    accesses,
    hits,
    misses: accesses.length - hits,
  };
}
