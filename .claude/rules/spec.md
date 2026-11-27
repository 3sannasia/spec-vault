---
paths:
  - "docs/superpowers/specs/**"
  - "docs/superpowers/plans/**"
---

# Writing the spec

The spec is the source of truth for what the app does: `docs/superpowers/specs/2026-11-24-spec-vault-v1-design.md` for v1, and `docs/superpowers/specs/2026-11-25-spec-vault-v2-design.md` for what v2 adds and changes. It should be enough to rebuild the app and to understand why it behaves as it does.

- **Every behavior change updates the spec in the same PR** as the code, ideally as its own `docs:` commit. That covers new features, removed features and changed behavior the user can see. Refactors, fixes that restore specified behavior, and test-only changes don't need a spec edit.
- **Write it in the section it belongs to** (for example Screens → Home page), as how the app behaves now, not as a change log.
- **Changes after the plan overwrite the old intent** in their own `docs:` commit. Don't keep what it used to say next to it: git history has the earlier version and can be summarized when needed.
- **Say why** in a short clause: what the behavior is for or what problem it avoids, so the decision can be judged later. A reversal's why says what made it change.
- **Say who decided:** "(owner's decision, YYYY-MM-DD)" for what the owner asked for, "(builder's call)" for details you chose.
- **Future goals** hold ideas for a later version. **Non-goals** are only what the app deliberately won't do.
- **Open items:** update one when a change settles it, and add one for anything left undecided.
- **A large new feature gets its own spec** in `docs/superpowers/specs/YYYY-MM-DD-<topic>-design.md`, with a plan in `docs/superpowers/plans/`, before any code. Small additions go into the current spec.
- **Each Design section ends with given/when/then Scenarios** with IDs like `LOCK-03`. Mark ones that can only be checked in the running app "(checked by hand)".
- **If code and spec disagree,** ask the owner which is right. Don't silently change either to match.
