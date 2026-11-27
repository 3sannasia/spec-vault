# Spec Vault v3: fixes from the v2 end-to-end test, and automated end-to-end tests

Status: draft for approval. Date: 2026-11-26. Builds on the v1 and v2 designs; everything in them still holds unless this document changes it.

## Intent and why

The first end-to-end test of `main` (2026-11-26, at `8f0e6aa`) passed all 442 unit tests, yet the running app had a layout bug that every unit test missed: jsdom has no layout. It also found a state the sidebar can't get out of. Both would have reached a customer.

v3 does two things:

1. **Fixes what that test found**, listed under Fixes below.
2. **Makes end-to-end testing a routine, automated step before anything merges to `main`** (owner's decision, 2026-11-26). A script launches the real app against throwaway fixture folders and checks the scenarios a unit test can't. An agent runs one command and reads a short pass/fail list. It doesn't click through the app by hand each time, so the check costs little usage and gives the same result on every run (owner's decision, 2026-11-26: "automated as much as possible so an agent is not doing repeated work", without "going overboard" on usage).

The v2 spec's Future goals (backing up a single spec, searching the text inside specs, a CI check for spec drift) are also planned for v3 and will move here when they are designed.

## Fixes

Each fix adds or tightens a scenario, so the same bug fails a test next time.

- **Sidebar footer pushed off-screen (restores SB-07).** When the folder tree is taller than the window, the tree doesn't scroll. The whole sidebar grows instead, and the backup footer and Add folder fall below the bottom of the window. Cause: `.app` (`src/renderer/styles.css:122`) is a grid with no row size, so its row grows to the sidebar's content and `.side` is never held to the window height. The fix gives the grid a single `minmax(0, 1fr)` row (builder's call). The automated SB-07 tests only check which elements sit inside the scroll area, so E2E-03 checks the real layout.
- **A project folder that is neither watched nor removable.** On the test Mac, the sidebar listed "Spec Vault Test" under Projects with three normal specs. The folder no longer existed and wasn't in the added folders (`settings.json`). There was no "Can't reach" banner and the specs weren't under No longer in use. Its trash icon and Remove Folder… did nothing: `removeFolder` rejects it as "Not an added folder" (`src/main/ipc.ts:137`), and the sidebar swallows the error (`src/renderer/components/Sidebar.tsx:154`, `:168`). How it got there is unknown; most likely another build or copy rewrote `settings.json`. v3 behavior:
  - On every startup scan, a spec whose project folder isn't among the added folders moves to No longer in use, with its versions kept. So the sidebar only ever shows Projects folders Spec Vault is watching (builder's call).
  - The trash icon and Remove Folder… appear only on folders that are in the added folders.
  - If removing a folder fails, the top banner says so instead of failing silently (builder's call).
- **Lint is clean and part of the PR check.** `npm run lint` fails on `main`: `oxfmt --check` reports 98 of 118 files, and oxlint warns about an unused `sha256` (`src/main/vault/vault.ts:22`). Reformat once with `npm run lint:fix` in its own commit with no other changes, so the diff is reviewable. After that, `npm run lint` joins `npm test` and the typecheck in the PR check (builder's call).

**Scenarios: fixes**

- **SB-14 Only watched project folders.** Given stored specs whose project folder is not among the added folders, when the app starts, then those specs are under No longer in use with their versions kept, and no Projects folder is shown for that folder.
- **SB-15 Remove only what can be removed.** Given a Projects folder row, then it shows the trash icon and Remove Folder… only if the folder is an added folder; when removing fails, then the banner says it couldn't be removed.

## End-to-end tests

### Where it sits in the feature loop

In the feature loop (Brainstorm → Spec → Mockup → Align → Plan → Build → Owner tests), end-to-end tests sit in two places:

- **Build:** while a feature is built, its plan adds or updates the end-to-end scenarios it affects, test first like the unit scenarios. Once the code review is done, `npm run e2e` runs before the PR is opened (owner's decision, 2026-11-26: "test end to end before merging to main").
- **Merge gate:** the same suite runs in CI on every pull request to `main`, and a PR merges only when it is green. That way nobody has to remember the step, and an agent's usage isn't spent re-checking a branch that CI already checks.

It doesn't belong earlier in the loop. Brainstorm, Spec, Mockup and Align have no app to run, and during Build the unit tests stay the fast inner loop. It also doesn't replace the owner testing the app: that step judges whether the app matches their vision, which no script can.

### Tests follow the spec, never the other way

The end-to-end suite exists to check that the app does what the spec says. It must never become the reason the spec or the app's behavior changes (owner's decision, 2026-11-26). The rules:

- **Scenarios come from the spec, not from the app.** Each end-to-end test is written from its scenario's given/when/then before the code is built, and it names the scenario's ID. It is never written by recording or exploring what the app currently does: a test copied from the app would approve whatever the app does, bugs included. For the same reason, Playwright's planner agent, which explores the running app to write test plans, isn't used to write the tests (builder's call).
- **A failing test means the code is wrong, by default.** The fix goes in the app, not the test. The only parts of a test that can change without a spec change are its plumbing: locators, waits, fixture setup and launch options. What it asserts can change only after its scenario has changed in the spec, in a `docs:` commit the owner agreed to. If the agent believes the scenario itself is wrong, it stops and asks the owner, as CLAUDE.md already requires when code and spec disagree.
- **No skipping, no loosening.** A failing scenario is never skipped, marked as expected to fail, or given a wider tolerance just to get a merge through. Playwright's healer agent does exactly that (it skips a test it thinks is broken), so it isn't used either (builder's call).
- **Every change to an assertion is visible.** A PR that changes what an end-to-end test asserts lists those scenario IDs in its description, next to the spec commit that changed them. A reviewer, the owner or the code-review subagent, compares the two in a fresh context. That reviewer didn't write the code, so it doesn't share the author's assumptions.

This follows what the spec-driven tools and agent guides do. Kiro writes acceptance criteria as GIVEN/WHEN/THEN and traces each task back to its requirement. Playwright's agents keep plans in Markdown and generate tests that map one-to-one onto them. Anthropic's Claude Code guide says an agent should be given "something it can run that comes back pass or fail" and should review in a subagent that "never saw your conversation". Martin Fowler calls the level this project aims for "spec-anchored": the spec is kept and stays the source of truth after the work is done. Sources: [Fowler, SDD tools](https://www.martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html), [Playwright test agents](https://playwright.dev/docs/test-agents), [Claude Code best practices](https://code.claude.com/docs/en/best-practices.md), [GitHub Spec Kit](https://github.blog/ai-and-ml/generative-ai/spec-driven-development-with-ai-get-started-with-a-new-open-source-toolkit/).

### How it works

- **Playwright's Electron support** (`@playwright/test` with `_electron.launch`) starts the built app, drives the page, and can run code in the main process (builder's call). It is the established tool for this, and it waits for elements itself, so tests don't need sleeps.
- **Nothing real is touched.** Each run gets a fresh temporary folder that stands in for the home folder (`SPEC_VAULT_HOME`), the vault (`SPEC_VAULT_DIR`) and Electron's settings folder (`--user-data-dir`). The folder is seeded with fixture specs for each tool and an added project folder. GitHub is replaced by the local git server the unit tests already use (`test/helpers/gitServer.ts`) with a test token. The real `~/SpecVault`, settings, Keychain token and GitHub repo are never read or written (builder's call). This also means a test run can't fight the owner's own copy of Spec Vault, which only runs once at a time.
- **Native dialogs are answered from the main process.** For example, `dialog.showMessageBox` is replaced to answer Remove or Cancel, because Playwright can't click macOS's own dialogs (builder's call).
- **Short output.** The line reporter prints one line per scenario and a summary. On failure it saves a screenshot and a Playwright trace to `test-results/` and prints their paths. An agent reads the summary, and opens the screenshot only when something fails (builder's call).
- **No pixel-by-pixel screenshot comparison** in v3. Font rendering differs between Macs and CI runners, so such tests fail for reasons that aren't bugs. Layout is checked by measuring elements instead, for example that the footer's bottom edge is inside the window (builder's call).
- **Budget.** The suite stays under about 2 minutes on a Mac and launches the app as few times as it can (one launch per fixture setup, not per check) (builder's call). If it grows past that, the slowest checks move to a nightly run rather than the PR check.
- `npm run e2e` builds the app if needed and runs the suite. `npm test` stays unit-only so it stays fast.

### What it checks

The scenarios below are the suite. Each has a Playwright test named `[ID] …`, and `test/specScenarios.test.ts` reads this spec too, so a scenario without a test fails `npm test`.

**Scenarios: end-to-end**

- **E2E-01 Launches cleanly.** Given a fresh fixture home, when the app starts, then the splash shows, then the main page lists the fixture specs from every tool, and the page logs no errors.
- **E2E-02 Splash timing (BRAND-01 to BRAND-04 in the real app).** Given the app starts, then the splash leaves about 0.6 s after it appears once the scan is done, and is gone about 0.3 s later. A key press or click during the drop ends the wait early. With reduced motion emulated, it is replaced without a fade. Timings are checked with ±150 ms tolerance.
- **E2E-03 Sidebar keeps its footer in view (SB-07 in the real layout).** Given more specs than fit, or a window 440 px tall, then the folder tree scrolls, and the backup footer and Add folder are fully inside the window.
- **E2E-04 A change becomes a version.** Given a watched spec, when its file changes on disk, then within a few seconds its history has a new version with the new text, and the file itself is unchanged by Spec Vault.
- **E2E-05 Lock confirm.** Given a spec, when its status icon is clicked and Cancel is chosen, then nothing changes; when Lock is chosen, then the spec is locked.
- **E2E-06 Backup reaches the remote.** Given the app connected to the local git server, when a spec changes, then a commit with it reaches the remote, a locked spec never does, and the footer says "Backed up to GitHub".
- **E2E-07 Removing a folder.** Given an added project folder, when Remove is confirmed (dialog answered from the main process), then its specs are under No longer in use and the folder on disk is unchanged. Together with SB-14, a folder that isn't added shows no trash icon.
- **E2E-08 Packaged app.** Given `npm run package`, then the bundle's icon file is byte-identical to `assets/icon/icon.icns` and the packaged app starts and shows the main page.

### What stays checked by hand

Only what a script can't see or reach (builder's call): the Dock icon, how motion looks and feels, real GitHub App sign-in (CONN-13) and real tool installs (DISC-15). The owner checks the first two when they test the app. The last two stay open until the App is registered and real installs are available. Before a PR, an agent hand-checks only the "(checked by hand)" scenarios the change touches, as today.

## Left to the builder

- Fixture contents, and how the suite is split into files.
- The CI runner details (macOS runner, caching of the Electron build), within the cost limit in Open items.

## Open items

- **Owner:** CI on macOS runners counts several times over against the free minutes while the repo is private (see `release.yml`). Choose: run the end-to-end suite in CI on every PR to `main` (about 2 minutes, counted at macOS rates), or run it only locally with `npm run e2e` until the repo is public. Recommended: CI on PRs to `main` only, with a newer push cancelling the older run.
- **Owner:** the README's Download for Mac link goes to a Releases page with no releases yet, and the repo is private. Publish a release before the repo goes public.
- `npm ci` warns that `fs-xattr`, `fsevents` and `macos-alias` have install scripts not covered by `allowScripts`, and `npm audit` reports issues. Review both when the build tooling is next touched.
- The first `npm start` of a fresh clone once showed a blank window (Vite's dependency hashes didn't match), and a reload fixed it. It didn't happen again with the cache cleared. Watch for it; the end-to-end suite runs the built app, so it doesn't depend on the Vite dev server.
