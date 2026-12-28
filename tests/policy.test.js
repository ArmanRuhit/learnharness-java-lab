import assert from "node:assert/strict";
import { test } from "node:test";
import { validate } from "../src/policy.js";
import { sourceFileName, topLevelTypes } from "../src/javasource.js";
import { tools } from "../src/shared.js";

const request = (tool, overrides = {}) => ({
  tool,
  code: tools[tool].sample,
  record: "Sample",
  ...overrides,
});

test("accepts every sample with its defaults", () => {
  for (const name of Object.keys(tools)) {
    const input = validate(request(name));
    assert.equal(input.tool, name);
    assert.equal(input.release, "21");
  }
  const cache = validate(request("java_cache"));
  assert.deepEqual([cache.lineSize, cache.sets, cache.ways], [64, 4, 1]);
});

test("rejects missing code, oversized code, packages and control characters", () => {
  assert.throws(
    () => validate({ tool: "java_bytecode", code: "   " }),
    /Supply 1 to 12000 characters/,
  );
  assert.throws(
    () =>
      validate({
        tool: "java_bytecode",
        code: "class A {}" + " ".repeat(12001),
      }),
    /Supply 1 to 12000 characters/,
  );
  assert.throws(
    () =>
      validate({ tool: "java_bytecode", code: "package demo;\nclass A {}" }),
    /default package/,
  );
  assert.throws(
    () => validate({ tool: "java_bytecode", code: "class A {}\u2028" }),
    /control characters/,
  );
});

test("only allows ordinary java.* imports", () => {
  assert.doesNotThrow(() =>
    validate(
      request("java_bytecode", {
        code:
          "import java.util.List;\nimport static java.lang.Math.max;\n" +
          tools.java_bytecode.sample,
      }),
    ),
  );
  assert.throws(
    () =>
      validate({
        tool: "java_bytecode",
        code: "import org.example.Thing;\nclass A {}",
      }),
    /Only JDK imports starting with java\./,
  );
  // A second import sharing a line must still be checked.
  assert.throws(
    () =>
      validate({
        tool: "java_bytecode",
        code: "import java.util.List; import org.example.Thing;\nclass A {}",
      }),
    /Only JDK imports starting with java\./,
  );
  assert.doesNotThrow(() =>
    validate({
      tool: "java_bytecode",
      code: "// import org.example.Thing;\nclass A {}",
    }),
  );
});

test("runtime labs block file, network, reflection and process APIs", () => {
  for (const snippet of [
    "import java.io.File;\nclass A { public static void main(String[] a) {} }",
    "import java.net.Socket;\nclass A { public static void main(String[] a) {} }",
    "import java.lang.reflect.Method;\nclass A { public static void main(String[] a) {} }",
    'class A { public static void main(String[] a) { Runtime.getRuntime().exec("ls"); } }',
    'class A { public static void main(String[] a) { new ProcessBuilder("ls"); } }',
    'class A { public static void main(String[] a) { Class.forName("java.io.File"); } }',
    "class A { public static void main(String[] a) { java.nio.file.Files.readString(null); } }",
  ])
    assert.throws(
      () => validate({ tool: "java_exceptions", code: snippet }),
      /blocked|not available/,
    );
  assert.doesNotThrow(() =>
    validate({
      tool: "java_exceptions",
      code: "import java.util.*;\nclass A { public static void main(String[] a) { List<Integer> xs = new ArrayList<>(); } }",
    }),
  );
});

test("compile labs require a top-level type and valid release/record", () => {
  assert.throws(
    () => validate({ tool: "java_bytecode", code: "int x = 1;" }),
    /top-level class/,
  );
  assert.throws(
    () =>
      validate({
        tool: "java_bytecode",
        code: tools.java_bytecode.sample,
        release: "7",
      }),
    /Choose Java 21, 17, 11 or 8/,
  );
  assert.throws(
    () =>
      validate({
        tool: "java_layout",
        code: "class Sample { int x; }",
        record: "Sample.x",
      }),
    /simple name of a top-level class/,
  );
  assert.throws(
    () =>
      validate({
        tool: "java_layout",
        code: "class Sample { int x; }",
        record: "Other",
      }),
    /does not define a top-level type named Other/,
  );
  assert.throws(
    () =>
      validate({
        tool: "java_layout",
        code: "class Sample { int x; }",
        compressedOops: "yes",
      }),
    /must be booleans/,
  );
});

test("types lab limits markers to 12 and needs a class", () => {
  const marker = "JAVA_LAB(1);";
  const code = "class A { void f() { " + marker.repeat(13) + " } }";
  assert.throws(
    () => validate({ tool: "java_types", code }),
    /at most 12 JAVA_LAB/,
  );
  assert.throws(
    () => validate({ tool: "java_types", code: "JAVA_LAB(1);" }),
    /inside a class/,
  );
});

test("benchmark input must be exactly the two static methods", () => {
  assert.throws(
    () =>
      validate({
        tool: "java_benchmark",
        code: "import java.util.*;\n" + tools.java_benchmark.sample,
      }),
    /imports and packages are not supported/,
  );
  assert.throws(
    () =>
      validate({
        tool: "java_benchmark",
        code: "static long a(long x) { return x; }",
      }),
    /static long a\(long x\) and static long b\(long x\)/,
  );
  assert.throws(
    () =>
      validate({
        tool: "java_benchmark",
        code:
          tools.java_benchmark.sample +
          "\npublic static void main(String[] a) {}",
      }),
    /Do not include a main method/,
  );
});

test("cache geometry options are enumerated", () => {
  assert.throws(
    () => validate(request("java_cache", { ways: 3 })),
    /ways must be one of/,
  );
  assert.throws(
    () => validate(request("java_cache", { lineSize: 100 })),
    /lineSize must be one of/,
  );
});

test("top-level type detection ignores nested types, comments and class literals", () => {
  const code = `// public class Fake {}
/* class AlsoFake {} */
import java.util.List;
public class Outer {
    public static class Inner {}
    Runnable r = () -> {};
    Class<?> c = String.class;
    String s = "class TextFake {}";
    char q = '}';
}
class Helper {}
`;
  assert.deepEqual(topLevelTypes(code), [
    { name: "Outer", isPublic: true, keyword: "class" },
    { name: "Helper", isPublic: false, keyword: "class" },
  ]);
  assert.equal(sourceFileName(code), "Outer.java");
  assert.equal(
    sourceFileName("class ExceptionsSample {}"),
    "ExceptionsSample.java",
  );
  assert.equal(sourceFileName("void helper() {}"), "Snippet.java");
  assert.deepEqual(topLevelTypes("public record Point(int x, int y) {}"), [
    { name: "Point", isPublic: true, keyword: "record" },
  ]);
});
