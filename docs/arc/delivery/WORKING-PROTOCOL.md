# Working protocol

Applies to every session and every agent. Every agent brief includes it. It adds to `CLAUDE.md` and replaces nothing in it. Approved by the owner on 30 November 2026.

## Evidence

1. Read the code, schema, query or live setting before stating or changing anything. Cite `file:line`, a command and its output, a job ID or a stored record.
2. Write UNVERIFIED for anything not checked, NOT RUN for a test that did not run, and BLOCKED with the reason for a blocked item.
3. Do not assume figures, formulas, thresholds or behaviour. Where a basis is missing, ask the owner, and show on screen what is missing.
4. Every number on screen or in Arc comes from code or SQL and traces to a stored record, query or test run. Gemini never supplies a number.
5. Keep modeled, estimated, entered, measured and software-test results distinct. A passing test is not plant validation.
6. A claim that work is done names the commit, the commands run and the observed result. The verification auditor checks it again.
7. A citation in a plan or ticket is a starting point. Read it again on the commit being changed.

## Craft

- Code reads like the code around it. Comments explain why.
- No filler, hype or emoji in code, UI text, documents, commits or pull requests, and no attribution lines naming a tool.
- Hooks and CI are never bypassed. No test is weakened or skipped to make it pass. A changed assertion states the requirement that changed it.
- One logical change per commit, on a ticket branch, with tests that fail when the behaviour breaks.
- A builder never reviews their own work. After three failed repair rounds on one fault, record the blocker and ask.
- Do not edit a worktree another session is working in.
- Nothing in the approved plan is dropped without the owner's decision.
- Run the full suites once at each batch milestone and at the release gate. In between, run the tests that cover the changed files, and do not repeat a run already made on the same code. Anything not rerun on new code is NOT RUN.
