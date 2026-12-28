# Vendored third-party tools

These jars are copied unmodified into `dist/assets/java/` at build time and are never
downloaded at runtime.

| File | Project | Version | Source | License |
| --- | --- | --- | --- | --- |
| `jol/jol-core-0.17.jar` | OpenJDK JOL (Java Object Layout) | 0.17 | Maven Central `org.openjdk.jol:jol-core:0.17` | GPLv2 with Classpath Exception (`licenses/jol-LICENSE.txt`) |
| `jmh/jmh-core-1.37.jar` | OpenJDK JMH | 1.37 | Maven Central `org.openjdk.jmh:jmh-core:1.37` | GPLv2 with Classpath Exception (`licenses/jmh-LICENSE.txt`) |
| `jmh/jmh-generator-annprocess-1.37.jar` | OpenJDK JMH annotation processor | 1.37 | Maven Central `org.openjdk.jmh:jmh-generator-annprocess:1.37` | GPLv2 with Classpath Exception |
| `jmh/jopt-simple-5.0.4.jar` | jopt-simple (JMH dependency) | 5.0.4 | Maven Central `net.sf.jopt-simple:jopt-simple:5.0.4` | MIT (`licenses/jopt-simple-LICENSE.txt`) |
| `jmh/commons-math3-3.6.1.jar` | Apache Commons Math (JMH dependency) | 3.6.1 | Maven Central `org.apache.commons:commons-math3:3.6.1` | Apache-2.0 (`licenses/commons-math-LICENSE.txt`, NOTICE) |

`build.mjs` concatenates our MIT license and these license texts into
`dist/assets/licenses.txt`.

To update a tool: download the new jar, update the version references in `src/assets.js`,
`src/compile.js` (JOL classpath), `src/runtime.js` (JMH classpaths), `scripts/build.mjs`, the
license files here, then run `npm test` and record the reason in
`docs/learnings/LOG.md`.
