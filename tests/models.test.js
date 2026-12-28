import assert from "node:assert/strict";
import { test } from "node:test";
import {
  initialState,
  outcome,
  parseThreads,
  runnableThreads,
  simulateCache,
  simulateSchedule,
  stepThread,
  threadStatus,
} from "../src/models.js";

test("parseThreads reads operations and rejects malformed input", () => {
  const { threads } = parseThreads(
    "load, add 1, store\nlock A, fetch_add -2, unlock A",
  );
  assert.deepEqual(
    threads.map((ops) => ops.map((op) => op.kind)),
    [
      ["load", "add", "store"],
      ["lock", "fetch_add", "unlock"],
    ],
  );
  assert.throws(() => parseThreads("load"), /2 to 4 lines/);
  assert.throws(
    () => parseThreads("load, multiply 2\nstore"),
    /not an operation/,
  );
  assert.throws(
    () => parseThreads("load\nunlock A"),
    /no matching earlier lock/,
  );
  assert.throws(() => parseThreads("lock A\nload"), /never unlocked/);
});

test("lost update: serial gives 2, round robin gives 1", () => {
  const { threads } = parseThreads("load, add 1, store\nload, add 1, store");
  const serial = simulateSchedule(threads, "serial");
  const roundRobin = simulateSchedule(threads, "round-robin");
  assert.equal(serial.outcome, "finished");
  assert.equal(serial.final.counter, 2);
  assert.equal(roundRobin.outcome, "finished");
  assert.equal(roundRobin.final.counter, 1);
  assert.equal(roundRobin.steps.length, 6);
});

test("fetch_add removes the lost update", () => {
  const { threads } = parseThreads("fetch_add 1\nfetch_add 1");
  for (const strategy of ["serial", "round-robin"]) {
    const result = simulateSchedule(threads, strategy);
    assert.equal(result.final.counter, 2);
  }
});

test("locks prevent interleaving and round robin detects deadlock", () => {
  const locked = parseThreads(
    "lock A, load, add 1, store, unlock A\nlock A, load, add 1, store, unlock A",
  ).threads;
  assert.equal(simulateSchedule(locked, "round-robin").final.counter, 2);
  const deadlock = parseThreads(
    "lock A, lock B, unlock B, unlock A\nlock B, lock A, unlock A, unlock B",
  ).threads;
  const result = simulateSchedule(deadlock, "round-robin");
  assert.equal(result.outcome, "deadlock");
  assert.equal(result.final.counter, 0);
});

test("manual stepping blocks waiting threads and undo works on fresh states", () => {
  const { threads } = parseThreads(
    "lock A, fetch_add 1, unlock A\nlock A, fetch_add 1, unlock A",
  );
  let state = initialState(threads);
  let result = stepThread(threads, state, 0); // T1 locks A
  const beforeSecond = state;
  state = result.state;
  assert.equal(threadStatus(threads, state, 1), "blocked");
  assert.deepEqual(runnableThreads(threads, state), [0]);
  assert.equal(threadStatus(threads, beforeSecond, 1), "ready"); // old state untouched
  assert.throws(() => stepThread(threads, state, 1), /cannot run now/);
  result = stepThread(threads, state, 0); // T1 fetch_add 1
  state = result.state;
  result = stepThread(threads, state, 0); // T1 unlock A
  state = result.state;
  assert.equal(threadStatus(threads, state, 1), "ready");
  assert.equal(outcome(threads, state), "running");
  assert.equal(state.counter, 1);
});

test("threads can hold several different locks and re-enter one", () => {
  const { threads } = parseThreads(
    "lock A, lock B, lock A, unlock A, unlock B, unlock A, fetch_add 2\nfetch_add 3",
  );
  const result = simulateSchedule(threads, "serial");
  assert.equal(result.outcome, "finished");
  assert.equal(result.error, "");
  assert.equal(result.final.counter, 5);
  assert.deepEqual(result.final.locks, []);
});

test("cache: two ways turn conflict misses into hits", () => {
  const oneWay = simulateCache({
    code: "0 64 256 0 64 256 0",
    lineSize: 64,
    sets: 4,
    ways: 1,
  });
  const twoWay = simulateCache({
    code: "0 64 256 0 64 256 0",
    lineSize: 64,
    sets: 4,
    ways: 2,
  });
  assert.equal(oneWay.hits, 1);
  assert.equal(oneWay.misses, 6);
  assert.equal(twoWay.hits, 4);
  assert.equal(twoWay.misses, 3);
  // 0 -> block 0 / set 0, 256 -> block 4 / set 0
  assert.deepEqual(
    twoWay.accesses.slice(0, 3).map((a) => [a.address, a.block, a.set, a.hit]),
    [
      [0, 0, 0, false],
      [64, 1, 1, false],
      [256, 4, 0, false],
    ],
  );
  assert.equal(twoWay.accesses[2].evicted, null);
  assert.equal(oneWay.accesses[2].evicted, 0);
  assert.equal(twoWay.accesses[3].hit, true);
  assert.equal(twoWay.accesses[3].sets[0][0].block, 0); // MRU first
});

test("cache validates addresses and geometry", () => {
  assert.throws(() => simulateCache({ code: "" }), /Supply 1 to 128/);
  assert.throws(() => simulateCache({ code: "0 12x" }), /not a nonnegative/);
  assert.throws(
    () => simulateCache({ code: "0", ways: 3 }),
    /ways must be one of/,
  );
  const many = Array.from({ length: 129 }, (_, i) => i).join(" ");
  assert.throws(() => simulateCache({ code: many }), /at most 128/);
  assert.equal(simulateCache({ code: "0x40 64" }).accesses[1].hit, true);
});
