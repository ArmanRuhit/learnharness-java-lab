import { join } from "node:path";

let pluginDirectory = null;

/** Set by backend activate() from ctx.directory (or by tests). */
export function setPluginDirectory(directory) {
  pluginDirectory = directory || null;
}

export function pluginDirectoryPath() {
  if (!pluginDirectory)
    throw new Error("Java Lab plugin directory is not configured.");
  return pluginDirectory;
}

export function pluginAssets() {
  const java = join(pluginDirectoryPath(), "assets", "java");
  return {
    java,
    jar: join(java, "javalab.jar"),
    jol: join(java, "jol-core-0.17.jar"),
    jmhCore: join(java, "jmh-core-1.37.jar"),
    jmhProcessor: join(java, "jmh-generator-annprocess-1.37.jar"),
    jopt: join(java, "jopt-simple-5.0.4.jar"),
    commonsMath: join(java, "commons-math3-3.6.1.jar"),
  };
}
