# Learnings

`LOG.md` is an append-only, dated log of facts verified while building Java Lab. It is the
reusable output of this experiment: when Go, Rust or Python plugins are built later, this
folder plus `docs/portability.md` should save the first round of discovery.

## How to add an entry

Append to the end of `LOG.md`:

```md
## YYYY-MM-DD — <short title>

- **Area:** learnharness-api | jdk-toolchain | java-lang | jvm-internals | sandbox | benchmark | lab-design | frontend
- **Observation:** the fact, with versions/OS when behavior may vary.
- **Evidence:** command and relevant output, test name, or file:line.
- **Reuse:** language-agnostic (Go/Rust/Python) | Java-only | LearnHarness-plugin-only.
- **Follow-up:** optional next experiment or open question.
```

## Rules

- Facts over guesses; mark anything unverified as `UNVERIFIED`.
- Include the tool version and OS for anything that depends on the compiler/JVM.
- Keep dead ends. A command that produced nothing is a result.
- When a learning changes code or a lab contract, link the entry from the changed file or
  test (e.g. in a comment) and update `docs/portability.md` if it generalizes.
- No secrets, learner data, or unrelated personal paths.
- Never rewrite old entries to fit new conclusions; add a new dated entry that corrects it.
