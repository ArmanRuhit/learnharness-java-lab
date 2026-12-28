// Small, dependency-free helpers for understanding the shape of a Java snippet
// without compiling it. They are heuristics used for file naming and friendly
// validation messages; javac remains the source of truth.

function tokens(code) {
  const list = [];
  let i = 0;
  let depth = 0;
  while (i < code.length) {
    const c = code[i];
    if (c === "/" && code[i + 1] === "/") {
      const end = code.indexOf("\n", i + 2);
      i = end === -1 ? code.length : end + 1;
      continue;
    }
    if (c === "/" && code[i + 1] === "*") {
      const end = code.indexOf("*/", i + 2);
      i = end === -1 ? code.length : end + 2;
      continue;
    }
    if (c === '"') {
      if (code.startsWith('"""', i)) {
        i += 3;
        while (i < code.length) {
          if (code[i] === "\\") i += 2;
          else if (code.startsWith('"""', i)) {
            i += 3;
            break;
          } else i++;
        }
      } else {
        i++;
        while (i < code.length && code[i] !== '"') {
          if (code[i] === "\\") i++;
          i++;
        }
        i++;
      }
      continue;
    }
    if (c === "'") {
      i++;
      while (i < code.length && code[i] !== "'") {
        if (code[i] === "\\") i++;
        i++;
      }
      i++;
      continue;
    }
    if (c === "{") {
      depth++;
      i++;
      continue;
    }
    if (c === "}") {
      depth = Math.max(0, depth - 1);
      i++;
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i + 1;
      while (j < code.length && /[\w$]/.test(code[j])) j++;
      list.push({ text: code.slice(i, j), depth });
      i = j;
      continue;
    }
    if (!/\s/.test(c)) list.push({ text: c, depth });
    i++;
  }
  return list;
}

/**
 * Remove comments and blank out char/string/text-block contents while keeping
 * line structure. Used by the input policy so words in comments or literals do
 * not trigger import or API checks.
 */
export function stripJavaNoise(code) {
  let out = "";
  let i = 0;
  const blank = (text) => text.replace(/[^\n]/g, " ");
  while (i < code.length) {
    const c = code[i];
    if (c === "/" && code[i + 1] === "/") {
      let end = code.indexOf("\n", i + 2);
      if (end === -1) end = code.length;
      out += blank(code.slice(i, end));
      i = end;
      continue;
    }
    if (c === "/" && code[i + 1] === "*") {
      let end = code.indexOf("*/", i + 2);
      end = end === -1 ? code.length : end + 2;
      out += blank(code.slice(i, end));
      i = end;
      continue;
    }
    if (c === '"' && code.startsWith('"""', i)) {
      let j = i + 3;
      while (j < code.length) {
        if (code[j] === "\\") j += 2;
        else if (code.startsWith('"""', j)) {
          j += 3;
          break;
        } else j++;
      }
      out += '"""' + blank(code.slice(i + 3, Math.max(i + 3, j - 3))) + '"""';
      i = j;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < code.length && code[j] !== c) {
        if (code[j] === "\\") j++;
        j++;
      }
      j = Math.min(code.length, j + 1);
      out +=
        c +
        blank(code.slice(i + 1, Math.max(i + 1, j - 1))) +
        (j - 1 > i ? c : "");
      i = j;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

/** Top-level type declarations in source order: [{ name, isPublic, keyword }]. */
export function topLevelTypes(code) {
  const list = tokens(code);
  const types = [];
  for (let index = 0; index < list.length; index++) {
    const token = list[index];
    if (
      token.depth !== 0 ||
      !["class", "interface", "enum", "record"].includes(token.text) ||
      list[index - 1]?.text === "." // Foo.class is a class literal, not a declaration
    )
      continue;
    const name = list[index + 1];
    if (!name || name.depth !== 0 || !/^[A-Za-z_$][\w$]*$/.test(name.text))
      continue;
    let isPublic = false;
    for (let back = index - 1; back >= 0; back--) {
      const previous = list[back];
      if (previous.depth !== 0) break;
      if ([";", "}", "{"].includes(previous.text)) break;
      if (previous.text === "public") {
        isPublic = true;
        break;
      }
    }
    types.push({ name: name.text, isPublic, keyword: token.text });
  }
  return types;
}

/**
 * File name for a snippet. javac requires a public top-level type to match its
 * file name; otherwise the first top-level type name is a natural choice, so
 * stack traces say ExceptionsSample.java rather than Snippet.java.
 */
export function sourceFileName(code, fallback = "Snippet") {
  const types = topLevelTypes(code);
  const name =
    types.find((type) => type.isPublic)?.name ?? types[0]?.name ?? fallback;
  return name + ".java";
}
