# Spec Vault v3 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the two bugs found by the 2026-11-26 end-to-end test, make lint pass, add automated checks that stop those bugs merging again, and build the Verify tooling (`/test-app`).

**Architecture:**
- **Main process:** the startup scan retires specs from project folders that aren't added, and `SyncStatus` carries the added folders so the sidebar can tell which folders are removable.
- **Real-browser layout checks:** these run the built renderer in an Electron window with a stub API.
- **Verify:** scripts drive the packaged app over the Chrome DevTools Protocol, against a fixture home and a temporary settings folder.

**Tech Stack:** Node 26, Electron, TypeScript, React, Vite, Vitest, oxlint/oxfmt, GitHub Actions (Linux).

**Spec:** `docs/superpowers/specs/2026-11-26-spec-vault-v3-design.md` (approved 2026-11-26). Read only that spec. Open v1/v2 only to look up a scenario it names (SB-07, BRAND-01–04, SB-09–SB-11).

## Global Constraints

- **Node:** 26 everywhere (engines, CI).
- **No new runtime dependency, and no Playwright.** Use Electron's own Chromium and Node's built-in `WebSocket` and `fetch`.
- **Read-only toward tools:** Spec Vault never writes to a tool's folders, and Verify never reads or writes the owner's `~/SpecVault`, settings or Keychain token.
- **Removal failure banner text, exactly:** `Couldn't remove “<folder>” from Spec Vault. Try again, or quit and reopen Spec Vault.` Here `<folder>` is the folder's last path part, with curly quotes as written.
- **Layout check window:** 440 px tall, with more specs than fit.
- **CI runs on `ubuntu-latest` only.** macOS runners are not used.
- **Test naming:** each scenario test's name starts with `[ID]`. Layout checks are `test/layout/*.layout.mjs`.
- **Tests follow the spec:** a failing test means the code is wrong. Never loosen or skip a test to pass.

## Review Focus

1. **An added folder whose stored path differs only by a symlink or trailing slash** must not be retired by SB-24. Compare real paths, as `removeRoot` does (Task 2 test).
2. **A spec found through two folders, one of them not added any more,** stays where it is (SB-10 rule). SB-24 must use `matchSpec` against the remaining roots before retiring (Task 2 test).
3. **An added folder that is unreachable** (unmounted drive) is still added, so its specs are not retired. They keep the "Can't reach" banner (Task 2 test).
4. **The sidebar at its narrowest (200 px) and widest (420 px) widths, at 440 px tall,** keeps the footer in view (Task 4 checks both widths).
5. **A folder name with spaces or non-ASCII characters** appears in the failure banner exactly as named (Task 3 test uses `Spec Vault Test` and `Café`).

---

### Task 1: Scenario checker reads every spec and the layout checks

**Files:**
- Modify: `test/specScenarios.test.ts`

**Interfaces:**
- Produces: the checker reads every `docs/superpowers/specs/*-design.md` and scans `test/**/*.test.ts(x)` plus `test/layout/*.layout.mjs` for `[ID]`. Later tasks' `[SB-24]`, `[SB-25]` and `[SB-26]` tests are recognised.

- [ ] **Step 1:** Change `SPEC` to the list of all `*-design.md` files in `docs/superpowers/specs/`. `scenarios()` reads them all, and the "each ID once" test now spans every file. Make `testFiles()` also include `test/layout/*.layout.mjs`. Rename the `describe` to `'spec scenarios'`.
- [ ] **Step 2:** Run `npx vitest run --config config/vitest.config.mts test/specScenarios.test.ts`. Expected: "every scenario … has a test" fails listing exactly `SB-24`, `SB-25`, `SB-26`, and the other two tests pass. This list is the v3 checklist; it shrinks with each task and is empty after Task 4.
- [ ] **Step 3:** Commit: `test: scenario checker reads every spec and the layout checks`.

### Task 2: SB-24, retire specs from project folders that aren't added

**Files:**
- Modify: `src/main/sync/syncEngine.ts` (`start()`, and a new private method)
- Test: `test/main/syncEngine.test.ts`

**Interfaces:**
- Consumes: `Vault.listSpecs()`, `Vault.setSourceRemoved(id, true, at)`, `matchSpec(roots, path)` (all existing).
- Produces: `private async retireUnwatchedProjects(): Promise<string[]>`, which returns the IDs it moved to No longer in use.

- [ ] **Step 1: Write the failing tests** in `syncEngine.test.ts`, using the existing `setup()` and `startEngine()`:
  - `[SB-24] specs of a project folder that is no longer added move to No longer in use on start`. Start with roots home + project A, and let A's spec be stored. Stop, then restart with roots home only. Expect A's spec `sourceRemoved === true`, its versions still listed by `vault.listVersions`, and its files on disk unchanged.
  - `[SB-24] a spec also reachable through an added folder is not retired`: project A is nested in added folder B; restart without A. Expect `sourceRemoved === false`.
  - `[SB-24] an added folder given through a symlink or with a trailing slash is not retired`. Expect `sourceRemoved === false`.
  - `[SB-24] an added folder that is unreachable keeps its specs`: delete A's directory while A stays in the roots. Expect `sourceRemoved === false`.
- [ ] **Step 2:** Run `npx vitest run --config config/vitest.config.mts test/main/syncEngine.test.ts -t SB-24`. Expected: the first test FAILS (`sourceRemoved` is false) and the others pass.
- [ ] **Step 3: Implement `retireUnwatchedProjects()`.** Call it in `start()` inside the enqueued block, before `scan`, and pass its IDs to `emitChanged`. A stored spec is retired when all of these hold:
  - its `scope` is `'project'` and it isn't already `sourceRemoved`;
  - no current root with `scope === 'project'` has `path` (or its `fs.realpath`) equal to the spec's `rootPath`, compared after trimming a trailing `/`;
  - `matchSpec` against the current roots, and their real paths, finds no spec with the same `id`.
- [ ] **Step 4:** Run the same command. Expected: all `SB-24` tests PASS. Then run `npm test`: only the Task 1 checker still fails, now listing `SB-25` and `SB-26`.
- [ ] **Step 5:** Commit: `fix: retire specs of project folders that are no longer added (SB-24)`.

### Task 3: SB-25, removable only when added, and a banner on failure

**Files:**
- Modify: `src/shared/types.ts` (`SyncStatus`, renderer API type)
- Modify: `src/main/sync/syncEngine.ts` (`status()`)
- Modify: `src/main/ipc.ts:140-172` (`confirmRemoveFolder`, `showFolderMenu`)
- Modify: `src/preload/index.ts`
- Modify: `src/renderer/components/Sidebar.tsx:150-172`
- Modify: `src/renderer/components/StatusBanner.tsx`
- Modify: `src/renderer/App.tsx`
- Test: `test/renderer/sidebar.test.tsx`, `test/renderer/statusBanner.test.tsx`, `test/main/ipc.test.ts`

**Interfaces:**
- Produces:
  - `SyncStatus.addedFolders: string[]`: the paths of roots with `userAdded: true`, in order.
  - Renderer API: `onRemoveFailed(cb: (folder: string) => void): () => void`, fed by the main event `'spec-vault:remove-failed'`.
  - `StatusBanner` gains props `notices: string[]` and `onDismissNotice: (text: string) => void`.
  - Exported helper `removeFailedText(folder: string): string` in `StatusBanner.tsx`, returning the exact banner text from Global Constraints.

- [ ] **Step 1: Write the failing tests:**
  - `sidebar.test.tsx`, `[SB-25] only added folders show the trash icon and the folder menu`. Two project folders, one of them in `status.addedFolders`. Only that row has a `Remove … from Spec Vault` button, and right-clicking the other row does not call `showFolderMenu`.
  - `sidebar.test.tsx`, `[SB-25] a failed removal shows the banner`. The stub `removeFolder` rejects. After clicking the trash icon, the banner has `Couldn't remove “Spec Vault Test” from Spec Vault. Try again, or quit and reopen Spec Vault.`
  - `statusBanner.test.tsx`, `[SB-25] removal failure notices are dismissable`, with folders `Spec Vault Test` and `Café`. The texts match `removeFailedText`, and ✕ hides each one.
  - `ipc.test.ts`, `[SB-25] a failed removal from the folder menu sends remove-failed`. `settings.removeFolder` throws, and `'spec-vault:remove-failed'` is broadcast with the folder path.
- [ ] **Step 2:** Run `npx vitest run --config config/vitest.config.mts -t SB-25`. Expected: all four FAIL.
- [ ] **Step 3: Implement.**
  - **Main and preload:** add `addedFolders` to `status()`. In `ipc.ts`, `confirmRemoveFolder` catches errors from `settings.removeFolder` and `engine.removeRoot`, broadcasts `'spec-vault:remove-failed'` with the folder, and rethrows. The menu's `.catch` stays as it is, since the broadcast already reports the failure. Expose `onRemoveFailed` in the preload.
  - **Sidebar:** render the trash button and `onContextMenu` only when `status.addedFolders` includes the folder's path. The trash button's `.catch` calls the new `onRemoveFailed(folder)` prop. Pass `status` from `App`.
  - **App:** holds `notices: string[]`. Both the Sidebar prop and `window.specVault.onRemoveFailed` append `removeFailedText(folder)`, without duplicates, and `notices` is passed to `StatusBanner`.
  - **StatusBanner:** shows notices after `problems` with the same ✕ behavior. Dismissing a notice calls a new prop, `onDismissNotice(text: string)`, and `App` removes that text from `notices`.
- [ ] **Step 4:** Run the same command, then `npm test`. Expected: SB-25 PASSES, and only the checker still fails, listing `SB-26`.
- [ ] **Step 5:** Commit: `fix: only added folders can be removed, and a failed removal says so (SB-25)`.

### Task 4: SB-26, the footer stays in view (layout fix and real-browser check)

**Files:**
- Create: `test/layout/run.mjs` (builds the renderer and launches Electron)
- Create: `test/layout/electron-main.mjs` (runs each `*.layout.mjs` in a `BrowserWindow`)
- Create: `test/layout/stub-preload.cjs` (sets `window.specVault` from the window's query string)
- Create: `test/layout/sidebar.layout.mjs`
- Modify: `package.json` (script `check:layout`: `node test/layout/run.mjs`)
- Modify: `src/renderer/styles.css:122` (`.app`)
- Modify: `.github/workflows/test.yml` (step `xvfb-run -a npm run check:layout`)

**Interfaces:**
- Produces:
  - Layout module shape: `export default { id: 'SB-26', name: string, specCount: number, windows: Array<{ width: number; height: number; sidebarWidth: number }>, check: (exec: (js: string) => Promise<unknown>) => Promise<string[]> }`. `check` returns failure messages; an empty array means pass.
  - Runner output: one line per check and window, `PASS [SB-26] <name> (<w>×<h>, sidebar <s>)` or `FAIL … — <message>`. It exits 1 if any check fails.

- [ ] **Step 1: Build the harness.**
  - `run.mjs` builds the renderer with Vite's JS API, using `config/vite.renderer.config.mts`, `base: './'`, and `outDir` set to a temporary directory. It then spawns Electron's binary (`(await import('electron')).default`) on `electron-main.mjs`, passing the out dir, and adds `--no-sandbox` when `process.env.CI` is set.
  - `electron-main.mjs` imports each `test/layout/*.layout.mjs`. For each window size it opens a `BrowserWindow` (`show: false`, `contextIsolation: false`, `preload: stub-preload.cjs`), loads `index.html?specs=<count>&sidebar=<width>`, and waits for `.side-foot` to exist. It then runs `check` with `webContents.executeJavaScript` and prints the result lines.
  - `stub-preload.cjs` defines every method of the renderer API type in `src/shared/types.ts`:
    - `listSpecs` returns `specCount` fake specs under one added project folder;
    - `getStatus` returns `{ state: 'watching', problems: [], unreachable: [], addedFolders: [<that folder>], lastSavedAt: null }`;
    - `getSidebarWidth` returns the query value;
    - `getGithubState` returns the not-connected state;
    - `whenReady` resolves `{ vaultError: null }`;
    - each `on*` returns a no-op unsubscribe;
    - other methods resolve with an empty value of their declared type.
- [ ] **Step 2: Write the failing check.** `sidebar.layout.mjs` declares `id: 'SB-26'`, `name: 'Sidebar fits the window'`, `specCount: 60`, and three windows: `{1000×440, sidebar 260}`, `{1000×440, sidebar 200}` and `{1000×440, sidebar 420}`. `check` returns failures unless all of these hold:
  - `.side-scroll` has `scrollHeight > clientHeight`;
  - `.side-foot` and the `Add folder` button have `getBoundingClientRect().bottom <= innerHeight`;
  - `.side` has height `<= innerHeight`.
- [ ] **Step 3:** Run `npm run check:layout`. Expected: three `FAIL [SB-26]` lines (the footer's bottom is far below 440) and exit code 1.
- [ ] **Step 4:** Add `grid-template-rows: minmax(0, 1fr);` to `.app` in `styles.css`.
- [ ] **Step 5:** Run `npm run check:layout`. Expected: three `PASS [SB-26]` lines and exit code 0. Then run `npm test`. Expected: all PASS, and the checker finds `[SB-26]` in `sidebar.layout.mjs`.
- [ ] **Step 6:** Add `- run: xvfb-run -a npm run check:layout` after `npm test` in `test.yml`.
- [ ] **Step 7:** Commit: `fix: keep the sidebar footer in view, checked in a real browser (SB-26)`.

### Task 5: Lint passes, and CI runs it

**Files:**
- Modify: all files `oxfmt` reformats (formatting only)
- Modify: `src/main/vault/vault.ts:22` (remove the unused `sha256`)
- Modify: `.github/workflows/test.yml`

- [ ] **Step 1:** Run `npx oxfmt --write`. Commit only that, as `style: reformat with oxfmt (no code changes)`. Check with `git diff --stat HEAD~1` that only formatting changed.
- [ ] **Step 2:** Delete the unused `sha256` constant in `vault.ts`.
- [ ] **Step 3:** Run `npm run lint && npm test && npx tsc --noEmit`. Expected: lint exits 0 with no warnings, and the tests and typecheck pass.
- [ ] **Step 4:** Add `- run: npm run lint` before `npm test` in `test.yml`.
- [ ] **Step 5:** Commit: `chore: lint passes, and CI runs it`.

### Task 6: A separate settings folder for test copies

**Files:**
- Create: `src/main/userDataOverride.ts`
- Modify: `src/main/index.ts` (call it first, before `app.whenReady` and before the single-instance lock)
- Test: `test/main/userDataOverride.test.ts`

**Interfaces:**
- Produces: `applyUserDataOverride(app: Pick<App, 'setPath'>, env: NodeJS.ProcessEnv): string | null`. When `SPEC_VAULT_USER_DATA` is set, it calls `app.setPath('userData', value)` and returns the value; otherwise it returns `null`.

- [ ] **Step 1:** Write the tests:
  - `applyUserDataOverride sets userData from SPEC_VAULT_USER_DATA`: a stub `setPath` is called with `('userData', '/tmp/x')`.
  - `applyUserDataOverride does nothing without the variable`: returns `null`, and `setPath` is not called.
- [ ] **Step 2:** Run `npx vitest run --config config/vitest.config.mts test/main/userDataOverride.test.ts`. Expected: FAIL (the module doesn't exist).
- [ ] **Step 3:** Implement the function, and call it at the top of `index.ts`'s startup.
- [ ] **Step 4:** Run the same command and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: SPEC_VAULT_USER_DATA moves the settings folder for test copies`.

### Task 7: Verify tooling (`/test-app`)

**Files:**
- Create: `test/fixtures/verify/home/`:
  - `.claude/CLAUDE.md`, plus `.claude/commands/cmd-01.md` to `cmd-40.md` (more specs than fit);
  - `.codex/AGENTS.md`, `.cursor/rules/style.mdc`, `.devin/global_rules.md`;
  - `projects/active/CLAUDE.md`, `projects/retired/CLAUDE.md`.
- Create: `scripts/verify/launch.mjs`. It prepares the temporary home, vault and settings, packages if needed, starts the packaged app, and prints the debugging URL.
- Create: `scripts/verify/cdp.mjs`. A shared helper: `connect(port) → { eval(js), screenshot(file), send(method, params) }`.
- Create: `scripts/verify/smoke.mjs`. Runs the smoke list and prints one line per item.
- Create: `.claude/skills/test-app/SKILL.md`
- Modify: `package.json` (script `verify:smoke`)

**Interfaces:**
- Consumes: `SPEC_VAULT_HOME` and `SPEC_VAULT_DIR` (existing), `SPEC_VAULT_USER_DATA` (Task 6), and `npm run package` output in `out/Spec Vault-darwin-*/Spec Vault.app/Contents/MacOS/Spec Vault`.
- Produces: `node scripts/verify/launch.mjs` prints `READY ws://…` and keeps the app running until it gets SIGINT. `node scripts/verify/smoke.mjs` prints `PASS|FAIL <item> — <detail>` lines and exits 1 on any FAIL.

- [ ] **Step 1: Write `launch.mjs`.** Copy the fixture home into a temporary directory, and create an empty temporary vault and settings folder.
  - **Phase 1:** write `settings.json` with `addedFolders` set to `[<tmp>/projects/active, <tmp>/projects/retired, <tmp>/projects/missing]`. Start the app and wait until `listSpecs` returns the fixture specs. Read the ID of `.claude/commands/cmd-01.md` over CDP, then quit.
  - **Prepare phase 2:** rewrite `settings.json` so `retired` is no longer added, and set `lockedSpecs: [<cmd-01 id>]`. Append a line to `.claude/CLAUDE.md` so it shows as unread.
  - **Phase 2:** start the app with `--remote-debugging-port=9333 --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling` and print `READY`.
  - Never pass the owner's paths. Fail if `SPEC_VAULT_HOME` would resolve to `os.homedir()`.
- [ ] **Step 2: Write `smoke.mjs`.** It covers the spec's smoke list. It reloads the page for the splash checks, using `Page.addScriptToEvaluateOnNewDocument` to record splash state changes:
  1. `launch`: the main page lists all fixture specs and no errors are logged.
  2. `splash`: the drop takes 600±150 ms and the fade 300±150 ms; a key and a click each skip the drop; with emulated reduced motion it switches with no fade.
  3. `sidebar 440px`: same measurements as SB-26, using `Emulation.setDeviceMetricsOverride` with height 440.
  4. `lock cancel`: clicking a status icon, then Cancel, leaves every lock unchanged.
  5. `not-connected footer`: the footer offers to connect GitHub.
  6. `retired folder`: `retired`'s spec is under No longer in use, with no trash icon on any non-added folder (SB-24, SB-25).
  7. `missing folder`: the banner says `Can't reach …/missing` (SB-11).
- [ ] **Step 3:** Run `node scripts/verify/launch.mjs` in the background, then `node scripts/verify/smoke.mjs`. Expected: seven `PASS` lines. To show that `smoke` catches the footer bug, revert Task 4's CSS line locally: item 3 prints `FAIL`. Restore the line.
- [ ] **Step 4: Write `.claude/skills/test-app/SKILL.md`.** Frontmatter `name: test-app`. The description says it is the feature loop's Verify step (CLAUDE.md step 7), for any version. The skill is the durable home of the Verify procedure: it names no spec version, and later versions update it in place. The body gives the steps:
  1. Run `npm ci && npm test && npx tsc --noEmit && npm run lint && npm run check:layout && npm run package`, and report one line each.
  2. Run `launch.mjs` in the background.
  3. Run `smoke.mjs`.
  4. For each "(checked by hand)" scenario the diff touches, use `cdp.mjs` (screenshot or eval) and open a screenshot only to judge the look.
  5. Fill the PR template's "For you to check" and "Not checked" sections.
  6. Stop the app.

  It then holds the rules themselves, written out rather than linked to a spec. These are the "Rules" and "When Verify finds a bug" text from the v3 spec's Verify section, worded for any version:
  - a PR isn't handed over with a touched hand check unchecked;
  - a failing check means the code is wrong;
  - a bug Verify finds gets an automated check when one could catch it;
  - sort each bug: a bug the change caused is fixed test first, with two fix attempts before reporting to the owner; an unclear spec goes to the owner; a bug already on `main` is recorded, not fixed.
- [ ] **Step 5:** Commit: `feat: Verify tooling, /test-app with fixtures and smoke checks`.

### Task 8: Run Verify on this branch and open the PR

- [ ] **Step 1:** Run `/test-app` on the final state of the branch. Expected: every command passes, `smoke` prints seven `PASS` lines, and the touched hand-check scenarios (SB-07's look, SB-09) are checked.
- [ ] **Step 2:** Open the PR using `.github/pull_request_template.md`. "For you to check" covers watching the splash once after quitting and reopening, and the Dock icon in the packaged app. "Not checked" lists anything that couldn't be checked, with the reason.
