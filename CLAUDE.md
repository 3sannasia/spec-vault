# Spec Vault

## Keep the spec current

The spec is the source of truth for what the app does: `docs/superpowers/specs/2026-11-24-spec-vault-v1-design.md` for v1.

- **Every change to behavior updates the spec in the same pull request** as the code, ideally as its own `docs:` commit. That covers new features, removed features and changed behavior the user can see. Refactors, fixes that restore specified behavior, and test-only changes don't need a spec edit.
- **Put the change in the section it belongs to** (for example Screens → Home page), written as how the app behaves now, not as a change log.
- **Say who decided and when:** "(owner's decision, YYYY-MM-DD)" for what the owner asked for, "(builder's call)" for details you chose. Keep earlier decisions that were reversed only when the reason still matters, and mark them as replaced.
- **Update Open items** when a change settles one, and add one for anything left undecided.
- **A large new feature gets its own spec** in `docs/superpowers/specs/YYYY-MM-DD-<topic>-design.md`, with a matching plan in `docs/superpowers/plans/`, before any code is written. Small additions go into the current spec.
- If code and spec disagree, ask the owner which one is right; don't silently change either to match.
