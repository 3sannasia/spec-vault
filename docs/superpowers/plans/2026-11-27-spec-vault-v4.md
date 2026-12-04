# Spec Vault v4 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build v4: search inside specs, back up one spec now, Deleted with an x, a lock that keeps GitHub's copy, and the approved sidebar, footer and viewer redesign.

**Architecture:** The main process gets one backup rule ("GitHub keeps what it has": locked files frozen, x-deleted files unmanaged), a per-spec "pushed ahead" record for one-spec backups, a vault delete, and a search over the latest versions. The renderer replaces the Recent tile with a sidebar search box, renames No longer in use to Deleted, moves row icons to the right edge, lightens the footer, and gives the viewer a toolbar and a resizable, hideable Version history sidebar. Unread marks are removed everywhere.

**Tech Stack:** Electron 45, TypeScript, React 19, isomorphic-git, Vitest + jsdom + Testing Library, layout checks in a real Electron window (`npm run check:layout`).

**Spec:** `docs/superpowers/specs/2026-11-27-spec-vault-v4-design.md` (approved 2026-11-27). Mockup: `docs/design/v4/index.html` (its README says which screens keep the app's look).

## Global Constraints

- Every scenario ID in the spec gets a test named `[ID] …`, written and seen failing before the code (CLAUDE.md). "(checked by hand)" scenarios need none.
- Never change what an existing test checks unless the spec changed it. The replaced IDs are listed in the spec's "Replaced scenarios": delete those tests and write the new IDs' tests instead. Tests for SB-01, SB-03, SB-05, SB-24 change only the label "No longer in use" → "Deleted".
- `test/specScenarios.test.ts` fails until the last task, because the spec already lists v4 IDs with no tests. Each task runs its own test files; Task 11 makes the whole suite green.
- No visible string or accessible name contains a semicolon (WORD-01).
- Spec Vault never writes into tool or project folders, never force-pushes, and never removes or changes a file on GitHub because a spec was locked or deleted.
- Colors: clay #b5562f, accent #d97757, green #3f6b2a, red #a2321a, grey icon #8a867b, line #ddd9cc. Fonts: Newsreader for headings, system sans otherwise.
- Sizes: left sidebar 200–420 px (default 260, unchanged). Version history: minimum = width where the "Version history" heading fits on one line (measured, about 164 px), maximum 420, default 200. Text column keeps at least 320 px. Window at least 760 × 440, and at least left + 320 + history minimum (when history shows).
- Where the mockup and the spec differ, the spec wins. The search list, the spec page and the Version history entries keep the app's current look.
- Commit after each task with a `feat:`/`fix:`/`test:` message ending in `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A one-spec backup followed by a full backup must not push an older version of that spec over the newer one, and must not mark the other specs as pushed. Task 3 tests both orders.
2. A spec locked while it waits offline, then unlocked: GitHub gets exactly one commit with the latest version, never the in-between ones. Task 2 tests it (LOCK-15).
3. Deleting with the x while a backup is running must not let the next cycle remove or rewrite the file on GitHub. Task 2 tests a cycle run right after a delete.
4. Search with a query that is only spaces, or with regex characters like `.*(`, must behave as plain text (spaces = Recent). Task 4 tests both.
5. A spec name with `/` or very long text in the toolbar crumbs and the sidebar must truncate with an ellipsis, not push icons off the row. Task 10's layout checks use a 120-character name.

---

### Task 1: Scenario checker understands replaced IDs; spec types updated

**Files:**
- Modify: `test/specScenarios.test.ts`
- Modify: `src/shared/types.ts`
- Test: `test/specScenarioReplaced.test.ts` (new)

**Interfaces:**
- Produces in `src/shared/types.ts`:
  - `SpecSummary` loses `unread` and `removing`, gains `deleted: 'file' | 'project' | null` (null when not deleted; `'project'` when `sourceRemoved` and the spec's project folder isn't an added folder) and `onGithub: boolean` (a copy of it is in the last pushed library).
  - `export interface MatchLine { file: string | null; number: number; text: string; start: number; end: number }` (`text` already shortened around the match, `start`/`end` index the match inside `text`).
  - `export interface SearchHit { id: string; line: MatchLine | null }`
  - `SpecVaultApi` loses `markOpened`, gains `searchSpecs(query: string): Promise<SearchHit[]>`, `deleteSpecs(ids: string[]): Promise<void>`, `pushSpec(id: string): Promise<void>`, `getHistoryPanel(): Promise<{ open: boolean; width: number }>`, `setHistoryPanel(p: { open?: boolean; width?: number }): Promise<void>`, `setMinWindowWidth(px: number): Promise<void>`.

- [ ] **Step 1: Write the failing test** `test/specScenarioReplaced.test.ts`: `it('[SPEC-CHECK] a "- XX-NN, replaced by …" line retires that ID')` calling an exported `retiredIds(text: string): Set<string>` from a new `test/helpers/specIds.ts` with input `'- SB-09, replaced by DEL-02\n- SB-18, replaced by ONE-01 and ONE-02'` → `new Set(['SB-09','SB-18'])`. (SPEC-CHECK is not a spec ID: put this test in a `describe` without a bracketed ID instead, `it('retires IDs listed as replaced')`.)
- [ ] **Step 2:** Run `npx vitest run --config config/vitest.config.mts test/specScenarioReplaced.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Create `test/helpers/specIds.ts` with `retiredIds` (regex `^- ([A-Z]+-\d{2}), replaced by`, multiline). In `test/specScenarios.test.ts`, drop retired IDs from the scenario list, and add a check that no test names a retired ID.
- [ ] **Step 4:** Update `src/shared/types.ts` as above and `src/preload/index.ts` to expose the new methods (`invoke('searchSpecs', q)` etc.) and drop `markOpened`. `npx tsc --noEmit` will now list every place to fix. Leave those to their tasks, but make `ipc.ts` compile by adding stub handlers that throw `new Error('not implemented')`, and remove `unread`/`removing` uses so `tsc` passes.
- [ ] **Step 5:** Run the new test (PASS) and `npx tsc --noEmit` (clean).
- [ ] **Step 6:** Commit `test: retire replaced scenario IDs; v4 API types`.

### Task 2: One backup rule — locks keep GitHub's copy, x-deleted files go unmanaged, `deleted/` folder

**Files:**
- Modify: `src/main/library/library.ts` (`reconcile`, `managedPaths`), `src/main/library/layout.ts:75`, `src/main/github/pushCycle.ts` (`freeOfLocked`, the managed set passed to `outsideTouched`), `src/main/github/githubSync.ts` (`removingFor` deleted), `src/main/summaries.ts`
- Test: `test/main/library.test.ts`, `test/main/githubSync.test.ts`

**Interfaces:**
- Produces: `Library.reconcile(current, locked, marker, at, opts?: { only?: Set<string> })` with these rules: a locked id keeps its marker path and its files untouched (no writes, no deletes) and keeps its README row from its current meta; an id in `marker.paths` that isn't in `current` is dropped from the marker without deleting files (it is now unmanaged); with `only`, only those ids are written and README.md is left as it is.
- Produces: `Library.managedPaths(marker, exclude?: Set<string>)`: paths of excluded ids (locked) are left out, so outside edits to them don't pause.
- Layout prefix `deleted/` replaces `no-longer-in-use/`. Moving existing files happens through `place()` in the first reconcile (one commit).

- [ ] **Step 1: Write failing tests** in `test/main/library.test.ts`:
  - `[LOCK-12] reconcile keeps a locked spec's file at its pushed content` (apply v1, lock, reconcile with v2 current → file still v1, path still in marker).
  - `[LOCK-16] a locked spec whose source is deleted keeps its path` (current meta sourceRemoved → path unchanged).
  - `[DEL-07] a deleted source moves to deleted/, and an old no-longer-in-use/ folder moves in one commit`.
  - `[DEL-05] an id missing from current is unmanaged: its file stays and managedPaths no longer lists it`.
  - In `test/main/githubSync.test.ts`: `[LOCK-15] unlock after three locked edits pushes one commit with the latest version`, `[LOCK-12] locking a pushed spec then editing pushes nothing for it`, and `[DEL-05] an edit on GitHub to a deleted spec's file is kept and does not pause`, plus `edits on GitHub to a locked spec's file are kept and do not pause` (name it `[LOCK-12] …`).
  - Delete the tests for retired `[LOCK-06]` and `[LIB-03]`, and the `removingFor` test.
- [ ] **Step 2:** Run both files. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement the reconcile/managedPaths rules above. `freeOfLocked` no longer fails because the marker places a locked id; it still fails when a commit after `fetched` names a locked spec. In `runCycle`, compute the managed set as `library.managedPaths(fetchedMarker, d.locked())`. Remove `removingFor`/`removing` from `githubSync.ts`, `summaries.ts` and `ipc.ts`.
- [ ] **Step 4:** Run both files and `test/main/libraryLayout.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: locks keep GitHub's copy; deleted specs go to deleted/`.

### Task 3: Vault delete and back up one spec now

**Files:**
- Modify: `src/main/vault/vault.ts`, `src/main/settings.ts`, `src/main/github/pushCycle.ts`, `src/main/github/githubSync.ts`, `src/main/ipc.ts`
- Test: `test/main/vault.test.ts`, `test/main/githubSync.test.ts`, `test/main/ipc.test.ts`

**Interfaces:**
- Produces: `Vault.deleteSpec(id: string, at: Date): Promise<void>`: removes `specs/<id>/` in one commit with message `Deleted from Spec Vault\n\nspec: <id>\n`. `changesSince`, `currentVersions` and `listVersions` skip that commit (like the Source removed commits). A later save of the same id writes the folder again, so `listVersions` returns the old versions plus the new one.
- Produces: `Settings.aheadSpecs: Record<string, string>` (spec id → vault oid pushed through a one-spec backup), `setAhead(id: string, oid: string): Promise<void>`, `clearAhead(ids: string[]): Promise<void>`. Parse missing as `{}`.
- Produces: `CycleDeps.only: Set<string> | null`. With `only`: apply only those ids' changes, `reconcile(..., { only })`, push, then set `lastPushedRemoteOid` to the new head, leave `lastPushedVaultOid` as it was, and `setAhead(id, head)` for each. Without `only`: skip any change of an ahead id at or before its ahead oid (by position in `changesSince` order); after a successful full push, `clearAhead` every ahead id whose oid is at or before the pushed head.
- Produces: `GithubSync.pushSpec(id: string): Promise<void>`: no-op when not connected. Enqueues a cycle with `only: new Set([id])` on the same chain as other pushes (so it runs right after a running push). Doesn't touch the batch timer. `refresh()` leaves ahead versions out of `changedIds`.
- Produces: IPC `deleteSpecs(ids)` (each id must exist and have `sourceRemoved`, otherwise throw `Not a deleted spec`), `pushSpec(id)`.

- [ ] **Step 1: Write failing tests:**
  - vault: `[DEL-03] deleteSpec removes the spec's files in one commit and listSpecs no longer has it`, `[DEL-06] saving the same id after a delete shows the earlier versions and the new one`.
  - githubSync: `[ONE-01] pushSpec pushes only that spec and the other's timer is unchanged` (A and B waiting, fake timers: after pushSpec('A'), remote has A's commits and not B's, state still `waiting` with the same `pushAt`, B pushed when the timer fires), `[ONE-03] pushSpec during a push runs right after it`, `[ONE-02] pushNow pushes everything waiting` (rename of the BATCH-03 group-button case if it isn't covered), and a review-focus test `a full push after a one-spec push doesn't push the older version over the newer`.
  - githubSync: `[DEL-03] deleting a pushed spec makes no library commit and leaves its file on GitHub` (deleteSpec then pushNow: remote file unchanged, no new commit naming it).
  - ipc: `[DEL-03] deleteSpecs refuses a spec that isn't deleted`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement the interfaces above.
- [ ] **Step 4:** Run `test/main`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: delete from Spec Vault and back up one spec now`.

### Task 4: Search inside specs; no unread marks; summaries carry deleted and onGithub

**Files:**
- Create: `src/main/search.ts`
- Modify: `src/main/ipc.ts`, `src/main/summaries.ts`, `src/main/index.ts`, `src/main/sync/syncEngine.ts`
- Delete: `src/main/state/readState.ts`, `test/main/readState.test.ts`
- Test: `test/main/search.test.ts` (new), `test/main/ipc.test.ts`

**Interfaces:**
- Produces: `searchSpecs(items: { summary: SpecSummary; content: string; files: Record<string, string> }[], query: string): SearchHit[]` (pure). Plain text, ignoring case. Fields: name, tool, `TYPE_LABELS[type]`, tags (`Locked` when `syncStatus === 'local'`, `Deleted` when `deleted !== null`, `Also used by <tool>`), then the spec text, then the skill's other files (sorted). `line` is the first matching line in the spec text, else in the first matching file (with `file` set). Shorten `text` to about 80 characters around the match with `…`. Order = input order. A blank query returns every item with `line: null`.
- Produces: IPC `searchSpecs(query)`: builds items from `vault.currentVersions()` (cached by `vault.headOid()`) and the summaries.
- `toSummaries(specs, sync?, addedFolders: string[])` sets `deleted` and `onGithub` (`sync.entries.has(id)` — add `onGithub(id): boolean` to `SummarySync`).

- [ ] **Step 1: Write failing tests** in `test/main/search.test.ts`: `[SRCH-02] matches name, tool, type, tags and latest text ignoring case`, `[SRCH-02] an earlier version's text does not match` (via ipc with a vault that has two versions), `[SRCH-03] returns the first matching line with its number and match bounds`, `[SRCH-03] a match in a skill file names the file`, `[SRCH-03] a name-only match has no line`, `[SRCH-04] "locked" and "deleted" find tagged specs`, and review-focus cases `spaces only returns everything` and `regex characters match as plain text`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Remove ReadState from `index.ts`, the engine and `ipc.ts`.
- [ ] **Step 4:** Run `test/main` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: search inside specs; drop unread marks`.

### Task 5: Settings for Version history and the window's minimum size

**Files:**
- Modify: `src/main/settings.ts`, `src/main/ipc.ts`, `src/main/index.ts`
- Test: `test/main/settings.test.ts`, `test/main/ipc.test.ts`

**Interfaces:**
- Produces: `Settings.historyOpen: boolean` (default true), `Settings.historyWidth: number` (default 200, clamped to 120–420 in main, since the renderer enforces the measured minimum), `setHistoryPanel(p: { open?: boolean; width?: number }): Promise<void>`.
- Produces: IPC `getHistoryPanel`, `setHistoryPanel`, `setMinWindowWidth(px)` → `win.setMinimumSize(Math.max(760, Math.round(px)), 440)`. The window is created with `minWidth: 760, minHeight: 440`.

- [ ] **Step 1: Write failing tests:** `[VIEW-06] historyOpen defaults to true and is remembered`, `[VIEW-10] historyWidth defaults to 200, is clamped and remembered`, ipc `[VIEW-08] setMinWindowWidth never goes under 760`.
- [ ] **Step 2:** Run. FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. PASS.
- [ ] **Step 5:** Commit `feat: remember the Version history panel; window minimum size`.

### Task 6: Sidebar — search box, tiles, logo, Projects icon, right-edge icons, no bold, spinner, Backup tile

**Files:**
- Modify: `src/renderer/components/Sidebar.tsx`, `SpecRow.tsx`, `StatusSwitch.tsx`, `SidebarIcons.tsx`, `src/renderer/App.tsx`, `src/renderer/styles.css`
- Test: `test/renderer/sidebar.test.tsx`, `test/renderer/backup.test.tsx`

**Interfaces:**
- Consumes: `SpecSummary` from Task 1.
- Produces: `Sidebar` props gain `query: string`, `onQuery(q: string): void` (App owns the query and opens the search page on input). App listens for ⌘K on `window` and focuses the box (`aria-label="Search specs"`). Escape in the box clears it.
- Brand: `<span>Spec Vault</span>` then the icon SVG from `assets/icon/icon.svg` without the rounded tile, 26 px, `aria-hidden`. Remove `.brand::before`.
- Tiles: folder icon before Folders, `UploadIcon` before Backup. While backing up (`waiting|pushing|uploading`), Backup shows the spinner and no dot. Clay and red dots unchanged. `:active { transform: scale(.95) }`.
- Projects top-level row: code-brackets icon (paths `M8 7l-5 5 5 5M16 7l5 5-5 5`, stroke #8a867b).
- Spec rows: name `flex:1; min-width:0` with ellipsis, then the icons pushed to the right edge. No bold, no "changed since you last opened it".
- Spinner: the pending status icon gets class `spin` (`@keyframes` rotate 0.9 s linear infinite), and `@media (prefers-reduced-motion: reduce) { .spin { animation: none } }`.

- [ ] **Step 1: Write failing tests:** `[SB-27]` (box present, no Recent tile, ⌘K focuses, typing calls onQuery and opens the search page, Escape clears), `[SB-28]` (icons on tiles, spinner and no dot while waiting, clay when disconnected, red on error, accessible names), `[SB-30]` (sidebar and search page never bold), `[SB-31]` (logo after the name, no `.brand::before` dot), `[SB-34]` (Projects row has the code-brackets icon, project rows have a folder), `[ANIM-01]` (pending icon has class `spin`). Delete the retired `[SB-13]`, `[SB-14]`, `[SB-15]` tests.
- [ ] **Step 2:** Run. FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `test/renderer`. PASS.
- [ ] **Step 5:** Commit `feat: sidebar search box, tile icons, logo and right-edge icons`.

### Task 7: Deleted group, the x and its dialog, removing a folder's wording

**Files:**
- Modify: `src/renderer/lib/sidebarTree.ts`, `src/renderer/components/Sidebar.tsx`, `src/main/ipc.ts` (native remove dialog text)
- Create: `src/renderer/components/DeleteConfirm.tsx` (built on `Modal`, like `LockConfirm`)
- Test: `test/renderer/sidebarTree.test.ts`, `test/renderer/sidebar.test.tsx`, `test/main/ipc.test.ts`

**Interfaces:**
- `buildTree`: the last group is `{ key: 'removed', label: 'Deleted' }` (keep the key so remembered open state survives). Its children are one folder per removed project (`key: deleted-project:<rootPath>`, label = folder name, sorted by name), then the loose `deleted === 'file'` specs sorted by name. Specs with `deleted === 'project'` go only in their project folder.
- Group note under the Deleted row: "Previous saved versions still exist".
- x button (`aria-label="Delete <name> from Spec Vault"`) on every spec row and project folder inside Deleted, shown on hover and focus, at the right edge. Opens `DeleteConfirm` with title “Delete “<name>” from Spec Vault?”, subtitle "Spec" or "Project and its specs", body "It’s removed from Spec Vault." plus "The copy on GitHub stays as it is." when connected, buttons Cancel (default focus) and Delete (red). Confirm calls `deleteSpecs(ids)`.
- Native remove dialog (`ipc.ts`): message “Remove “<folder>”?”, detail "Spec Vault stops watching this folder. Nothing in the folder changes. Its specs move to Deleted, and their history stays on GitHub." (last sentence "Its specs move to Deleted." when not connected).

- [ ] **Step 1: Write failing tests:** `[DEL-01]` (group label, note, gone specs inside), `[DEL-02]` (trash and menu only on added folders, dialog text both ways, specs appear under a Deleted project folder), `[DEL-03]` (x on hover/focus, dialog, Cancel default, Delete calls deleteSpecs with the id), `[DEL-04]` (project x sends every id in it). Update SB-01/SB-03/SB-05/SB-24 tests to say "Deleted". Delete retired `[SB-09]` tests.
- [ ] **Step 2:** Run. FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. PASS.
- [ ] **Step 5:** Commit `feat: Deleted group with delete from Spec Vault`.

### Task 8: Footer, Backup view and lock wording

**Files:**
- Modify: `src/renderer/components/SyncFooter.tsx`, `BackupView.tsx`, `LockConfirm.tsx`, `StatusSwitch.tsx`, `src/renderer/lib/sidebarTree.ts` (`buildBackupGroups`), `src/renderer/styles.css`
- Test: `test/renderer/syncFooter.test.tsx`, `test/renderer/backup.test.tsx`

**Interfaces:**
- Footer: a 1 px #ddd9cc line above. Backing up: centered `<span class="hang">Backing up<span class="dots" aria-hidden></span></span>`, accessible text "Backing up…", dots appear one per 0.4 s (CSS `content` keyframes), positioned after the centered words, still "Backing up…" under reduced motion. Backed up: "Backed up to GitHub" in the normal text color with the green check hanging right, time below, GitHub settings link. Errors, pause and sign in again: the message in red (#a2321a), unboxed, centered, with their buttons below. Not connected: normal color with Connect GitHub. Add folder: full width, 1 px dashed #b5562f, 8 px radius, no fill, folder icon, 12 px.
- Backup groups: labels `Locked`, `Needs backing up`, `Backed up`. A deleted spec appears only in Needs backing up while it waits. The Locked group shows the note "New edits stay on this Mac. GitHub keeps the last backed-up copy." under its rows. The per-row "Removing from GitHub" note is gone. The per-spec upload button calls `pushSpec(id)`, title "Back up this spec now", `aria-label="Back up <name> now"`. The group button still calls `pushNow()`.
- Lock dialog: "New edits stay on this Mac and aren’t backed up." plus "The copy already on GitHub stays as it is." when `spec.onGithub`. Unlock: "Back up to GitHub?", "Your latest version goes up in the next backup." / "Your latest version is backed up once GitHub is connected.", buttons Cancel and Back up.

- [ ] **Step 1: Write failing tests:** `[SB-33]` (layout states and colors as above), `[ANIM-02]` (dots element present and aria text "Backing up…"), `[ONE-01]` (row button calls pushSpec with the id and has the name), `[ONE-02]` (group button calls pushNow), `[ONE-04]` (group order and labels, deleted only while waiting), `[LOCK-13]` (lock/unlock wording, both GitHub states, never-pushed variant), `[LOCK-14]` (Locked group note). Delete retired `[SB-16]`, `[SB-17]`, `[SB-18]`, `[LOCK-03]`, `[LOCK-11]` tests.
- [ ] **Step 2:** Run. FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. PASS.
- [ ] **Step 5:** Commit `feat: lighter footer, one-spec backup button and lock wording`.

### Task 9: Search page and the viewer

**Files:**
- Modify: `src/renderer/components/Home.tsx`, `Viewer.tsx`, `HistoryPanel.tsx`, `src/renderer/App.tsx`, `src/renderer/styles.css`
- Create: `src/renderer/components/HistoryResizer.tsx` (mirror `SidebarResizer.tsx`, dragging the left edge)
- Test: `test/renderer/home.test.tsx`, `test/renderer/viewer.test.tsx`, `test/renderer/app.test.tsx`

**Interfaces:**
- Home takes `query` and calls `searchSpecs(query)` (debounced 100 ms). Heading "Recent" (blank query) or “Results for “<query>””. Keeps the white card list. Under a hit with `line`: `<file> ` (if any), line number, text with `<mark>` around `start..end`. Tags "Locked", "Deleted", "Also used by …". Deleted rows have no status icon. Empty: "No specs match “<query>”."
- Viewer: a 32 px toolbar row (crumbs tool › type › project, ellipsis, "Deleted" tag) with 32 px icon buttons Copy ("Copy this version", check + "Copied" for 1.2 s), Open on GitHub (GitHub mark, same visibility rule), Version history (clock, `aria-pressed`, title "Hide version history"/"Show version history"). Title on its own line under it. The "type · tool" meta line is removed. Deleted notes as the spec words them, and no Always local for deleted specs. Locked note next to Always local: "New edits stay on this Mac. GitHub keeps the last backed-up copy.", or "New edits stay on this Mac." when `!onGithub`. Keep the white page and the history entry look.
- History panel: always a right column. Width = saved width, narrowed toward its minimum when the text would go under 320 px. Minimum measured from the heading's `scrollWidth` plus padding. Resizer: drag, double-click resets to 200, ←/→ 16 px, saved through `setHistoryPanel`. Both resizers (this one and the left `SidebarResizer`) stop where the text column would go under 320 px. Hiding while an older version is shown returns to the current version. App calls `setMinWindowWidth(sidebarWidth + 320 + (historyOpen ? historyMin : 0))` whenever those change.

- [ ] **Step 1: Write failing tests:** `[SRCH-01]` (heading switches, clearing returns Recent), `[SRCH-03]` (line with mark and file name), `[SRCH-05]` (no match text), `[VIEW-05]` (toolbar contents and Copy feedback), `[VIEW-06]` (clock hides and shows, remembered via setHistoryPanel), `[VIEW-07]` (hiding with an older version returns to current), `[VIEW-10]` (resizer keys and double-click), `[DEL-01]` viewer note (add to the DEL-01 test file or name it `[DEL-01] viewer …`), `[LOCK-14]` viewer note.
- [ ] **Step 2:** Run. FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `test/renderer` and `npx tsc --noEmit`. PASS.
- [ ] **Step 5:** Commit `feat: search page with matching lines; viewer toolbar and resizable history`.

### Task 10: Layout checks in a real browser

**Files:**
- Create: `test/layout/v4.layout.mjs`
- Modify: `test/layout/stub-preload.cjs` (support `?route=spec`, a 120-character spec name, `getHistoryPanel`, `searchSpecs`), `test/layout/electron-main.mjs` (pass the route)

- [ ] **Step 1: Write the checks** (each `name` starts with its ID): `[SB-29]` icons end within 4 px of the scroll area's right edge in Folders and Backup, and the long name ends in an ellipsis. `[SB-32]` the top of the search box, the search heading, the viewer toolbar and the "Version history" heading are within 1 px. `[VIEW-08]` at 760 px wide with history open: the history column is beside the text (no overlap), the text is at least 320 px, the history is at least its minimum. `[VIEW-09]` at 760 px with the long name: the toolbar is one 32 px row with all its buttons inside the window.
- [ ] **Step 2:** Run `npm run check:layout` before fixing anything. Any FAIL is a code bug: fix it in the component, test first.
- [ ] **Step 3:** Run again. PASS.
- [ ] **Step 4:** Commit `test: v4 layout checks`.

### Task 11: No semicolons, README, all green

**Files:**
- Create: `test/renderer/wording.test.tsx`
- Modify: any component strings with a semicolon, `README.md`, `docs/screenshots/find-a-spec.gif` (re-record in Verify if possible, otherwise list under "For you to check")

- [ ] **Step 1: Write the failing test** `[WORD-01] no visible text or accessible name contains a semicolon`: render App with stub data in each state (home, search, viewer, deleted viewer, Backup view, each footer state, lock, unlock, delete dialog) and assert `document.body.textContent` and every `aria-label`/`title` lack `;`. Also scan `src/main/**/*.ts` user-facing strings passed to `dialog.showMessageBox` and `problems`.
- [ ] **Step 2:** Run. FAIL where strings still have semicolons.
- [ ] **Step 3:** Fix the strings. Update the README: search box and searching inside specs, lock keeps GitHub's copy, Deleted and the x, removing a folder, Back up this spec now, no semicolons.
- [ ] **Step 4:** Run `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run check:layout`. All PASS, including `test/specScenarios.test.ts`.
- [ ] **Step 5:** Commit `feat: wording without semicolons; README for v4`.
