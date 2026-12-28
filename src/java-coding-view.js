// Frontend renderer for the native `java_coding` problem type (E4).
// Runs inside the host practice dock without Node or host UI imports. Root
// nodes carry `.jl-app` so the plugin's scoped CSS variables and classes apply.

import { maxCode } from "./shared.js";
import { CONTRACT_VERSION, PROBLEM_TYPE_ID } from "./java-coding-contract.js";

const MAX_SUBMITTED_CODE = maxCode;

function make(doc, tag, className, ...children) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  for (const child of children) addChild(doc, node, child);
  return node;
}

function addChild(doc, node, child) {
  if (child === null || child === undefined || child === false) return;
  if (Array.isArray(child)) {
    for (const item of child) addChild(doc, node, item);
    return;
  }
  if (typeof child === "string" || typeof child === "number") {
    node.append(doc.createTextNode(String(child)));
    return;
  }
  if (typeof child === "object" && "nodeType" in child) {
    node.append(child);
  }
}

function payloadOf(context) {
  const payload = context?.input?.payload;
  return payload && typeof payload === "object" ? payload : {};
}

function stringList(value) {
  return Array.isArray(value)
    ? value.filter((item) => typeof item === "string" && item.trim())
    : [];
}

function submissionCode(submission) {
  if (
    submission &&
    (submission.status === "ready" || submission.status === "unready") &&
    typeof submission.value === "string"
  )
    return submission.value;
  return null;
}

function readyStatus(code) {
  return /\S/.test(code) ? "ready" : "unready";
}

/* ------------------------------------------------------------------ */
/* Submission editor                                                   */
/* ------------------------------------------------------------------ */

function mountEditor(container, props) {
  const doc = container.ownerDocument;
  const payload = payloadOf(props);
  const starter = typeof payload.starter === "string" ? payload.starter : "";
  const initial = submissionCode(props.submission) ?? starter;
  const root = make(doc, "div", "jl-app jl-coding-dock");
  let disposed = false;
  let active = props.active === true;

  const constraints = stringList(payload.constraints);
  if (constraints.length) {
    const list = make(doc, "ul", "jl-coding-list");
    for (const item of constraints) list.append(make(doc, "li", "", item));
    root.append(
      make(
        doc,
        "div",
        "jl-coding-constraints",
        make(doc, "div", "jl-nested-label", "Constraints"),
        list,
      ),
    );
  }

  const hints = stringList(payload.hints);
  if (hints.length) {
    const list = make(doc, "ul", "jl-coding-list");
    for (const item of hints) list.append(make(doc, "li", "", item));
    root.append(
      make(
        doc,
        "details",
        "jl-details jl-coding-hints",
        make(doc, "summary", "", "Hints"),
        list,
      ),
    );
  }

  const source = make(doc, "div", "jl-source");
  source.append(
    make(
      doc,
      "div",
      "jl-row jl-wrap jl-coding-source-head",
      make(doc, "strong", "", "Solution.java"),
      make(
        doc,
        "span",
        "jl-caption",
        "Compiles and runs in the sandbox on Submit.",
      ),
    ),
  );
  const textarea = make(doc, "textarea", "jl-code");
  textarea.value = initial;
  textarea.setAttribute("spellcheck", "false");
  textarea.setAttribute("autocapitalize", "off");
  textarea.setAttribute("autocomplete", "off");
  textarea.setAttribute("wrap", "off");
  textarea.setAttribute("aria-label", "Java solution");
  textarea.setAttribute("rows", "12");
  textarea.maxLength = maxCode;
  textarea.readOnly = !active;
  source.append(textarea);
  root.append(source);
  container.append(root);

  const signal = props.signal;
  const publish = (code) => {
    if (disposed || signal?.aborted) return;
    if (typeof props.onChange === "function")
      props.onChange({ status: readyStatus(code), value: code });
  };

  const onInput = () => {
    if (disposed || !active) return;
    publish(textarea.value);
  };
  textarea.addEventListener("input", onInput);

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    textarea.removeEventListener("input", onInput);
    signal?.removeEventListener?.("abort", dispose);
    root.remove();
  };
  if (signal?.aborted) {
    dispose();
    return {
      update() {},
      focus() {},
      handleKeyDown() {
        return "pass";
      },
      dispose,
    };
  }
  signal?.addEventListener?.("abort", dispose, { once: true });
  publish(initial);

  const insertNewline = () => {
    const value = textarea.value;
    const start = textarea.selectionStart ?? value.length;
    const end = textarea.selectionEnd ?? start;
    textarea.value = value.slice(0, start) + "\n" + value.slice(end);
    const cursor = start + 1;
    textarea.setSelectionRange?.(cursor, cursor);
    publish(textarea.value);
  };

  return {
    update(next) {
      if (disposed) return;
      active = next?.active === true;
      textarea.readOnly = !active;
      const incoming = submissionCode(next?.submission);
      if (incoming !== null && incoming !== textarea.value)
        textarea.value = incoming;
    },
    focus() {
      if (!disposed && active && !signal?.aborted) textarea.focus();
    },
    handleKeyDown(key) {
      if (disposed || !active || signal?.aborted) return "pass";
      if (key === "Enter" || key === "Shift+Enter") {
        insertNewline();
        return "handled";
      }
      return "pass";
    },
    dispose,
  };
}

/* ------------------------------------------------------------------ */
/* Submitted view                                                      */
/* ------------------------------------------------------------------ */

function tag(doc, text, ok) {
  return make(doc, "span", "jl-tag " + (ok ? "jl-hit" : "jl-miss"), text);
}

function rowNode(doc, row) {
  const ok = row?.status === "pass";
  const line = make(
    doc,
    "div",
    "jl-ex-row",
    tag(doc, ok ? "PASS" : "FAIL", ok),
    make(
      doc,
      "span",
      "jl-ex-row-label",
      typeof row?.label === "string" && row.label ? row.label : "Check",
    ),
  );
  if (!ok) {
    const detail = make(doc, "div", "jl-ex-row-detail");
    if (typeof row?.expected === "string")
      detail.append(make(doc, "span", "", "expected: " + row.expected));
    if (typeof row?.actual === "string")
      detail.append(make(doc, "span", "", "actual: " + row.actual));
    if (typeof row?.message === "string" && row.message)
      detail.append(make(doc, "span", "jl-muted", row.message));
    if (detail.childNodes.length) line.append(detail);
  }
  return line;
}

function visibleCard(doc, suite) {
  const rows = Array.isArray(suite?.rows) ? suite.rows : [];
  const passed = Number.isFinite(suite?.passed) ? suite.passed : 0;
  const total = Number.isFinite(suite?.total) ? suite.total : 0;
  const card = make(
    doc,
    "div",
    "jl-card jl-coding-suite",
    make(
      doc,
      "div",
      "jl-row jl-wrap",
      make(doc, "strong", "", "Sample tests"),
      make(doc, "span", "jl-caption", `${passed}/${total} passed`),
    ),
  );
  if (rows.length) {
    const list = make(doc, "div", "jl-ex-rows");
    for (const row of rows) list.append(rowNode(doc, row));
    card.append(list);
  } else if (!suite?.error && suite?.complete) {
    card.append(
      make(doc, "div", "jl-caption", "No visible test rows were reported."),
    );
  }
  if (Number.isFinite(suite?.rowsOmitted) && suite.rowsOmitted > 0)
    card.append(
      make(
        doc,
        "div",
        "jl-caption",
        `${suite.rowsOmitted} more visible row(s) omitted from this view.`,
      ),
    );
  if (suite?.complete !== true)
    card.append(
      make(
        doc,
        "div",
        "jl-caption",
        "The visible suite stopped before finishing (missing Check.finish or a thrown error).",
      ),
    );
  if (typeof suite?.error === "string" && suite.error)
    card.append(make(doc, "pre", "jl-error", suite.error));
  return card;
}

function hiddenCard(doc, hidden) {
  if (!hidden || typeof hidden !== "object") return null;
  const card = make(
    doc,
    "div",
    "jl-card jl-coding-suite jl-coding-hidden",
    make(doc, "strong", "", "Hidden tests"),
  );
  if (hidden.ran !== true) {
    card.append(
      make(
        doc,
        "div",
        "jl-caption",
        "Hidden tests did not run because the visible suite stopped early.",
      ),
    );
    return card;
  }
  const passed = Number.isFinite(hidden.passed) ? hidden.passed : 0;
  const failed = Number.isFinite(hidden.failed) ? hidden.failed : 0;
  const total = Number.isFinite(hidden.total) ? hidden.total : 0;
  card.append(
    make(doc, "div", "jl-caption", `${passed}/${total} hidden checks passed`),
  );
  if (hidden.firstFailure) {
    const failure = make(
      doc,
      "div",
      "jl-card jl-ex-fail jl-coding-first-failure",
      make(doc, "div", "jl-nested-label", "First mismatch"),
      rowNode(doc, hidden.firstFailure),
    );
    card.append(failure);
  }
  if (failed > 1)
    card.append(
      make(
        doc,
        "div",
        "jl-caption",
        `${failed - 1} more hidden ${failed - 1 === 1 ? "mismatch is" : "mismatches are"} counted but not shown.`,
      ),
    );
  if (hidden.complete !== true)
    card.append(
      make(
        doc,
        "div",
        "jl-caption",
        "The hidden suite stopped before finishing.",
      ),
    );
  if (typeof hidden.error === "string" && hidden.error)
    card.append(make(doc, "pre", "jl-error", hidden.error));
  if (
    hidden.complete === true &&
    failed === 0 &&
    !hidden.error &&
    !hidden.firstFailure
  )
    card.append(make(doc, "div", "jl-caption", "All hidden checks passed."));
  return card;
}

function checksCards(doc, checks) {
  if (!Array.isArray(checks) || checks.length === 0) return [];
  return checks.map((check) => {
    const ok = check?.pass === true;
    const card = make(
      doc,
      "div",
      "jl-card jl-ex-check-card",
      make(
        doc,
        "div",
        "jl-row jl-wrap",
        tag(doc, ok ? "PASS" : "FAIL", ok),
        make(
          doc,
          "span",
          "jl-ex-row-label",
          typeof check?.label === "string" && check.label
            ? check.label
            : check?.kind || "Structural check",
        ),
      ),
    );
    if (typeof check?.detail === "string" && check.detail)
      card.append(make(doc, "div", "jl-caption", check.detail));
    return card;
  });
}

function verifiedLabel(obs) {
  const compiler = typeof obs.compiler === "string" ? obs.compiler : "";
  const javaVersion =
    typeof obs.javaVersion === "string" ? obs.javaVersion : "";
  if (compiler && javaVersion && !compiler.includes(javaVersion))
    return `${compiler} · Java ${javaVersion}`;
  if (compiler) return compiler;
  if (javaVersion) return `Java ${javaVersion}`;
  return "";
}

function renderObservation(doc, obs) {
  const wrap = make(doc, "div", "jl-stack jl-coding-observations");
  const compiler = verifiedLabel(obs);
  if (compiler)
    wrap.append(make(doc, "div", "jl-caption", "Verified with " + compiler));

  if (obs.status === "policy_error" || obs.status === "compile_error") {
    const title =
      obs.status === "policy_error"
        ? "Submission policy check failed"
        : "Compilation failed";
    const card = make(
      doc,
      "div",
      "jl-card jl-ex-fail jl-coding-failure",
      make(doc, "strong", "", title),
      make(
        doc,
        "pre",
        "jl-error",
        typeof obs.message === "string" && obs.message
          ? obs.message
          : title + ".",
      ),
    );
    if (obs.hidden?.present && obs.hidden?.ran !== true)
      card.append(make(doc, "div", "jl-caption", "Tests were not run."));
    wrap.append(card);
    return wrap;
  }

  const checks = checksCards(doc, obs.checks);
  for (const card of checks) wrap.append(card);
  if (obs.visible) wrap.append(visibleCard(doc, obs.visible));
  const hidden = hiddenCard(doc, obs.hidden);
  if (hidden) wrap.append(hidden);
  if (
    typeof obs.status === "string" &&
    obs.status !== "passed" &&
    obs.status !== "failed" &&
    obs.status !== "runtime_error"
  )
    wrap.append(
      make(
        doc,
        "div",
        "jl-caption",
        "Verification finished with an unrecognized status.",
      ),
    );
  if (obs.status === "runtime_error")
    wrap.append(
      make(
        doc,
        "div",
        "jl-caption",
        "The sandbox run ended with an error or did not finish.",
      ),
    );
  return wrap;
}

function mountSubmitted(container, context) {
  const signal = context?.signal;
  if (signal?.aborted) return undefined;
  const doc = container.ownerDocument;
  const payload = payloadOf(context);
  const root = make(doc, "div", "jl-app jl-coding-submitted jl-stack");
  const title = typeof payload.title === "string" ? payload.title.trim() : "";
  if (title)
    root.append(
      make(
        doc,
        "div",
        "jl-row jl-wrap jl-coding-title",
        make(doc, "strong", "", title),
      ),
    );

  const code =
    typeof context?.submission === "string"
      ? context.submission
      : JSON.stringify(context?.submission ?? null);
  const codeCard = make(
    doc,
    "div",
    "jl-card jl-coding-code",
    make(doc, "strong", "", "Submitted code"),
  );
  const pre = make(doc, "pre", "jl-code jl-wrap");
  pre.textContent =
    code.length > MAX_SUBMITTED_CODE
      ? code.slice(0, MAX_SUBMITTED_CODE) + "\n…"
      : code;
  codeCard.append(pre);
  root.append(codeCard);

  const processing = context?.processing;
  let body;
  if (processing === undefined) {
    body = make(
      doc,
      "div",
      "jl-card jl-coding-observations",
      make(doc, "div", "jl-caption", "Processing this submission…"),
    );
  } else if (
    processing &&
    typeof processing === "object" &&
    typeof processing.error === "string"
  ) {
    body = make(
      doc,
      "div",
      "jl-card jl-ex-fail jl-coding-failure",
      make(doc, "strong", "", "Verification could not run"),
      make(doc, "pre", "jl-error", processing.error),
    );
  } else if (
    processing &&
    typeof processing === "object" &&
    processing.result &&
    typeof processing.result === "object" &&
    processing.result.kind === "java_coding_observation"
  ) {
    body = renderObservation(doc, processing.result);
  } else {
    body = make(
      doc,
      "div",
      "jl-card jl-coding-observations",
      make(
        doc,
        "div",
        "jl-caption",
        "Saved verification observations are unavailable for this submission.",
      ),
    );
  }
  root.append(body);
  container.append(root);

  const dispose = () => {
    signal?.removeEventListener?.("abort", dispose);
    root.remove();
  };
  signal?.addEventListener?.("abort", dispose, { once: true });
  return dispose;
}

function formatProcessingBadge(processing) {
  try {
    if (!processing || typeof processing !== "object") return undefined;
    if (typeof processing.error === "string")
      return { text: "Verification failed", color: "var(--lh-error)" };
    const result = processing.result;
    if (
      !result ||
      typeof result !== "object" ||
      result.kind !== "java_coding_observation"
    )
      return undefined;
    if (result.status === "passed")
      return { text: "All checks passed", color: "var(--lh-success)" };
    if (result.status === "failed")
      return { text: "Some checks failed", color: "var(--lh-warning)" };
    if (result.status === "compile_error")
      return { text: "Compilation failed", color: "var(--lh-error)" };
    if (result.status === "policy_error")
      return { text: "Policy check failed", color: "var(--lh-error)" };
    if (result.status === "runtime_error")
      return { text: "Run stopped", color: "var(--lh-error)" };
    return undefined;
  } catch {
    return undefined;
  }
}

export const javaCodingRenderer = {
  id: PROBLEM_TYPE_ID,
  supportedContractVersions: [CONTRACT_VERSION],
  mountSubmissionEditor: mountEditor,
  mountSubmitted,
  formatProcessingBadge,
};
