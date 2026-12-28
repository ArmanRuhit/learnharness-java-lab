package javalab;

import org.openjdk.jol.info.ClassLayout;

/**
 * Prints the HotSpot field layout of a named class from the given classpath.
 * The class is loaded without initialization, so static initializers do not run.
 */
public final class JolProbe {
    private JolProbe() {}

    public static void main(String[] args) throws Exception {
        if (args.length != 1) throw new IllegalArgumentException("expected one class name");
        Class<?> type = Class.forName(args[0], false, Thread.currentThread().getContextClassLoader());
        System.out.print(ClassLayout.parseClass(type).toPrintable());
    }
}
