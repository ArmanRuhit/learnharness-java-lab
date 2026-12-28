// Catalog shared by the browser view and the Node backend.
// Keep this file free of Node imports: the frontend bundles it.

export const releases = ["21", "17", "11", "8"];
export const releaseLabels = {
  21: "Java 21",
  17: "Java 17",
  11: "Java 11",
  8: "Java 8",
};

export const maxCode = 12000;
export const maxRuntimeSeconds = 4;

export const tools = {
  java_bytecode: {
    label: "Bytecode",
    category: "compile",
    hint: "Compile a class and disassemble it with javap. Change the release to see what javac emits across Java versions.",
    sample: `import java.util.List;

class BytecodeSample {
    static int times5(int x) {
        return x * 5;
    }

    static String greet(String name) {
        return "Hello, " + name + "!";
    }

    static int sum(List<Integer> xs) {
        int total = 0;
        for (int x : xs) total += x;
        return total;
    }

    static Runnable task(int n) {
        return () -> System.out.println(n);
    }
}`,
    challenge:
      "Switch from Java 21 to Java 8. What replaces invokedynamic in greet()?",
    description:
      "Compile a self-contained Java source snippet with javac and disassemble the top-level classes with javap -c -p. Does not run user code. Supply one or more top-level classes in the default package (no package declaration). release selects the Java target: 21, 17, 11 or 8.",
  },
  java_layout: {
    label: "Object layout",
    category: "compile",
    hint: "Define a class or record, then enter its simple top-level name. Toggle compressed oops and compressed class pointers to compare HotSpot layouts.",
    sample: `class Sample {
    char tag;
    double value;
    int id;
    boolean flag;
    String name;
}`,
    challenge:
      "How many bytes are used by the object header? Why did HotSpot reorder the fields?",
    description:
      "Compile a class defined in code and print its native HotSpot object layout with JOL: header, field offsets, sizes, padding, space losses and instance size. Give the simple top-level class or record name in record. compressedOops and compressedClassPointers toggle the matching JVM flags. Does not run or initialize user code.",
  },
  java_types: {
    label: "Types",
    category: "compile",
    hint: "Put JAVA_LAB(expression); inside a class for each expression to inspect. Local variables declared with var are reported automatically. Nothing is executed.",
    sample: `import java.util.List;

class TypesSample {
    void inspect() {
        int n = 42;
        var total = n + 1.5;
        var names = List.of("a", "b");
        JAVA_LAB(n + 1L);
        JAVA_LAB(total);
        JAVA_LAB(names.get(0));
        JAVA_LAB(Math.max(1, 2));
        JAVA_LAB(Integer.valueOf(7));
        JAVA_LAB(names);
        JAVA_LAB(n > 0 ? "yes" : 0);
    }
}`,
    challenge:
      "Look at the erased column for names: where does the <String> information live at runtime?",
    description:
      "Report javac's resolved types without executing code. Put up to 12 JAVA_LAB(expression); statements inside a class and/or declare locals with var. Returns each expression's static type, erased type, resolved symbol or selected overload, and constant value, plus the inferred type of every var declaration. Use only JDK imports starting with java.",
  },
  java_exceptions: {
    label: "Exceptions",
    category: "runtime",
    runtime: true,
    hint: "Write a complete program with main(). It runs locally after your approval. Read the exception, its helpful message and the first frame.",
    sample: `class ExceptionsSample {
    record User(String name) {}

    public static void main(String[] args) {
        User[] users = new User[2];
        users[0] = new User("Ada");
        System.out.println("first: " + users[0].name().length());
        System.out.println("second: " + users[1].name().length());
    }
}`,
    challenge:
      "Read the helpful NullPointerException message first: which expression is null, and where was it created?",
    description:
      "Request a learner-approved local run of a small teaching program with a main method. Returns the parsed exception chain (type, helpful message, stack frames with lines, causes, suppressed exceptions) and stdout, or the normal output when no exception escapes. Self-contained default-package source only; imports are limited to java.* except I/O, network, reflection and process APIs.",
  },
  java_resources: {
    label: "Resources",
    category: "runtime",
    runtime: true,
    hint: "Use the built-in Trace class in main(): new Trace(), new Trace(label) or new Trace(label, true) where close() throws. Resources close in reverse order at the end of try-with-resources.",
    sample: `class ResourcesSample {
    public static void main(String[] args) {
        try (Trace a = new Trace("a"); Trace b = new Trace("b")) {
            System.out.println("inside try");
        }
    }
}`,
    challenge:
      "In what order do the resources close? Add a nested try-with-resources or make one close() throw and predict the exception chain.",
    description:
      "Request a learner-approved trace of try-with-resources cleanup. Write a main using the provided Trace class: new Trace(), new Trace(label), or new Trace(label, true) whose close() throws IllegalStateException. Returns open/close events, live resources, stdout and any exception chain. Shows deterministic close order and suppressed exceptions; Java has no destructors.",
  },
  java_benchmark: {
    label: "Benchmark",
    category: "runtime",
    runtime: true,
    hint: "Define static long a(long x) and static long b(long x) only. JMH warms up, forks a JVM and measures average time in ns/op.",
    sample: `static long a(long x) {
    return x * 5L;
}

static long b(long x) {
    return (x << 2) + x;
}`,
    challenge:
      "Will the JIT make both methods equally fast? Check every measurement iteration, not only the score.",
    description:
      "Request a learner-approved JMH benchmark of two pure static methods with signatures static long a(long x) and static long b(long x). Supply only those two method definitions: no imports, package, classes or main. JMH forks a JVM, warms up, measures average time in ns/op and feeds each result back into the next call. Small absolute times can be affected by constant folding and JIT decisions; treat differences cautiously.",
  },
  java_threads: {
    label: "Threads",
    category: "simulation",
    model: true,
    hint: "One line per thread. Use load, add N, store, fetch_add N, lock X or unlock X. One shared, sequentially consistent atomic counter starts at zero.",
    sample: "load, add 1, store\nload, add 1, store",
    challenge:
      "Find a schedule where two increments leave the counter at 1. Then replace each line with fetch_add 1 and try again.",
    description:
      "Simulate a shared counter starting at 0 with Java-like atomic semantics. code must contain 2 to 4 lines, one per thread, with up to 16 comma-separated operations per line: load, add N, store, fetch_add N, lock X, unlock X. Match every lock with an unlock. Returns serial and round-robin schedules and supports interactive stepping.",
  },
  java_cache: {
    label: "Cache",
    category: "simulation",
    model: true,
    hint: "Enter byte addresses in decimal or hex. Each access reads one byte. Change line size, number of sets or ways to explore locality.",
    sample: "0 64 256 0 64 256 0",
    challenge: "Change Ways from 1 to 2. Which misses turn into hits?",
    description:
      "Simulate a cold set-associative LRU cache. Supply 1 to 128 space-separated decimal or hex byte addresses in code, one byte read per access. Defaults: 64-byte lines, 4 sets, 1 way. lineSize, sets and ways accept the listed integer options.",
  },
};

export const toolNames = Object.keys(tools);
