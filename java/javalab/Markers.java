package javalab;

/**
 * Compile-time marker used by the Types lab. TypeProbe injects a static import
 * for JAVA_LAB and then inspects the argument of every JAVA_LAB(...) call with
 * javac's own attribution. Nothing here is executed.
 */
public final class Markers {
    private Markers() {}

    public static <T> void JAVA_LAB(T value) {}
}
