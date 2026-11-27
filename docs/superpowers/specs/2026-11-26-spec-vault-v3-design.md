# Spec Vault v3: fixes from the v2 end-to-end test

Status: approved by the owner, 2026-11-26. Date: 2026-11-26. Builds on the v1 and v2 designs: what they established still holds unless this document changes it. Read them only when you need that earlier behavior.

## Intent and why

The first end-to-end test of `main` (2026-11-26, at `8f0e6aa`) passed all 442 unit tests. The running app still had a layout bug that no unit test could catch, because jsdom has no layout. The test also found a state the sidebar can't get out of. v3 fixes both, adds automated checks so the same bugs can't merge again, and adds a Verify step where Claude tests the app end to end before every pull request.

Every bug the test found must be caught automatically before a merge to `main` (owner's decision, 2026-11-26). It is done without a Playwright end-to-end suite (owner's decision, 2026-11-26: too costly for what it adds). The unit tests already cover the main process, including real pushes to a local git server, and every screen's behavior. Each finding instead gets the cheapest automated check that catches it; see "Automated checks before merge". Only what no script can judge stays a hand check: how motion looks and the Dock icon.

The v2 spec's Future goals (backing up a single spec, searching the text inside specs, a CI check for spec drift) are also planned for v3 and will move here when they are designed.

## Fixes

Each fix adds or tightens a scenario with an automated check, so the same bug fails before merging next time.

- **Sidebar footer pushed off-screen (restores SB-07).** When the folder tree is taller than the window, the tree doesn't scroll. The whole sidebar grows instead, and the backup footer and Add folder fall below the bottom of the window.
  - Cause: `.app` (`src/renderer/styles.css:122`) is a grid with no row size, so its row grows to the sidebar's content and `.side` is never held to the window height.
  - Fix: give the grid a single `minmax(0, 1fr)` row (builder's call).
  - Why it got through: the automated SB-07 tests only check which elements sit inside the scroll area. The layout itself was SB-07's "(checked by hand)" part, and that check wasn't done with a full or short window. SB-26 now checks it automatically in a real browser.
- **A project folder that is neither watched nor removable.** On the test Mac, the sidebar listed "Spec Vault Test" under Projects with three normal specs.
  - The folder no longer existed and wasn't in the added folders (`settings.json`). There was no "Can't reach" banner, and the specs weren't under No longer in use.
  - Its trash icon and Remove Folder… did nothing: `removeFolder` rejects it as "Not an added folder" (`src/main/ipc.ts:137`), and the sidebar swallows the error (`src/renderer/components/Sidebar.tsx:154`, `:168`).
  - How it got there is unknown. Most likely another build or copy rewrote `settings.json`.

  v3 behavior:
  - On every startup scan, a spec whose project folder isn't among the added folders moves to No longer in use, with its versions kept. The sidebar then only ever shows Projects folders Spec Vault is watching (builder's call).
  - The trash icon and Remove Folder… appear only on folders that are in the added folders.
  - If removing a folder fails, the top banner says “Couldn’t remove “<folder>” from Spec Vault. Try again, or quit and reopen Spec Vault.” with its usual close button, instead of failing silently. It reuses the existing banner, so there's no mockup. The apostrophe is curly, matching the app's other messages such as “couldn’t save versions” (owner's decision, 2026-11-26).
- **Lint is clean and checked on every pull request.** `npm run lint` fails on `main`: `oxfmt --check` reports 98 of 118 files, and oxlint warns about an unused `sha256` (`src/main/vault/vault.ts:22`).
  - Reformat once with `npm run lint:fix`, in its own commit with nothing else in it, so the diff is reviewable.
  - After that, `npm run lint` runs in CI and before every pull request (builder's call).
- **Clearer wording for a locked spec.** When a spec that's already on GitHub is locked, the sidebar note said "Removing from GitHub on next backup", while the viewer said earlier versions stay in the repo's history. Side by side they read like a contradiction. The note only covered the current copy, and the history line only covered past commits. The wording now says the two things separately (owner's decision, 2026-11-26). It uses "edits" because that's how a developer thinks of it: they edit the file in their tool.
  - **Sidebar note under a locked spec** (Backup view), only until the next backup removes it: "New edits aren't pushed to GitHub, and the current copy is removed on the next backup". After that backup there's no note; the lock icon says it's local.
  - **Next to Always local** in the viewer, while the spec is locked: "New edits aren't pushed to GitHub. Versions pushed earlier stay in the repo's history."
  - Spec Vault still never rewrites the repo's history (no force-push), so earlier versions stay findable there.

**Scenarios: fixes**

- **SB-24 Only watched project folders.** Given stored specs whose project folder is not among the added folders, when the app starts, then those specs are under No longer in use with their versions kept, and no Projects folder is shown for that folder.
- **LOCK-11 Locked spec wording.** Given a locked spec that is still on GitHub, then its row in the Backup view says "New edits aren't pushed to GitHub, and the current copy is removed on the next backup", and the viewer next to Always local says "New edits aren't pushed to GitHub. Versions pushed earlier stay in the repo's history."; after the backup removes it, then the row has no note.
- **SB-25 Remove only what can be removed.** Given a Projects folder row, then it shows the trash icon and Remove Folder… only if the folder is an added folder; when removing fails, then the banner says “Couldn’t remove “<folder>” from Spec Vault. Try again, or quit and reopen Spec Vault.”

## Automated checks before merge

GitHub's test workflow (`.github/workflows/test.yml`, on Linux runners, which cost the least) runs these on every push and pull request. Once the repo is public, the owner makes it a required check on `main`, so a pull request can't merge while one fails (see Open items).

- **`npm test`:** the unit tests, including SB-24 and SB-25 for the stuck project folder. They test the rule itself (only added folders show under Projects), so they catch the bug however the bad state arises.
- **`npm run lint`:** added once the one-time reformat has landed.
- **`npm run check:layout`:** a layout check in a real browser. It catches what jsdom can't, such as the footer bug.
  - It opens the built main page in an Electron window (Electron already ships Chromium, so nothing new is installed).
  - A stand-in for the app's API returns more specs than fit, and the window is 440 px tall.
  - It measures that the folder tree scrolls and that the backup footer and Add folder sit fully inside the window, then exits pass or fail. It takes a few seconds; on Linux CI it runs under `xvfb-run` (builder's call).
  - Layout checks live in `test/layout/` as `*.layout.mjs` files (plain JavaScript, so Electron runs them without a build step), and each names its scenario ID like the unit tests. `test/specScenarios.test.ts` also scans those files, so SB-26 counts as tested (builder's call).

**Scenarios: automated checks**

- **SB-26 Sidebar fits the window, in a real browser.** Given the built main page with more specs than fit, in a window 440 px tall, then the folder tree scrolls and the backup footer and Add folder are fully inside the window. This replaces the "checked by hand" part of SB-07.

## Verify: Claude tests the app end to end

**Where it sits.** Verify is the last part of Build in the feature loop: after the code review, before the pull request goes to the owner. It runs once per pull request, on its final state, not after every commit (owner's decision, 2026-11-26: Claude tests the app itself before anything merges to `main`).

**Why.** Before v3, a pull request could go to the owner with hand checks still open: v2 merged with "Still to check by hand: … SB-07 …" in its description. Even when done, a hand check on the developer's own data proves little. Four specs in a 720 px window never overflow the sidebar, so the footer bug couldn't show. Verify closes both gaps: the checks are always done, and always against data built to expose edge cases.

**How it works.** A project skill, `/test-app`, packages the steps the 2026-11-26 test used, so each run repeats a script rather than rediscovering it (builder's call):

1. **Clean build.** A fresh checkout of the branch: `npm ci`, `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run check:layout`, `npm run package`. The output is one line per command.
2. **Fixture home, never the owner's data.** The app starts with `SPEC_VAULT_HOME` and `SPEC_VAULT_DIR` pointing at a copy of `test/fixtures/verify/`, and with a new `SPEC_VAULT_USER_DATA` override that moves Electron's settings folder (`app.setPath('userData')` before the app is ready) to a temporary folder. The separate settings folder also gives the test copy its own single-instance lock, so it runs alongside the owner's copy (builder's call). GitHub stays not connected: Verify doesn't sign in or push. Backup is covered by the unit tests, which push to a real local git server, and a test-only sign-in path in the shipped app would be a risk for no gain (builder's call). The fixtures include the edge cases that hid bugs:
   - specs for every tool, and more specs than fit;
   - a project folder that has been deleted;
   - stored specs from a folder that is no longer added;
   - a locked spec and an unread spec.
   Nothing the owner uses is read or written.
3. **Drive the app through scripts.** The app starts on a debugging port, with background throttling off so timings are real even when the window is hidden. Scripts in `scripts/verify/` take screenshots, record the splash timeline, measure layout at 440 px tall, and run main-process checks. Each prints a short result.
4. **Walk the list.** The agent checks a fixed smoke list on every run, plus the "(checked by hand)" scenarios the change touches. It opens a screenshot only where judgment is needed (does this match the mockup?), not to re-check what a script already measured.
5. **Report what needs the owner.** The pull request follows `.github/pull_request_template.md`:
   - **What and why**, with a link to the spec section.
   - **For you to check:** a GitHub task list of the steps only the owner can do (the Dock icon, how motion feels), each with exactly how.
   - **Not checked:** anything that couldn't be checked and why, and bugs already on `main` with where they're recorded, in plain language.

   Passes aren't listed and scenario IDs aren't named. Required checks show the passes, and an agent can find the touched scenarios from the diff and the spec. Listing them would bury what needs the owner's attention (owner's decision, 2026-11-26). Past pull requests show why the checklist matters: PR #8 merged with "Still to check by hand: … SB-07 …" in its prose, and unticked boxes are harder to miss.

**Smoke list (every run):** the app launches and lists the fixture specs with no errors logged; the splash timings (about 0.6 s drop, 0.3 s fade, click and key skip, reduced motion); the sidebar at 440 px tall and with more specs than fit; the lock dialog's Cancel leaves the spec unchanged; the not-connected backup footer; the packaged app opens.

**Rules.**
- A pull request doesn't go to the owner while a touched "(checked by hand)" scenario is unchecked, unless the reason is something no one can check yet (for example the GitHub App isn't registered).
- A failing check means the code is wrong. Verify reports it and the fix goes in the code; Verify never changes the spec or what a check expects.
- When Verify finds a bug that an automated check could have caught, the fix adds that check, so Verify doesn't have to find it twice.

**When Verify finds a bug.** The agent first sorts it (builder's call):

- **The change broke something, or doesn't meet its spec.** Fix it in the same pull request, test first:
  1. Write a failing test for it. Use a unit test or a layout check where one can catch it; otherwise make it a "(checked by hand)" step with exact instructions.
  2. Fix the code until that test passes.
  3. Rerun the failed check and the smoke list, not the whole of Verify.
  4. If the bug is still there after two fix attempts, stop and report it to the owner rather than keep spending on it.
- **The spec is unclear, wrong, or doesn't cover what the app does.** Stop and ask the owner. If they change the intent, the spec changes first in a `docs:` commit, then the test, then the code.
- **The bug was already on `main`** (like the two the 2026-11-26 test found). Don't fix it in this pull request. Record it in the current spec's Fixes or Open items, or as a follow-up task, and list it in the pull request. It blocks the merge only if this change made it worse.

The pull request goes to the owner only when every check it touches passes, or the owner has agreed to what is left.

**What stays the owner's.** The Dock icon, how motion looks and feels, real GitHub App sign-in (CONN-13) and real tool installs (DISC-15).

**Cost.** Scripts do the repeated work; the agent reads short output and a few screenshots. One run per pull request, scoped to the change, aims at a few minutes of agent time (builder's call).

## Open items

- **Owner:** the README's Download for Mac link goes to a Releases page with no releases yet, and the repo is private. Publish a release before the repo goes public.
- `npm ci` warns that `fs-xattr`, `fsevents` and `macos-alias` have install scripts not covered by `allowScripts`, and `npm audit` reports issues. Review both when the build tooling is next touched.
- The first `npm start` of a fresh clone once showed a blank window: Vite's dependency hashes didn't match, and a reload fixed it. It didn't happen again with the cache cleared. Watch for it.
- `test/specScenarios.test.ts` reads only the v2 spec, so SB-24 to SB-26 aren't enforced yet. Make it read this spec too when building v3.
- The app's current behavior is spread across the v1, v2 and v3 specs, and each agent reads only the spec it is implementing (owner's decision, 2026-11-26, as in GitHub Spec Kit and Kiro). If piecing behavior together across versions starts to cost more than it saves, merge them into one current spec, as OpenSpec does.
- **Owner:** make the GitHub test workflow a required check on `main` (repo Settings → Branches) once the repo is public. GitHub's free plan doesn't offer required checks on private repos (checked 2026-11-26). Until then, the checks run on every pull request but don't block merging: the owner, who approves every merge, looks for a green Test run first.
- The Verify tooling (`/test-app`, its fixtures and scripts; plan Task 7) is built in its own pull request after the v3 fixes merge (owner's decision, 2026-11-26: finish the fixes first on limited usage). Until then, Verify falls back to checking the touched "(checked by hand)" scenarios in the running app, as CLAUDE.md says.
