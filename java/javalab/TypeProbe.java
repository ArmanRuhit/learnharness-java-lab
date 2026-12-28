package javalab;

import com.sun.source.tree.CompilationUnitTree;
import com.sun.source.tree.ExpressionTree;
import com.sun.source.tree.IdentifierTree;
import com.sun.source.tree.LambdaExpressionTree;
import com.sun.source.tree.LiteralTree;
import com.sun.source.tree.MemberSelectTree;
import com.sun.source.tree.MethodInvocationTree;
import com.sun.source.tree.Tree;
import com.sun.source.tree.VariableTree;
import com.sun.source.util.JavacTask;
import com.sun.source.util.SourcePositions;
import com.sun.source.util.TreePath;
import com.sun.source.util.TreePathScanner;
import com.sun.source.util.Trees;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import javax.lang.model.element.Element;
import javax.lang.model.element.ExecutableElement;
import javax.lang.model.element.TypeElement;
import javax.lang.model.element.VariableElement;
import javax.lang.model.type.TypeMirror;
import javax.lang.model.util.Types;
import javax.tools.Diagnostic;
import javax.tools.DiagnosticCollector;
import javax.tools.JavaCompiler;
import javax.tools.JavaFileObject;
import javax.tools.SimpleJavaFileObject;
import javax.tools.ToolProvider;

/**
 * Type inspector for the Types lab.
 *
 * Reads a self-contained Java source file and reports:
 *  - the static type, erased type and resolved symbol of every JAVA_LAB(expr) argument
 *  - the inferred type of every local variable declared with var
 *
 * The file is parsed and attributed in memory with javac's public compiler API.
 * Annotation processing is disabled; no user class is loaded or executed.
 */
public final class TypeProbe {
    private TypeProbe() {}

    private record Row(long position, String kind, String name, String type, String erased, String symbol, String constant) {}

    private record VarRef(TreePath path, String name, long position) {}

    public static void main(String[] args) throws Exception {
        if (args.length != 1) throw new IllegalArgumentException("expected one source file");
        Path path = Path.of(args[0]);
        String userSource = Files.readString(path, StandardCharsets.UTF_8);
        // The packaged class is in the default package, so a static import is valid here.
        String source = "import static javalab.Markers.JAVA_LAB;\n" + userSource;

        JavaFileObject file = new SimpleJavaFileObject(
                URI.create("string:///" + path.getFileName()), JavaFileObject.Kind.SOURCE) {
            @Override
            public CharSequence getCharContent(boolean ignoreEncodingErrors) {
                return source;
            }
        };

        JavaCompiler compiler = ToolProvider.getSystemJavaCompiler();
        if (compiler == null) throw new IllegalStateException("A full JDK is required (javac was not found).");
        DiagnosticCollector<JavaFileObject> diagnostics = new DiagnosticCollector<>();
        JavacTask task = (JavacTask) compiler.getTask(
                null,
                null,
                diagnostics,
                List.of("-proc:none", "-Xlint:none", "-classpath", System.getProperty("java.class.path")),
                null,
                List.of(file));

        List<CompilationUnitTree> units = new ArrayList<>();
        for (CompilationUnitTree unit : task.parse()) units.add(unit);

        Trees trees = Trees.instance(task);
        Types types = task.getTypes();
        SourcePositions positions = trees.getSourcePositions();

        // "var" has no type tree after attribution, so remember the declarations
        // while the freshly parsed trees still carry valid source positions.
        List<VarRef> vars = new ArrayList<>();
        for (CompilationUnitTree unit : units) {
            new TreePathScanner<Void, Void>() {
                @Override
                public Void visitVariable(VariableTree node, Void ignored) {
                    TreePath parent = getCurrentPath().getParentPath();
                    boolean lambdaParameter = parent != null && parent.getLeaf() instanceof LambdaExpressionTree;
                    if (node.getType() == null && !lambdaParameter) {
                        vars.add(new VarRef(getCurrentPath(), node.getName().toString(),
                                positions.getStartPosition(unit, node)));
                    }
                    return super.visitVariable(node, ignored);
                }
            }.scan(unit, null);
        }

        task.analyze();

        List<String> errors = new ArrayList<>();
        for (Diagnostic<? extends JavaFileObject> diagnostic : diagnostics.getDiagnostics()) {
            if (diagnostic.getKind() != Diagnostic.Kind.ERROR) continue;
            // The injected static import occupies line 1.
            long line = diagnostic.getLineNumber();
            long adjusted = line <= 1 ? 1 : line - 1;
            errors.add(adjusted + ":" + diagnostic.getColumnNumber() + ": "
                    + diagnostic.getMessage(Locale.ENGLISH));
        }

        List<Row> rows = new ArrayList<>();
        for (CompilationUnitTree unit : units) {
            new TreePathScanner<Void, Void>() {
                @Override
                public Void visitMethodInvocation(MethodInvocationTree node, Void ignored) {
                    if (node.getMethodSelect() instanceof IdentifierTree id
                            && id.getName().contentEquals("JAVA_LAB")
                            && !node.getArguments().isEmpty()) {
                        ExpressionTree argument = node.getArguments().get(0);
                        TreePath argumentPath = new TreePath(getCurrentPath(), argument);
                        TypeMirror type = trees.getTypeMirror(argumentPath);
                        Element element = trees.getElement(argumentPath);
                        String constant = argument instanceof LiteralTree literal
                                ? String.valueOf(literal.getValue())
                                : "";
                        rows.add(new Row(
                                positions.getStartPosition(unit, argument),
                                "expression",
                                text(unit, positions, argument),
                                typeName(type),
                                type == null ? "?" : typeName(types.erasure(type)),
                                describe(element),
                                constant));
                    }
                    return super.visitMethodInvocation(node, ignored);
                }
            }.scan(unit, null);
        }

        for (VarRef var : vars) {
            Element element = trees.getElement(var.path());
            TypeMirror type = element != null ? element.asType() : trees.getTypeMirror(var.path());
            rows.add(new Row(
                    var.position(),
                    "var",
                    var.name(),
                    typeName(type),
                    type == null ? "?" : typeName(types.erasure(type)),
                    describe(element),
                    ""));
        }

        rows.sort(Comparator.comparingLong(Row::position));

        StringBuilder out = new StringBuilder();
        out.append("{\"errors\":[");
        for (int i = 0; i < errors.size(); i++) {
            if (i > 0) out.append(',');
            out.append(json(errors.get(i)));
        }
        out.append("],\"rows\":[");
        for (int i = 0; i < rows.size(); i++) {
            Row row = rows.get(i);
            if (i > 0) out.append(',');
            out.append("{\"kind\":").append(json(row.kind()))
                    .append(",\"name\":").append(json(row.name()))
                    .append(",\"type\":").append(json(row.type()))
                    .append(",\"erased\":").append(json(row.erased()))
                    .append(",\"symbol\":").append(json(row.symbol()))
                    .append(",\"constant\":").append(json(row.constant()))
                    .append('}');
        }
        out.append("]}");
        System.out.println(out);
    }

    private static String text(CompilationUnitTree unit, SourcePositions positions, Tree tree) {
        try {
            long start = positions.getStartPosition(unit, tree);
            long end = positions.getEndPosition(unit, tree);
            if (start < 0 || end < start) return "";
            return unit.getSourceFile().getCharContent(true)
                    .toString()
                    .substring((int) start, (int) end)
                    .replaceAll("\\s+", " ")
                    .trim();
        } catch (IOException | RuntimeException e) {
            return "?";
        }
    }

    private static String typeName(TypeMirror type) {
        return type == null ? "?" : type.toString().replaceAll("@[\\w.]+ ", "");
    }

    private static String describe(Element element) {
        if (element == null) return "";
        return switch (element.getKind()) {
            case METHOD, CONSTRUCTOR -> {
                ExecutableElement method = (ExecutableElement) element;
                List<String> parameters = new ArrayList<>();
                for (VariableElement parameter : method.getParameters()) {
                    parameters.add(typeName(parameter.asType()));
                }
                String owner = method.getEnclosingElement() instanceof TypeElement type
                        ? type.getQualifiedName().toString()
                        : "";
                yield owner + "." + method.getSimpleName() + "(" + String.join(", ", parameters) + ")";
            }
            case LOCAL_VARIABLE, PARAMETER, FIELD -> {
                VariableElement variable = (VariableElement) element;
                Object constant = variable.getConstantValue();
                yield element.getKind().toString().toLowerCase(Locale.ROOT) + " " + variable.getSimpleName()
                        + (constant == null ? "" : " (constant " + constant + ")");
            }
            default -> element.getKind().toString().toLowerCase(Locale.ROOT) + " " + element.getSimpleName();
        };
    }

    private static String json(String value) {
        if (value == null) return "null";
        StringBuilder out = new StringBuilder("\"");
        for (char c : value.toCharArray()) {
            switch (c) {
                case '"' -> out.append("\\\"");
                case '\\' -> out.append("\\\\");
                case '\n' -> out.append("\\n");
                case '\r' -> out.append("\\r");
                case '\t' -> out.append("\\t");
                default -> {
                    if (c < 0x20) out.append(String.format("\\u%04x", (int) c));
                    else out.append(c);
                }
            }
        }
        return out.append('"').toString();
    }
}
