# Spec Vault

## Keep the spec current

The spec is the source of truth for what the app does: `docs/superpowers/specs/2026-11-24-spec-vault-v1-design.md` for v1, `docs/superpowers/specs/2026-11-25-spec-vault-v2-design.md` for what v2 adds and changes, and `docs/superpowers/specs/2026-11-26-spec-vault-v3-design.md` for v3's fixes and end-to-end tests. It should be enough to rebuild the app and to understand why it behaves as it does.

- **Every change to behavior updates the spec in the same pull request** as the code, ideally as its own `docs:` commit. That covers new features, removed features and changed behavior the user can see. Refactors, fixes that restore specified behavior, and test-only changes don't need a spec edit.
- **Put the change in the section it belongs to** (for example Screens → Home page), written as how the app behaves now, not as a change log.
- **Changes after the plan overwrite the spec with the new intent**, in their own `docs:` commit. Don't write what it used to say next to it: git history keeps the earlier version, and the commits can be queried and summarized when needed.
- **Say why where you can**, in a short clause: what the behavior is for or what problem it avoids. That lets the decision be judged later. When a change reverses an earlier decision, the why says what made it change.
- **Say who decided and when:** "(owner's decision, YYYY-MM-DD)" for what the owner asked for, "(builder's call)" for details you chose.
- **Update Open items** when a change settles one, and add one for anything left undecided.
- **A large new feature gets its own spec** in `docs/superpowers/specs/YYYY-MM-DD-<topic>-design.md`, with a matching plan in `docs/superpowers/plans/`, before any code is written. Small additions go into the current spec.
- If code and spec disagree, ask the owner which one is right; don't silently change either to match.

## Scenarios are the acceptance checklist

Each Design section of the spec ends with given/when/then **Scenarios**, each with an ID such as `LOCK-03` (owner's decision, 2026-11-26).

- **Test-driven, scenario first:** for a behavior change, update or add its scenario, write a test named `[ID] …` and watch it fail, then write the code. A new test for behavior that already exists is checked by briefly breaking that behavior and watching the test fail.
- **Every scenario has a test** naming its ID; `test/specScenarios.test.ts` fails otherwise, so `npm test` checks the list. Scenarios marked "(checked by hand)" are checked by running the app.
- **Tests follow the spec, never the other way** (owner's decision, 2026-11-26). A failing test means the code is wrong. Only a test's plumbing (locators, waits, fixtures) changes without a spec change. Changing what a test asserts needs its scenario changed first, in a `docs:` commit the owner agreed to. Never skip a failing scenario or loosen it to get a merge through. Details are in the v3 spec under "Tests follow the spec".
- **End-to-end tests run before every merge to `main`.** During Build, the plan adds or updates the end-to-end scenarios (`E2E-xx`) the change affects, test first. After code review, `npm run e2e` runs the real app against fixture folders. It prints one line per scenario; read the summary and open the saved screenshot or trace only when something fails. Don't click through the app by hand to recheck what the suite covers. Until v3 builds the suite, hand-check the touched scenarios in the running app instead.
- **Before a pull request goes to the owner:** `npm test`, `npx tsc --noEmit` and `npm run e2e` pass, every "(checked by hand)" scenario the change touches has been checked in the running app, and the PR description says what was checked by hand and which test assertions changed, with their scenario IDs. The owner reviews work that already meets the spec.
