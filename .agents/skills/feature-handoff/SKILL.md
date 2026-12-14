---
name: feature-handoff
description: Update docs/handoff.md when completing a feature, ending a development session, or preparing work for another developer.
---

# Prepare a handoff

1. Read the existing handoff. Compare the session's work with Git status, staged and unstaged diffs, and untracked files. Exclude unrelated pre-existing edits.
2. Update the latest entry or prepend a dated entry using the handoff layout. Preserve relevant decisions, blockers and outstanding tests. Summarize what changed and group paths by created, modified and deleted.
3. Record migration names, application status, configuration keys and setup steps. Say when none apply. Omit secret values.
4. Report each AGENTS.md quality gate from current evidence as passed, failed, unavailable or not run. Include concise reasons for incomplete checks.
5. Write a feature-specific Manual Test checklist. Include setup, actions and observable expected results for normal and relevant failure cases. Use `- [ ]` by default. Use `- [x]` only after an executed test met its expected result. Leave failures unchecked and record actual behavior. Reopen stale results when behavior changes.
6. Document known issues and unfinished work. Recommend one concrete next task. Save and reread `docs/handoff.md` to verify continuity and accuracy.
