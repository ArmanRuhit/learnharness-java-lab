// Curated Java-first exercise bank for the Practice area (E2).
// Backend-only: hidden tests, solutions and explanations never go to the frontend
// until explicitly revealed. Tests use the injected Check helper from src/verify.js:
//   Check.eq(label, expected, actual)   deep equality (arrays, null, objects)
//   Check.call(label, expected, () -> …) evaluate a supplier and catch its exceptions
//   Check.ok(label, condition)
//   Check.run(label, () -> { ... })
//   Check.throwsType(label, SomeException.class, () -> { ... })
//   Check.close(label, expected, actual, epsilon)
//   Check.finish()                        required at the end of every test main

export const exercises = [
  {
    id: "equals-contract",
    title: "Make Point a value type",
    topic: "Equality",
    lab: "java_types",
    difficulty: "core",
    statement: [
      "`Point` currently inherits identity equality from `Object`: two points with the same coordinates are different objects and different hash codes, so hash-based collections keep duplicates.",
      "",
      "Implement `equals` and `hashCode` for `Point` so that two points are equal exactly when their `x` and `y` are equal. Keep `toString` optional.",
      "",
      "Rules:",
      "- `equals(null)` is `false`; comparing with another type is `false`.",
      "- Equal points must have equal hash codes.",
      "- Keep the constructor `Point(int x, int y)`.",
    ].join("\n"),
    examples: [
      { call: "new Point(1, 2).equals(new Point(1, 2))", result: "true" },
      {
        call: "new HashSet<>(List.of(new Point(1, 2), new Point(1, 2))).size()",
        result: "1",
      },
    ],
    starter: `class Point {
    private final int x;
    private final int y;

    Point(int x, int y) {
        this.x = x;
        this.y = y;
    }
}
`,
    visible: {
      name: "PointTests",
      code: `class PointTests {
    public static void main(String[] args) {
        Check.eq("same coordinates are equal", new Point(1, 2), new Point(1, 2));
        Check.eq("same coordinates share a hashCode", new Point(1, 2).hashCode(), new Point(1, 2).hashCode());
        Check.eq("different coordinates are not equal", false, new Point(1, 2).equals(new Point(2, 1)));
        Check.finish();
    }
}
`,
    },
    hidden: {
      name: "PointHiddenTests",
      code: `import java.util.HashSet;
import java.util.Set;

class PointHiddenTests {
    public static void main(String[] args) {
        Point point = new Point(1, 2);
        Check.eq("reflexive", true, point.equals(point));
        Check.eq("null-safe", false, point.equals(null));
        Check.eq("other type", false, point.equals("Point(1, 2)"));
        Point same = new Point(1, 2);
        Check.eq("symmetric", true, point.equals(same) && same.equals(point));
        Set<Point> set = new HashSet<>();
        set.add(new Point(1, 2));
        set.add(new Point(1, 2));
        set.add(new Point(3, 4));
        Check.eq("HashSet deduplicates", 2, set.size());
        Check.eq("hashCode is consistent with equals", true, point.hashCode() == same.hashCode());
        Check.eq("negative coordinates", new Point(-1, -2), new Point(-1, -2));
        Check.finish();
    }
}
`,
    },
    hints: [
      "`Object.equals` compares references. Override `public boolean equals(Object other)` and `public int hashCode()`.",
      "Check `this == other` first, return `false` for `null` or another type, then compare `x` and `y`.",
      "`hashCode` must agree with `equals`: `Objects.hash(x, y)` or `31 * x + y` both work.",
    ],
    solution: `import java.util.Objects;

class Point {
    private final int x;
    private final int y;

    Point(int x, int y) {
        this.x = x;
        this.y = y;
    }

    @Override
    public boolean equals(Object other) {
        if (this == other) return true;
        if (!(other instanceof Point point)) return false;
        return x == point.x && y == point.y;
    }

    @Override
    public int hashCode() {
        return Objects.hash(x, y);
    }
}
`,
    explanation:
      "`Object.equals` is identity. The contract requires reflexivity, symmetry, consistency with `hashCode`, and `false` for `null` or other types. `instanceof` also rejects `null`. A `record Point(int x, int y) {}` generates the same `equals`/`hashCode` for you — try it in the Types and Bytecode labs.",
  },
  {
    id: "string-comparison",
    title: "Fix the text comparison",
    topic: "Strings & identity",
    lab: "java_types",
    difficulty: "warmup",
    statement: [
      "`Names.same` should return `true` when both arguments are `null`, or when both contain the same characters; otherwise it returns `false`.",
      "",
      "The current code uses `==`, so it fails for strings built at runtime. Fix it without using `intern()`.",
    ].join("\n"),
    examples: [
      {
        call: 'Names.same("java", new String("java"))',
        result: "true",
      },
      { call: 'Names.same(null, "java")', result: "false" },
    ],
    starter: `class Names {
    static boolean same(String first, String second) {
        return first == second;
    }
}
`,
    visible: {
      name: "NamesTests",
      code: `class NamesTests {
    public static void main(String[] args) {
        Check.eq("literal vs literal", true, Names.same("java", "java"));
        Check.eq("new String vs literal", true, Names.same(new String("java"), "java"));
        Check.eq("different text", false, Names.same("java", "kotlin"));
        Check.eq("both null", true, Names.same(null, null));
        Check.finish();
    }
}
`,
    },
    hidden: {
      name: "NamesHiddenTests",
      code: `class NamesHiddenTests {
    public static void main(String[] args) {
        String runtime = String.join("", "ja", "va");
        Check.eq("runtime-built text", true, Names.same(runtime, "java"));
        Check.eq("one null", false, Names.same(null, "java"));
        Check.eq("one null reversed", false, Names.same("java", null));
        Check.eq("case matters", false, Names.same("Java", "java"));
        Check.eq("whitespace matters", false, Names.same("java ", "java"));
        Check.finish();
    }
}
`,
    },
    hints: [
      "`==` compares references. Literals are interned; `new String(...)` and runtime joins are not.",
      "Use `Objects.equals(first, second)`, or check `null` explicitly and call `first.equals(second)`.",
      "Do not use `intern()`: it depends on the global string pool and hides the real lesson.",
    ],
    solution: `import java.util.Objects;

class Names {
    static boolean same(String first, String second) {
        return Objects.equals(first, second);
    }
}
`,
    explanation:
      'String literals live in the string pool, so `"java" == "java"` is true. `new String("java")` and runtime concatenation create distinct objects, so `==` is false even though `.equals` is true. `Objects.equals` also handles `null` safely.',
  },
  {
    id: "close-every-path",
    title: "Close every resource on every path",
    topic: "try-with-resources",
    lab: "java_resources",
    difficulty: "core",
    statement: [
      "`Gate` (provided, do not change it) records `open:<name>` and `close:<name>` in `Gate.log`.",
      "",
      "Fix `Vault.copy(boolean fail)` so that:",
      "- `copy(false)` opens `source`, opens `target`, then closes `target` before `source`.",
      '- `copy(true)` throws `IllegalStateException("copy failed")` after opening `source` (do not open `target`) and still closes `source`.',
      "- Every opened gate is closed exactly once, in reverse order of opening.",
    ].join("\n"),
    examples: [
      {
        call: "Vault.copy(false)",
        result: "open:source, open:target, close:target, close:source",
      },
      {
        call: "Vault.copy(true)",
        result: "throws IllegalStateException; log: open:source, close:source",
      },
    ],
    helpers: [
      {
        name: "Gate.java",
        code: `import java.util.ArrayList;
import java.util.List;

class Gate implements AutoCloseable {
    static final List<String> log = new ArrayList<>();
    private final String name;

    Gate(String name) {
        this.name = name;
        log.add("open:" + name);
    }

    @Override
    public void close() {
        log.add("close:" + name);
    }
}
`,
      },
    ],
    starter: `class Vault {
    static void copy(boolean fail) {
        Gate source = new Gate("source");
        if (fail) throw new IllegalStateException("copy failed");
        Gate target = new Gate("target");
        target.close();
        source.close();
    }
}
`,
    visible: {
      name: "VaultTests",
      code: `import java.util.ArrayList;
import java.util.List;

class VaultTests {
    public static void main(String[] args) {
        Gate.log.clear();
        Vault.copy(false);
        Check.eq(
            "success path closes in reverse order",
            List.of("open:source", "open:target", "close:target", "close:source"),
            new ArrayList<>(Gate.log));

        Gate.log.clear();
        Check.throwsType("failure keeps its exception", IllegalStateException.class, () -> Vault.copy(true));
        Check.eq(
            "failure still closes the source",
            List.of("open:source", "close:source"),
            new ArrayList<>(Gate.log));
        Check.finish();
    }
}
`,
    },
    hidden: {
      name: "VaultHiddenTests",
      code: `import java.util.ArrayList;
import java.util.List;

class VaultHiddenTests {
    public static void main(String[] args) {
        Gate.log.clear();
        String message = "";
        try {
            Vault.copy(true);
        } catch (RuntimeException error) {
            message = error.getMessage();
        }
        Check.eq("exception message is preserved", "copy failed", message);
        Check.eq(
            "failed copy closes the source",
            List.of("open:source", "close:source"),
            new ArrayList<>(Gate.log));

        Gate.log.clear();
        Vault.copy(false);
        try {
            Vault.copy(true);
        } catch (RuntimeException expected) {
            // the failure path is already checked above; keep the log intact
        }
        Check.eq(
            "consecutive runs stay balanced",
            List.of(
                "open:source", "open:target", "close:target", "close:source",
                "open:source", "close:source"),
            new ArrayList<>(Gate.log));
        Check.finish();
    }
}
`,
    },
    hints: [
      "A resource declared in `try (...)` is closed automatically in reverse order — even when the body throws.",
      "Wrap `source` in try-with-resources, and open `target` in a nested try-with-resources only after the `fail` check.",
      "Remove the manual `close()` calls: try-with-resources owns closing now.",
    ],
    solution: `class Vault {
    static void copy(boolean fail) {
        try (Gate source = new Gate("source")) {
            if (fail) throw new IllegalStateException("copy failed");
            try (Gate target = new Gate("target")) {
                // copy work would happen here
            }
        }
    }
}
`,
    explanation:
      "try-with-resources compiles to a try/finally that calls `close()` on every resource in reverse order and preserves the original exception. `target` is never opened when `fail` is true, so only `source` closes. If `close()` also threw, that failure would be attached as a suppressed exception — Java has no destructors, so this is how deterministic cleanup works.",
  },
  {
    id: "word-count-npe",
    title: "Count words without unboxing traps",
    topic: "Collections & unboxing",
    lab: "java_exceptions",
    difficulty: "core",
    statement: [
      "`WordCount.count(words, target)` should return how many times `target` occurs in `words`, and `0` when it is absent. Elements of `words` and `target` are never `null`.",
      "",
      "The current code throws `NullPointerException` on the first occurrence of a word and when `target` is missing. Fix it.",
    ].join("\n"),
    examples: [
      { call: 'count(["a", "b", "a"], "a")', result: "2" },
      { call: 'count(["a"], "b")', result: "0" },
    ],
    starter: `import java.util.HashMap;
import java.util.Map;

class WordCount {
    static int count(String[] words, String target) {
        Map<String, Integer> counts = new HashMap<>();
        for (String word : words) {
            counts.put(word, counts.get(word) + 1);
        }
        return counts.get(target);
    }
}
`,
    visible: {
      name: "WordCountTests",
      code: `class WordCountTests {
    public static void main(String[] args) {
        Check.call("counts repeated word", 2, () -> WordCount.count(new String[]{"a", "b", "a"}, "a"));
        Check.call("missing target returns 0", 0, () -> WordCount.count(new String[]{"a"}, "b"));
        Check.call("empty input returns 0", 0, () -> WordCount.count(new String[]{}, "a"));
        Check.finish();
    }
}
`,
    },
    hidden: {
      name: "WordCountHiddenTests",
      code: `class WordCountHiddenTests {
    public static void main(String[] args) {
        Check.call("all same", 4, () -> WordCount.count(new String[]{"x", "x", "x", "x"}, "x"));
        Check.call("single occurrence", 1, () -> WordCount.count(new String[]{"only"}, "only"));
        Check.call("case sensitive", 1, () -> WordCount.count(new String[]{"Java", "java", "JAVA"}, "java"));
        Check.call("target with spaces", 2, () -> WordCount.count(new String[]{"a b", "a b", "c"}, "a b"));
        Check.finish();
    }
}
`,
    },
    hints: [
      "`counts.get(word)` returns `null` for a new key; unboxing `null` to `int` for `+ 1` throws NullPointerException.",
      "`counts.merge(word, 1, Integer::sum)` handles the first occurrence, or use `getOrDefault(word, 0) + 1`.",
      "`counts.get(target)` is also `null` when the target never occurred — return `0` instead of unboxing it.",
    ],
    solution: `import java.util.HashMap;
import java.util.Map;

class WordCount {
    static int count(String[] words, String target) {
        Map<String, Integer> counts = new HashMap<>();
        for (String word : words) {
            counts.merge(word, 1, Integer::sum);
        }
        return counts.getOrDefault(target, 0);
    }
}
`,
    explanation:
      "`Map<String, Integer>.get` returns `Integer`, not `int`. Adding `1` forces an unboxing conversion (`Integer.intValue()`), which throws a helpful NullPointerException on `null`. `merge` handles absent keys, and `getOrDefault` avoids returning `null` for the target.",
  },
  {
    id: "thread-safe-counter",
    title: "Make the counter thread-safe",
    topic: "Concurrency",
    lab: "java_threads",
    difficulty: "stretch",
    statement: [
      "`Counter.increment()` is called from several threads at once. Make `increment()` and `get()` safe so no increment is lost and every thread sees the latest value.",
      "",
      "Keep the class name, the implicit constructor and both method signatures.",
    ].join("\n"),
    examples: [
      {
        call: "6 threads × 20,000 increment() calls",
        result: "get() must return 120,000",
      },
    ],
    starter: `class Counter {
    private int value;

    void increment() {
        value++;
    }

    int get() {
        return value;
    }
}
`,
    visible: {
      name: "CounterTests",
      code: `class CounterTests {
    public static void main(String[] args) {
        Counter counter = new Counter();
        counter.increment();
        counter.increment();
        counter.increment();
        Check.eq("single-threaded increments", 3, counter.get());
        Check.eq("independent instances", 0, new Counter().get());
        Check.finish();
    }
}
`,
    },
    hidden: {
      name: "CounterHiddenTests",
      code: `import java.util.concurrent.CountDownLatch;

class CounterHiddenTests {
    public static void main(String[] args) throws Exception {
        for (int round = 0; round < 3; round++) {
            Counter counter = new Counter();
            int threads = 6;
            int perThread = 20000;
            Thread[] workers = new Thread[threads];
            CountDownLatch start = new CountDownLatch(1);
            for (int i = 0; i < threads; i++) {
                workers[i] = new Thread(() -> {
                    try {
                        start.await();
                    } catch (InterruptedException error) {
                        Thread.currentThread().interrupt();
                    }
                    for (int n = 0; n < perThread; n++) {
                        counter.increment();
                    }
                });
                workers[i].start();
            }
            start.countDown();
            for (Thread worker : workers) {
                worker.join();
            }
            Check.eq("round " + (round + 1) + " keeps every increment", threads * perThread, counter.get());
        }
        Check.finish();
    }
}
`,
    },
    hints: [
      "`value++` is three steps: read, add, write. Threads can interleave between them, and a cached value may not be visible to another thread.",
      "Use `synchronized` on both methods, a `ReentrantLock`, or replace `int value` with an `AtomicInteger`.",
      "If you use `synchronized`, both `increment()` and `get()` must lock on the same monitor so `get()` sees the latest value.",
    ],
    solution: `import java.util.concurrent.atomic.AtomicInteger;

class Counter {
    private final AtomicInteger value = new AtomicInteger();

    void increment() {
        value.incrementAndGet();
    }

    int get() {
        return value.get();
    }
}
`,
    explanation:
      "`value++` is not atomic: read, add and write can interleave, causing lost updates. Without synchronization, a thread may also read a stale cached value. `AtomicInteger.incrementAndGet()` performs a CAS loop and `get()` has volatile semantics; `synchronized` methods (on both methods) or a lock work too. The Threads lab models these interleavings step by step.",
  },
  {
    id: "withdraw-validation",
    title: "Fail with the right exception",
    topic: "Exceptions",
    lab: "java_exceptions",
    difficulty: "core",
    statement: [
      "`Account.withdraw(amount)` must reject invalid amounts without changing the balance:",
      "- throw `IllegalArgumentException` when `amount <= 0`;",
      "- throw `InsufficientFundsException` when `amount > balance`;",
      "- valid withdrawals reduce the balance.",
      "",
      "Keep both classes, the `Account(int)` constructor and the `balance()` method.",
    ].join("\n"),
    examples: [
      { call: "new Account(100).withdraw(30) → balance()", result: "70" },
      {
        call: "new Account(50).withdraw(60)",
        result: "throws InsufficientFundsException",
      },
      {
        call: "new Account(50).withdraw(0)",
        result: "throws IllegalArgumentException",
      },
    ],
    starter: `class InsufficientFundsException extends RuntimeException {
    InsufficientFundsException(String message) {
        super(message);
    }
}

class Account {
    private int balance;

    Account(int initialBalance) {
        this.balance = initialBalance;
    }

    void withdraw(int amount) {
        balance -= amount;
    }

    int balance() {
        return balance;
    }
}
`,
    visible: {
      name: "AccountTests",
      code: `class AccountTests {
    public static void main(String[] args) {
        Account account = new Account(100);
        account.withdraw(30);
        Check.eq("valid withdrawal reduces balance", 70, account.balance());
        Check.throwsType(
            "overdraft throws InsufficientFundsException",
            InsufficientFundsException.class,
            () -> new Account(50).withdraw(60));
        Check.throwsType(
            "non-positive amount throws IllegalArgumentException",
            IllegalArgumentException.class,
            () -> new Account(50).withdraw(0));
        Check.finish();
    }
}
`,
    },
    hidden: {
      name: "AccountHiddenTests",
      code: `class AccountHiddenTests {
    public static void main(String[] args) {
        Account account = new Account(100);
        Check.throwsType("negative amount rejected", IllegalArgumentException.class, () -> account.withdraw(-10));
        Check.eq("balance unchanged after negative attempt", 100, account.balance());
        Check.throwsType("overdraft rejected", InsufficientFundsException.class, () -> account.withdraw(101));
        Check.eq("balance unchanged after overdraft", 100, account.balance());
        account.withdraw(100);
        Check.eq("exact balance can be withdrawn", 0, account.balance());
        Check.throwsType("any further withdrawal fails", InsufficientFundsException.class, () -> account.withdraw(1));
        Check.throwsType(
            "zero is an argument error even on an empty account",
            IllegalArgumentException.class,
            () -> account.withdraw(0));
        Check.finish();
    }
}
`,
    },
    hints: [
      "Validate the argument first: `amount <= 0` is an `IllegalArgumentException`, regardless of the balance.",
      "If `amount > balance`, throw `InsufficientFundsException` before touching `balance`.",
      "Only subtract and return when both checks pass; failed calls leave `balance` unchanged.",
    ],
    solution: `class InsufficientFundsException extends RuntimeException {
    InsufficientFundsException(String message) {
        super(message);
    }
}

class Account {
    private int balance;

    Account(int initialBalance) {
        this.balance = initialBalance;
    }

    void withdraw(int amount) {
        if (amount <= 0) {
            throw new IllegalArgumentException("amount must be positive: " + amount);
        }
        if (amount > balance) {
            throw new InsufficientFundsException("cannot withdraw " + amount + " from " + balance);
        }
        balance -= amount;
    }

    int balance() {
        return balance;
    }
}
`,
    explanation:
      "Fail fast and keep the object consistent: check the argument first (`IllegalArgumentException` is the standard unchecked type for invalid arguments), then the domain rule (`InsufficientFundsException`), and only mutate state after both checks. The helpful message and stack trace will point at the line that rejected the call.",
  },
  {
    id: "generic-swap",
    title: "Write a generic swap that returns a copy",
    topic: "Generics",
    lab: "java_types",
    difficulty: "core",
    statement: [
      "Implement `Pairs.swap(T[] items, int i, int j)`: return a new array of the same component type as `items` in which positions `i` and `j` are exchanged. Do not modify the input array. Assume `i` and `j` are valid indexes.",
    ].join("\n"),
    examples: [
      {
        call: 'swap(["a", "b", "c"], 0, 1)',
        result: '["b", "a", "c"] (new String[]; input unchanged)',
      },
      { call: "swap({1, 2, 3}, 0, 2)", result: "{3, 2, 1}" },
    ],
    starter: `class Pairs {
    static <T> T[] swap(T[] items, int i, int j) {
        throw new UnsupportedOperationException("Implement swap");
    }
}
`,
    visible: {
      name: "PairsTests",
      code: `class PairsTests {
    public static void main(String[] args) {
        Check.call("swap strings", new String[]{"b", "a", "c"}, () -> Pairs.swap(new String[]{"a", "b", "c"}, 0, 1));
        Check.call("swap integers", new Integer[]{3, 2, 1}, () -> Pairs.swap(new Integer[]{1, 2, 3}, 0, 2));
        Check.finish();
    }
}
`,
    },
    hidden: {
      name: "PairsHiddenTests",
      code: `class PairsHiddenTests {
    public static void main(String[] args) {
        String[] original = {"a", "b", "c"};
        String[] swapped = Pairs.swap(original, 0, 2);
        Check.eq("input is not modified", new String[]{"a", "b", "c"}, original);
        Check.eq("result is a new array", false, original == swapped);
        Check.call("same index returns an equal copy", new String[]{"a", "b", "c"}, () -> Pairs.swap(new String[]{"a", "b", "c"}, 1, 1));
        Check.call("runtime component type stays String", "java.lang.String", () -> Pairs.swap(original, 0, 1).getClass().getComponentType().getName());
        Check.call("works for a single element", new Integer[]{7}, () -> Pairs.swap(new Integer[]{7}, 0, 0));
        Check.call("negative numbers", new Integer[]{-2, 5}, () -> Pairs.swap(new Integer[]{5, -2}, 0, 1));
        Check.finish();
    }
}
`,
    },
    hints: [
      "Copy the array with `Arrays.copyOf(items, items.length)`: it keeps the runtime component type.",
      "Swap the two positions in the copy; the generic array needs an unchecked cast: `(T[]) Arrays.copyOf(...)`.",
      "Even when `i == j` the result must be a new array, not the input.",
    ],
    solution: `import java.util.Arrays;

class Pairs {
    @SuppressWarnings("unchecked")
    static <T> T[] swap(T[] items, int i, int j) {
        T[] copy = (T[]) Arrays.copyOf(items, items.length);
        T moved = copy[i];
        copy[i] = copy[j];
        copy[j] = moved;
        return copy;
    }
}
`,
    explanation:
      "Generics are erased, so the cast `(T[])` is unchecked — but `Arrays.copyOf` creates an array whose runtime component type matches `items` (here `String[]`). Returning `(T[]) new Object[n]` would compile and then fail with `ClassCastException` when the caller assigns it to `String[]`. That is the difference between compile-time erasure and runtime array types.",
  },
  {
    id: "lru-cache",
    title: "Implement an LRU cache",
    topic: "Collections",
    lab: "java_cache",
    difficulty: "stretch",
    statement: [
      "Implement a fixed-capacity least-recently-used cache (capacity is at least 1).",
      "- `get(key)` returns the stored value or `-1` when the key is absent. A successful `get` marks the key as most recently used.",
      "- `put(key, value)` inserts or updates a key and marks it as most recently used. When the cache is full, inserting a new key evicts the least recently used key first.",
      "- Keep each operation O(1) on average.",
      "",
      "This is the classic LeetCode 146 problem; `LinkedHashMap` is allowed.",
    ].join("\n"),
    examples: [
      {
        call: "new LruCache(2); put(1,1); put(2,2); get(1); put(3,3); get(2)",
        result: "-1 (2 was evicted)",
      },
      { call: "…then get(1) and get(3)", result: "1 and 3" },
    ],
    starter: `class LruCache {
    LruCache(int capacity) {
        // TODO
    }

    int get(int key) {
        return -1;
    }

    void put(int key, int value) {
        // TODO
    }
}
`,
    visible: {
      name: "LruCacheTests",
      code: `class LruCacheTests {
    public static void main(String[] args) {
        LruCache cache = new LruCache(2);
        cache.put(1, 1);
        cache.put(2, 2);
        Check.eq("get existing", 1, cache.get(1));
        cache.put(3, 3);
        Check.eq("evicts least recently used", -1, cache.get(2));
        Check.eq("keeps recently used", 1, cache.get(1));
        Check.eq("keeps new key", 3, cache.get(3));
        cache.put(1, 10);
        Check.eq("put updates existing value", 10, cache.get(1));
        cache.put(4, 4);
        Check.eq("update refreshed recency", -1, cache.get(3));
        Check.finish();
    }
}
`,
    },
    hidden: {
      name: "LruCacheHiddenTests",
      code: `class LruCacheHiddenTests {
    public static void main(String[] args) {
        LruCache single = new LruCache(1);
        single.put(1, 100);
        Check.eq("capacity one get", 100, single.get(1));
        single.put(2, 200);
        Check.eq("capacity one evicts old", -1, single.get(1));
        Check.eq("capacity one keeps new", 200, single.get(2));

        LruCache cache = new LruCache(3);
        cache.put(1, 1);
        cache.put(2, 2);
        cache.put(3, 3);
        Check.eq("hit makes key recent", 1, cache.get(1));
        cache.put(4, 4);
        Check.eq("least recently used removed", -1, cache.get(2));
        cache.put(5, 5);
        Check.eq("second eviction", -1, cache.get(3));
        Check.eq("keys 1 and 4 survive", 2,
            (cache.get(1) == 1 ? 1 : 0) + (cache.get(4) == 4 ? 1 : 0));
        cache.put(1, 9);
        cache.put(6, 6);
        Check.eq("least recently used key 5 evicted", -1, cache.get(5));
        Check.eq("key 4 survives an update elsewhere", 4, cache.get(4));
        Check.eq("updated value survives", 9, cache.get(1));
        Check.eq("new value survives", 6, cache.get(6));
        Check.finish();
    }
}
`,
    },
    hints: [
      "`LinkedHashMap` has a constructor `(initialCapacity, loadFactor, accessOrder)`. With `accessOrder = true`, `get` and `put` move the key to the end (most recent).",
      "Subclass it and override `removeEldestEntry(eldest)` to return `size() > capacity`; the map evicts the eldest key on insert.",
      "Use `entries.get(key)` for lookups so the access is recorded, and return `-1` when it returns `null`.",
    ],
    solution: `import java.util.LinkedHashMap;
import java.util.Map;

class LruCache {
    private final Map<Integer, Integer> entries;

    LruCache(int capacity) {
        if (capacity < 1) {
            throw new IllegalArgumentException("capacity must be at least 1");
        }
        this.entries = new LinkedHashMap<>(capacity, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<Integer, Integer> eldest) {
                return size() > capacity;
            }
        };
    }

    int get(int key) {
        Integer value = entries.get(key);
        return value == null ? -1 : value;
    }

    void put(int key, int value) {
        entries.put(key, value);
    }
}
`,
    explanation:
      "An access-order `LinkedHashMap` is a hash table plus a doubly linked list of entries. `get` and `put` move the key to the tail, and `removeEldestEntry` evicts the head when the size exceeds the capacity, so all operations stay O(1) on average. The classic alternative is a `HashMap` plus your own doubly linked list; `HashMap` alone cannot track recency.",
  },
  {
    id: "sum-without-boxing",
    title: "Sum without boxing in the loop",
    topic: "Bytecode & performance",
    lab: "java_bytecode",
    difficulty: "core",
    statement: [
      "`Sums.sum` returns the sum of a list of boxed integers. The current version is correct for small inputs, but the loop boxes a new `Long` on every iteration.",
      "",
      "Rewrite the loop so it performs no boxing: the compiled bytecode must not call `Integer.valueOf` or `Long.valueOf`. Keep the signature. The sum may exceed `int` range.",
    ].join("\n"),
    examples: [
      { call: "sum(List.of(1, 2, 3))", result: "6L" },
      {
        call: "bytecode check",
        result: "no Integer.valueOf / Long.valueOf calls",
      },
    ],
    starter: `import java.util.List;

class Sums {
    static long sum(List<Integer> values) {
        Long total = 0L;
        for (Integer value : values) {
            total += value;
        }
        return total;
    }
}
`,
    checks: [
      {
        kind: "bytecode-not-contains",
        label: "No boxing calls in the loop",
        patterns: ["java/lang/Integer.valueOf", "java/lang/Long.valueOf"],
        message:
          "The bytecode still calls a boxing valueOf method. Use a primitive long accumulator.",
      },
    ],
    visible: {
      name: "SumsTests",
      code: `import java.util.List;

class SumsTests {
    public static void main(String[] args) {
        Check.call("sums a small list", 6L, () -> Sums.sum(List.of(1, 2, 3)));
        Check.call("sums with negatives", -3L, () -> Sums.sum(List.of(5, -10, 2)));
        Check.call("empty list", 0L, () -> Sums.sum(List.of()));
        Check.finish();
    }
}
`,
    },
    hidden: {
      name: "SumsHiddenTests",
      code: `import java.util.ArrayList;
import java.util.List;

class SumsHiddenTests {
    public static void main(String[] args) {
        Check.call(
            "does not overflow int",
            4294967296L,
            () -> Sums.sum(List.of(Integer.MAX_VALUE, Integer.MAX_VALUE, 2)));
        List<Integer> many = new ArrayList<>();
        for (int i = 1; i <= 1000; i++) {
            many.add(i);
        }
        Check.call("sums 1000 values", 500500L, () -> Sums.sum(many));
        Check.finish();
    }
}
`,
    },
    hints: [
      "A primitive `long total` never boxes; a `Long total` boxes on every `+=` assignment.",
      "Unboxing `Integer` to `long` happens automatically (`Integer.intValue()` then widening); you do not call anything manually.",
      "After editing, check the raw bytecode in the Bytecode lab: there should be no `valueOf`, only `intValue`.",
    ],
    solution: `import java.util.List;

class Sums {
    static long sum(List<Integer> values) {
        long total = 0L;
        for (Integer value : values) {
            total += value;
        }
        return total;
    }
}
`,
    explanation:
      "`Long total += value` compiles to `total = Long.valueOf(total.longValue() + value.intValue())` — a new boxed object per iteration. With `long total`, the loop only unboxes `Integer.intValue()` and widens to `long`; no allocation happens. The hidden tests also catch an `int` accumulator, which would overflow on large values.",
  },
  {
    id: "snapshot-layout",
    title: "Fit the snapshot in 24 bytes",
    topic: "Object layout",
    lab: "java_layout",
    difficulty: "stretch",
    statement: [
      "`Snapshot` stores a tag (`0..3`), a boolean, a version (`0..30000`) and an id (`0..1,000,000`). The starter uses `long` fields and takes 40 bytes on HotSpot with default flags.",
      "",
      "Change the field types so an instance fits in **at most 24 bytes** with default compressed oops. Keep the class name, the constructor signature `Snapshot(boolean active, long tag, long id, int version)` and the accessor methods.",
      "",
      "Callers guarantee the ranges above; narrowing fields is allowed as long as the accessors still return the right values.",
    ].join("\n"),
    examples: [
      {
        call: "new Snapshot(true, 3, 1_000_000L, 30_000).tag()",
        result: "3L",
      },
      {
        call: "HotSpot instance size with default flags",
        result: "starter 40 B → target at most 24 B",
      },
    ],
    starter: `class Snapshot {
    private long tag;
    private long id;
    private boolean active;
    private int version;

    Snapshot(boolean active, long tag, long id, int version) {
        this.active = active;
        this.tag = tag;
        this.id = id;
        this.version = version;
    }

    boolean active() {
        return active;
    }

    long tag() {
        return tag;
    }

    long id() {
        return id;
    }

    int version() {
        return version;
    }
}
`,
    checks: [
      {
        kind: "layout-max-size",
        label: "Instance size at most 24 bytes",
        className: "Snapshot",
        limit: 24,
      },
    ],
    visible: {
      name: "SnapshotTests",
      code: `class SnapshotTests {
    public static void main(String[] args) {
        Snapshot snapshot = new Snapshot(true, 3L, 1_000_000L, 30_000);
        Check.eq("active", true, snapshot.active());
        Check.eq("tag", 3L, snapshot.tag());
        Check.eq("id", 1_000_000L, snapshot.id());
        Check.eq("version", 30_000, snapshot.version());
        Snapshot empty = new Snapshot(false, 0L, 0L, 0);
        Check.eq("inactive", false, empty.active());
        Check.eq("zero tag", 0L, empty.tag());
        Check.eq("zero id", 0L, empty.id());
        Check.eq("zero version", 0, empty.version());
        Check.finish();
    }
}
`,
    },
    hidden: {
      name: "SnapshotHiddenTests",
      code: `class SnapshotHiddenTests {
    public static void main(String[] args) {
        Snapshot first = new Snapshot(true, 2L, 999_999L, 1);
        Snapshot second = new Snapshot(false, 3L, 123_456L, 42);
        Check.eq("first active", true, first.active());
        Check.eq("second active", false, second.active());
        Check.eq("first tag", 2L, first.tag());
        Check.eq("second tag", 3L, second.tag());
        Check.eq("first id", 999_999L, first.id());
        Check.eq("second id", 123_456L, second.id());
        Check.eq("first version", 1, first.version());
        Check.eq("second version", 42, second.version());
        Check.eq("instances stay independent", 3L, second.tag());
        Check.finish();
    }
}
`,
    },
    hints: [
      "Count bytes before editing: with default flags the header is 12 bytes (8 mark + 4 class) and each reference is 4 bytes. The field budget is 24 − 12 = 12 bytes.",
      "`tag` only needs `byte` (0..3), `active` is already `boolean`, `version` fits in `short` (up to 32767), and `id` up to 1,000,000 fits in `int`.",
      "Cast into the narrower fields in the constructor; the accessors can keep returning `long` and `int` because Java widens automatically.",
    ],
    solution: `class Snapshot {
    private byte tag;
    private int id;
    private boolean active;
    private short version;

    Snapshot(boolean active, long tag, long id, int version) {
        this.active = active;
        this.tag = (byte) tag;
        this.id = (int) id;
        this.version = (short) version;
    }

    boolean active() {
        return active;
    }

    long tag() {
        return tag;
    }

    long id() {
        return id;
    }

    int version() {
        return version;
    }
}
`,
    explanation:
      "With compressed oops the header is 12 bytes, so a 24-byte object has 12 bytes for fields. `byte` (1) + `short` (2) + `int` (4) + `boolean` (1) = 8 bytes of fields, which fits with 4 bytes of trailing alignment padding. HotSpot reorders the fields itself (int, short, byte, boolean here), so source order does not matter — field types do. The original `long tag` and `long id` cost 16 bytes instead of 8 and push the object to 40 bytes.",
  },
];

export const exerciseTopics = [
  ...new Set(exercises.map((exercise) => exercise.topic)),
];
