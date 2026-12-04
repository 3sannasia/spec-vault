# Choose Folder Files Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Adding a plain folder of Markdown files (like Grok routines) opens a Choose files list, so only the ticked files become specs. New files are asked about through the banner, and Choose Files… changes the choice later.

**Architecture:**
- A folder's **file choice** (included and skipped paths, relative and POSIX) lives in `settings.json` and rides on its `Root` as `root.choice`.
- Discovery treats each included path of a root with a choice as a spec of the new tool `'Markdown'`. Everything downstream (vault, versions, Deleted, library, search, lock) then works unchanged.
- A new `listMarkdown` walks a folder for listable files. The engine uses it to report `status.newFiles`, and IPC uses it for the dialog.

**Tech Stack:** Electron 45, TypeScript, React 19, chokidar, isomorphic-git, Vitest + jsdom, real-Electron layout checks.

**Spec:** `docs/superpowers/specs/2026-12-01-spec-vault-folder-files-design.md`. Mockup: `docs/design/folder-files/index.html` (artifact https://claude.ai/artifact/YSwkB8m17WkhPLWHinQX44).

## Global Constraints

- Every scenario `PICK-NN` gets a test named `[PICK-NN] …`, written and seen failing before the code (CLAUDE.md). PICK-18 is checked by hand.
- **Markdown files:**
  - Files are `.md` and `.mdc`, case-insensitive.
  - The walk skips folders whose name starts with `.`, `node_modules`, files inside another added folder, and files over 1 MB (1,048,576 bytes).
  - At most 500 files, the first 500 by path.
- **Start unticked:** a file named `README`, `CHANGELOG`, `LICENSE`, `CONTRIBUTING` or `CODE_OF_CONDUCT` with a `.md` or `.mdc` extension, in any case and at any depth.
- **Copy, exact:**
  - “Choose files from “<folder>””
  - “New files in “<folder>””
  - "Ticked files are saved and backed up. Spec Vault asks about new files when they appear."
  - "Ticked files are saved and backed up. Unticked files are skipped and not asked about again."
  - "<N> specs from <tools> are added automatically." Use "1 spec" for one. Tools are joined with ", " in the order Claude Code, Codex, Cursor, Devin.
  - "Showing the first 500 files."
  - "<n> of <N> selected"
  - "Select all"
  - Buttons: Add folder, Add files, Save, Cancel
  - Banner: "<N> new files in <folder>." or "1 new file in <folder>.", with buttons Review and Skip
  - Menu item: "Choose Files…" above "Remove Folder…"
  - Viewer note: "You took this file out of Spec Vault. Every saved version is still here. Use Copy to get it back."
  - The add notice stays "Added <folder>: found N specs." or "No spec files found directly inside <folder>. Choose the project folder itself."
- No semicolons in any user-visible text (WORD-01).
- Spec Vault never writes to an added folder (PICK-17, DISC-14).
- Look follows the mockup:
  - The dialog reuses the app's `Modal` and the `.pri` and `.sec` buttons, 540 px wide.
  - The list has a sticky Select all row, mono paths with the folder part muted, and a three-state checkbox in clay `#b5664a`.
  - The banner reuses `.status-banner`, `.banner-row` and `.banner-btn`. Skip is a quiet button with no border.
  - The Markdown icon is a grey (#8a867b) document glyph.
- Library path: `projects/<project>/markdown/<path inside folder>`. The README type column says "Markdown".

## Review Focus

1. **A symlink loop or a symlinked folder inside an added folder.** `listMarkdown` must end and must not list a file twice. It doesn't follow symlinked directories, and stops at depth 20. Test in Task 2.
2. **Unreadable files or folders (EACCES) and odd names during the walk.** Skip them and keep listing, never throw. Test in Task 2.
3. **Paths sent from the renderer to `chooseFiles` and `confirmAddFolder`** (`../x`, absolute paths, non-Markdown files, files not in the current listing). Reject the call with no settings change. Test in Task 6.
4. **An included file that is deleted and later comes back.** It goes to Deleted as a deleted file, keeps its "included" entry, and returns with its history, with no banner. Test in Task 5.
5. **A folder with a file choice becomes unreachable while the banner is up.** `newFiles` drops that folder and nothing crashes. Choosing files for it still saves settings. Test in Task 5.

---

### Task 1: Markdown as a tool, and the shared rules

**Files:**
- Create: `src/shared/folderFiles.ts`
- Modify: `src/shared/types.ts`, `src/main/library/layout.ts` (SLUGS), `src/renderer/components/ToolBadge.tsx` (TOOL_BRANDS)
- Test: `test/main/folderFiles.test.ts` (new)

**Interfaces:**
- Produces:
  - `ToolName` gains `'Markdown'`.
  - `interface FolderChoice { included: string[]; skipped: string[] }`: POSIX paths relative to the folder, in `src/shared/types.ts`.
  - `Root` gains `choice?: FolderChoice`.
  - `SyncStatus` gains `newFiles: { folder: string; files: string[] }[]`, in the order the banner shows them.
  - `SpecSummary['deleted']` becomes `'file' | 'project' | 'unchosen' | null`.
  - `AddFolderResult` gains `{ added: false; choose: true; path: string; files: string[]; truncated: boolean }`.
  - `src/shared/folderFiles.ts` exports:
    - `isMarkdownName(name: string): boolean`
    - `startsUnticked(relPath: string): boolean`
    - `MAX_LISTED = 500`
    - `MAX_FILE_BYTES = 1_048_576`
    - `markdownSpecName(relPath: string): string` (the path without `.md` or `.mdc`)
    - `automaticNote(count: number, tools: ToolName[]): string`
- In `SLUGS`, Markdown is `'markdown'`.
- In `TOOL_BRANDS`, Markdown is `{ slug: 'markdown', mark: 'MD', color: '#8a867b', line: '#cfcbbf', tint: '#ebe9e2' }`. Task 8 replaces its monogram with the document icon.
- `TOOL_ORDER` in `sidebarTree.ts` does **not** get Markdown. These specs are always project specs.

- [ ] **Step 1: Write the failing tests**

```ts
it('[PICK-02] README, CHANGELOG, LICENSE, CONTRIBUTING and CODE_OF_CONDUCT start unticked at any depth or case', () => {
  for (const p of ['README.md', 'docs/changelog.md', 'a/b/LICENSE.mdc', 'Contributing.md', 'CODE_OF_CONDUCT.MD'])
    expect(startsUnticked(p)).toBe(true);
  for (const p of ['daily/news-digest.md', 'readme-notes.md', 'weekly/recap.mdc']) expect(startsUnticked(p)).toBe(false);
});
it('isMarkdownName takes .md and .mdc in any case only', () => {
  expect(['a.md', 'b.MDC', 'c.Md'].every(isMarkdownName)).toBe(true);
  expect(['a.txt', 'a.markdown', 'md', 'a.md.bak'].some(isMarkdownName)).toBe(false);
});
it('[PICK-15] markdownSpecName drops the extension and keeps the folder part', () => {
  expect(markdownSpecName('daily/news-digest.md')).toBe('daily/news-digest');
});
it('[PICK-13] automaticNote counts and names the tools', () => {
  expect(automaticNote(2, ['Claude Code'])).toBe('2 specs from Claude Code are added automatically.');
  expect(automaticNote(1, ['Cursor'])).toBe('1 spec from Cursor is added automatically.');
  expect(automaticNote(3, ['Claude Code', 'Cursor'])).toBe('3 specs from Claude Code, Cursor are added automatically.');
});
```

- [ ] **Step 2:** Run `npx vitest run test/main/folderFiles.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `src/shared/folderFiles.ts` and the type changes. Let `npx tsc --noEmit` point to every `Record<ToolName, …>` that needs a Markdown entry. `status()` in `syncEngine.ts` returns `newFiles: []` for now. Any `SyncStatus` literals in tests and `ipc.ts` get `newFiles: []`.
- [ ] **Step 4:** Run `npx vitest run test/main/folderFiles.test.ts && npx tsc --noEmit`. Expected: PASS, no type errors.
- [ ] **Step 5:** Commit with `feat: Markdown tool and the shared file-choice rules`.

### Task 2: Listing a folder's Markdown files

**Files:**
- Create: `src/main/sources/folderFiles.ts`
- Test: `test/main/listMarkdown.test.ts` (new)

**Interfaces:**
- Consumes: from Task 1, `isMarkdownName`, `MAX_LISTED` and `MAX_FILE_BYTES`. Also the existing `discover` and `rulesFor`/`ruleFor` from toolPaths.
- Produces:
  - `listMarkdown(root: Root, otherAdded: string[]): Promise<{ files: string[]; truncated: boolean }>`
    - Returns POSIX paths relative to the root, sorted with a plain code-point comparison.
    - Leaves out every file a known tool's rule matches, and every file under a path in `otherAdded` that lies inside `root.path`.
  - `toolSpecsIn(root: Root): Promise<{ count: number; tools: ToolName[] }>`
    - Runs `discover([{ ...root, choice: undefined }])`.
    - `tools` is unique, in the order Claude Code, Codex, Cursor, Devin.

- [ ] **Step 1: Write the failing tests**
  - Build the fixtures with `makeTmpDir`.
  - **`[PICK-01] lists .md and .mdc below the folder and skips dot-folders, node_modules and files over 1 MB`**
    - Fixture: `daily/news-digest.md`, `weekly/recap.mdc`, `README.md`, `.notes/x.md`, `node_modules/a/b.md`, `big.md` (1,048,577 bytes), `notes.txt`.
    - Expect `files` to equal `['README.md', 'daily/news-digest.md', 'weekly/recap.mdc']` and `truncated` to be false.
  - **`[PICK-06] leaves out files a known tool finds`**
    - Fixture: `CLAUDE.md`, `.claude/commands/review.md`, `docs/plan.md`.
    - Expect `['docs/plan.md']`. `toolSpecsIn` returns `{ count: 2, tools: ['Claude Code'] }`.
  - **`[PICK-20] leaves out files inside another added folder, and lists at most 500`**
    - Expect `notes/grok/a.md` to be absent from the listing of `notes` when `otherAdded` is `[notes/grok]`.
    - For 600 files `f000.md`…`f599.md`, expect `files.length` 500, `files[499] === 'f499.md'` and `truncated` true.
  - **Review Focus 1:** `stops on a symlink loop and does not follow linked folders`.
    - Fixture: `a/loop -> ..` and `b -> /elsewhere/with/x.md`.
    - Expect it to resolve. No path contains `loop/` or starts with `b/`.
  - **Review Focus 2:** `skips an unreadable folder and keeps listing`.
    - Fixture: `chmod 000` on `locked/`, plus `ok.md`.
    - Expect `['ok.md']`. Restore permissions in `finally`.
- [ ] **Step 2:** Run `npx vitest run test/main/listMarkdown.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the walk with `fs.readdir(dir, { withFileTypes: true })`.
  - Skip `Dirent.isSymbolicLink()` entries entirely, depth ≤ 20.
  - `fs.stat` each candidate file for its size.
  - Collect everything, sort, then cut to 500.
  - Use `ruleFor(root, abs)` to drop tool files, and pass `root` with `choice: undefined`.
- [ ] **Step 4:** Run `npx vitest run test/main/listMarkdown.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit with `feat: list an added folder's Markdown files`.

### Task 3: Chosen files are found as specs

**Files:**
- Modify: `src/main/sources/toolPaths.ts` (`ruleFor`, `isRelevantPath`, `specName`), `src/main/sources/discover.ts`, `src/main/library/library.ts:513` (README type)
- Test: `test/main/discover.test.ts`, `test/main/toolPaths.test.ts`, `test/main/libraryLayout.test.ts`, `test/main/library.test.ts`

**Interfaces:**
- Consumes: `Root.choice` and `markdownSpecName` from Task 1.
- Produces:
  - **`ruleFor(root, absPath)`**: when no tool rule matches, `root.choice` is set, and the POSIX relative path is in `root.choice.included` with `isMarkdownName`, it returns a synthetic rule. The rule is `{ tool: 'Markdown', type: 'instruction', format: 'markdown', pattern: <rel>, scope: 'project', library: <rel> }`. A tool rule always wins.
  - **`isRelevantPath(root, absPath)`**: for a root with a choice, it is also true for any directory below the root (none of whose segments starts with `.` or is `node_modules`) and for any Markdown file there. This lets the watcher see new files.
  - **`specName`**: for the Markdown rule it returns `markdownSpecName(rel)`.
  - **`discover`**: for each root with a choice, after the tool rules, it adds every included path that exists as a file, through the same `foundSpec`.
  - **README type**: `meta.tool === 'Markdown' ? 'Markdown' : TYPE_LABELS[meta.type]`.

- [ ] **Step 1: Write the failing tests**
  - **`[PICK-04] discover finds only included files of a root with a choice`**
    - Choice: `{ included: ['daily/news-digest.md'], skipped: ['README.md'] }`.
    - Expect one spec: tool `'Markdown'`, name `'daily/news-digest'`, libraryRel `'daily/news-digest.md'`.
  - **`[PICK-06] a root without a choice finds no plain Markdown`**: the same folder, no choice, finds 0.
  - **`[PICK-16] library path`**
    - Expect `projects/grok-routines/markdown/daily/news-digest.md` in the pushed library tree.
    - The README row for it shows `Markdown`. Use the existing library test helpers.
  - **`isRelevantPath` with a choice**
    - True for `<root>/daily` and `<root>/new.md`.
    - False for `<root>/.git/x.md` and `<root>/node_modules/a.md`.
    - Without a choice, `<root>/new.md` is false.
- [ ] **Step 2:** Run `npx vitest run test/main/discover.test.ts test/main/toolPaths.test.ts test/main/library.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement as described in Interfaces.
- [ ] **Step 4:** Run the same command. Expected: PASS. Then run all of `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit with `feat: chosen Markdown files are specs`.

### Task 4: Settings remember each folder's choice

**Files:**
- Modify: `src/main/settings.ts`
- Test: `test/main/settings.test.ts`

**Interfaces:**
- Produces, on `Settings`:
  - `get folderChoices(): Record<string, FolderChoice>`, a copy.
  - `setFolderChoice(folder: string, choice: FolderChoice): Promise<void>`
  - `chooseFiles(folder: string, ticked: string[], unticked: string[]): Promise<FolderChoice>`
    - Merges: ticked paths move to `included` and leave `skipped`, and the reverse for unticked.
    - Creates the choice when there is none.
    - Lists stay sorted and unique.
    - Returns the result.
  - `removeFolder` also deletes `folderChoices[folder]`.
- The JSON key is `folderFiles`. On parse, invalid entries are dropped, and non-string items are filtered out.

- [ ] **Step 1: Write the failing tests**
  - **`chooseFiles merges ticks and skips and survives a reload`**
    - Starting from `{ included: ['a.md'], skipped: ['README.md'] }`, `chooseFiles(f, ['README.md'], ['a.md'])` gives `{ included: ['README.md'], skipped: ['a.md'] }`.
    - It is the same after `Settings.load`.
  - **`[PICK-19] removing a folder forgets its choice`**: after `removeFolder(f)`, `folderChoices[f]` is undefined.
  - **`ignores a malformed folderFiles entry`**: `{ folderFiles: { '/x': 3, '/y': { included: ['a.md', 4] } } }` loads as `{ '/y': { included: ['a.md'], skipped: [] } }`.
- [ ] **Step 2:** Run `npx vitest run test/main/settings.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement with the existing `change()` pattern.
- [ ] **Step 4:** Run `npx vitest run test/main/settings.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit with `feat: remember each folder's file choice`.

### Task 5: The engine watches chosen folders and reports new files

**Files:**
- Modify: `src/main/sync/syncEngine.ts`
- Test: `test/main/syncEngine.test.ts`

**Interfaces:**
- Consumes: `listMarkdown` (Task 2), `Root.choice`, and the discovery changes from Task 3.
- Produces:
  - **`setRootChoice(rootPath: string, choice: FolderChoice): Promise<void>`**
    - Replaces `root.choice` on the matching root (a no-op when the root isn't there).
    - Then enqueues a `scan([root])` and a new-file refresh.
    - Unticked specs end up `sourceRemoved` through the scan's existing "not found" path. Ticked ones are saved, or restored with their history.
  - **`status().newFiles`**
    - Lists folders with a choice and pending files.
    - Pending means: `listMarkdown(root, otherAddedPaths).files` minus `included` minus `skipped`.
    - Unreachable folders are left out.
    - Folders are ordered by when their first pending file was seen in this run (a `Map<string, number>` filled in insertion order), then by root order.
    - Each folder's file list is sorted.
  - **`private refreshNewFiles(roots: Root[]): Promise<void>`**
    - Runs at the end of the start scan, after `addRoot`, after `setRootChoice`, and in `processPath` when the path is inside a root with a choice and is a directory or a Markdown file.
    - Emits status only when `newFiles` changed.

- [ ] **Step 1: Write the failing tests.** Use real temporary folders and the existing engine helpers and timing waits.
  - **`[PICK-08] a new Markdown file in a folder with a choice is reported and not saved`**
    - Root choice `{ included: ['a.md'], skipped: [] }`. Write `new-routine.md`.
    - Expect `status().newFiles` to equal `[{ folder, files: ['new-routine.md'] }]`, and the vault to have no spec for it.
  - **`[PICK-06] a code project without a choice reports no new files`**
    - A root with `CLAUDE.md` and no choice. Write `docs/next.md`.
    - Expect `newFiles` `[]`.
  - **`[PICK-11] new files are reported again after a restart`**: stop the engine, start a fresh one on the same vault and roots, and expect the same `newFiles`.
  - **`[PICK-12] unticking moves a spec to Deleted and later edits aren't saved, ticking brings it back with history`**
    - `setRootChoice` with `a.md` skipped. The spec is `sourceRemoved`.
    - Edit `a.md`. The version count is unchanged.
    - `setRootChoice` with `a.md` included. Not removed, and the old versions are still listed.
  - **`[PICK-21] a rename sends the old name to Deleted and asks about the new one`**: rename `a.md` to `b.md`. Spec `a` is removed, and `newFiles` files are `['b.md']`.
  - **`[PICK-17] never writes to the folder`**
    - Snapshot every path, size and mtime under the folder before.
    - Run through the cases above, then compare after.
  - **Review Focus 4:** `an included file deleted and restored comes back with history and no banner`.
  - **Review Focus 5:** `an unreachable folder drops out of newFiles`
    - Rename the folder away. `newFiles` is `[]`.
    - `setRootChoice` on it resolves.
- [ ] **Step 2:** Run `npx vitest run test/main/syncEngine.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run test/main/syncEngine.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit with `feat: watch chosen folders and report new files`.

### Task 6: IPC, the Add folder flow, older folders, and summaries

**Files:**
- Modify: `src/main/ipc.ts`, `src/main/index.ts`, `src/main/summaries.ts`, `src/preload/index.ts`, `src/shared/types.ts` (SpecVaultApi)
- Test: `test/main/ipc.test.ts`, plus a summaries test (wherever `toSummaries` is tested today)

**Interfaces:**
- Consumes: Tasks 2, 4 and 5.
- Produces, on `SpecVaultApi`:
  - **`addFolder(): Promise<AddFolderResult>`**
    - After the picker: if `toolSpecsIn(root).count > 0`, add the folder as today.
    - If `listMarkdown` is empty, add the folder as today, with an empty choice (`{ included: [], skipped: [] }`, builder's call: later files ask, matching the older-folder rule).
    - Otherwise return `{ added: false, choose: true, path, files, truncated }`, remember `path` as the pending pick in main, and add nothing.
  - **`confirmAddFolder(path: string, ticked: string[], unticked: string[]): Promise<AddFolderResult>`**
    - Only for the pending pick.
    - Every path must be in that pick's `files`.
    - Saves the choice, then `settings.addFolder` and `engine.addRoot({ …, choice })`.
    - Returns `{ added: true, path, found }`.
  - **`cancelAddFolder(): Promise<void>`**: clears the pending pick.
  - **`listFolderFiles(folder: string): Promise<{ files: { path: string; state: 'in' | 'skip' | 'new' }[]; hasChoice: boolean; automatic: string | null; truncated: boolean }>`**
    - Added folders only.
    - `files` holds `listMarkdown` results plus included paths that still exist, with state from the choice. With no choice, every file is `'new'`.
    - `automatic` is `automaticNote(...)` when `toolSpecsIn` count > 0, else null.
  - **`chooseFiles(folder: string, ticked: string[], unticked: string[]): Promise<void>`**
    - Added folders only. Paths must be in the current `listFolderFiles` paths.
    - Calls `settings.chooseFiles`, then `engine.setRootChoice`.
  - **`onChooseFiles(cb: (folder: string) => void): () => void`**: subscribes to `spec-vault:choose-files`.
  - **The native folder menu** gets `{ label: 'Choose Files…', click: () => send('spec-vault:choose-files', folder) }` before Remove Folder….
  - **Startup** (`index.ts`):
    - Roots carry `settings.folderChoices[p]`.
    - Before `engine.start()`, each added folder with no choice where `toolSpecsIn(...).count === 0` and that is reachable gets `setFolderChoice(p, { included: [], skipped: [] })`.
  - **`toSummaries(specs, sync, addedFolders, choices: Record<string, FolderChoice>)`**: `deleted` is `'unchosen'` when the spec is removed, its tool is `'Markdown'`, its root is added, and its relative path is in that root's `skipped`.

- [ ] **Step 1: Write the failing tests.** Use the existing ipc test harness with a mocked `dialog.showOpenDialog`.
  - **`[PICK-04] addFolder on a plain folder returns the list and adds nothing until confirmed`**
    - Then `confirmAddFolder(path, ['daily/news-digest.md', 'weekly/recap.mdc'], ['README.md'])` returns `{ added: true, found: 2 }`.
    - `settings.folderChoices[path]` equals `{ included: [...2], skipped: ['README.md'] }`.
  - **`[PICK-05] cancel adds nothing`**
    - `cancelAddFolder()`. `addedFolders` is unchanged and the vault is empty.
    - A later `confirmAddFolder` for that path throws.
  - **`[PICK-06] a code project is added as today`**
    - `addFolder` returns `{ added: true, found: 2 }`.
    - The choice is undefined.
  - **`[PICK-07] a folder with nothing to list is added with today's notice`**: `{ added: true, found: 0 }`, and the choice is empty.
  - **`[PICK-13] listFolderFiles on a code project lists docs unticked with the automatic note`**
    - Every state is `'new'`, `hasChoice` is false, and `automatic` is `'2 specs from Claude Code are added automatically.'`.
    - `chooseFiles(f, ['docs/plan.md'], [])` creates the spec.
  - **`[PICK-14] an older plain folder gets an empty choice on start, an older code project doesn't`**
  - **`[PICK-19] removing and re-adding opens the list with default ticks`**: after remove, `addFolder` returns `choose: true` again.
  - **`[PICK-12] the folder menu offers Choose Files… above Remove Folder…`**: spy on `Menu.buildFromTemplate`, and expect the labels `['Choose Files…', 'Remove Folder…']`.
  - **`[PICK-12] summaries mark a skipped Markdown spec as unchosen`**
  - **Review Focus 3:** `chooseFiles and confirmAddFolder reject outside or unknown paths`.
    - Try `'../x.md'`, an absolute path, `'notes.txt'`, and a path not in the listing.
    - Each throws, and the settings are unchanged.
- [ ] **Step 2:** Run `npx vitest run test/main/ipc.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Validate the arguments with the existing `assert*` style.
- [ ] **Step 4:** Run `npx vitest run test/main && npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5:** Commit with `feat: Add folder asks which files to bring in`.

### Task 7: The Choose files dialog and the Add folder flow in the window

**Files:**
- Create: `src/renderer/components/ChooseFilesDialog.tsx`
- Modify: `src/renderer/App.tsx` (`addFolder`, `addFolderMessage`), `src/renderer/styles.css`
- Test: `test/renderer/chooseFiles.test.tsx` (new), `test/renderer/app.test.tsx`

**Interfaces:**
- Consumes: from Task 6, `confirmAddFolder`, `cancelAddFolder`, `listFolderFiles`, `chooseFiles` and `onChooseFiles`. From Task 1, `startsUnticked`.
- Produces:
  - **`ChooseFilesDialog(props: { mode: 'add' | 'review' | 'later'; folder: string; files: string[]; initial: Record<string, boolean>; automatic: string | null; truncated: boolean; onSubmit(ticked: string[], unticked: string[]): void; onCancel(): void })`**
    - Title, subtitle and button follow the mode, using the Global Constraints copy.
    - **Select all** renders only when there is more than one file.
    - It is `role="checkbox"` with `aria-checked` set to `'true'`, `'mixed'` or `'false'`. Clicking it ticks all, or unticks all when all are ticked.
    - Each row is a `role="checkbox"` with Space/Enter support.
    - The footer count reads "<n> of <N> selected".
    - `automatic` shows under the subtitle in `later` mode. `truncated` shows "Showing the first 500 files." under the list.
    - Escape and Cancel call `onCancel`.
  - **`initialTicks(mode, files, states?)`**, exported from the same file:
    - `add` and `review`: `!startsUnticked(p)`.
    - `later` with a choice: `in` is ticked, `skip` is unticked, and `new` follows `!startsUnticked`.
    - `later` with no choice: everything unticked.

- [ ] **Step 1: Write the failing tests**
  - **`[PICK-02] default ticks: routines ticked, README unticked, Select all mixed`**
  - **`[PICK-03] Select all ticks every file, then unticks every file`**: check `aria-checked` `'true'`, then `'false'`, and the count "3 of 3 selected", then "0 of 3 selected".
  - **`[PICK-04] Add folder in the window confirms the ticked files and shows the notice`**
    - Mock `addFolder` to return `choose: true`.
    - Clicking Add folder calls `confirmAddFolder(path, ticked, unticked)`, and the notice reads "Added grok-routines: found 2 specs."
  - **`[PICK-05] Cancel calls cancelAddFolder and shows no notice`**
  - **`[PICK-20] shows "Showing the first 500 files." when truncated`**
  - **`[WORD-01]`**: extend the wording test to render the dialog in each mode.
- [ ] **Step 2:** Run `npx vitest run test/renderer/chooseFiles.test.tsx test/renderer/app.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** Implement. Copy the list, checkbox and sticky-row styles from the mockup into `styles.css`, with tokens from the existing sheet.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit with `feat: Choose files dialog when adding a plain folder`.

### Task 8: Banner, Choose Files… later, and Markdown labels

**Files:**
- Modify: `src/renderer/components/StatusBanner.tsx`, `src/renderer/App.tsx`, `src/renderer/components/Home.tsx:113`, `src/renderer/components/Viewer.tsx` (crumbs and `GONE_NOTE`), `src/renderer/components/ToolBadge.tsx`, `src/renderer/components/SidebarIcons.tsx` (add `MarkdownIcon`)
- Test: `test/renderer/statusBanner.test.tsx`, `test/renderer/home.test.tsx`, `test/renderer/viewer.test.tsx`, `test/renderer/app.test.tsx`

**Interfaces:**
- Consumes: `status.newFiles`, `chooseFiles`, `listFolderFiles`, `onChooseFiles`, and `ChooseFilesDialog`.
- Produces:
  - **`StatusBanner`** gains `onReview(folder: string)` and `onSkip(folder: string)`.
    - It shows the first entry of `status.newFiles` as one row, after the unreachable rows.
    - Review is a `.banner-btn`, and Skip is a `.banner-btn.quiet`.
    - The row is not dismissible.
  - **App**
    - Review opens the dialog in `review` mode with that entry's files, and submits through `chooseFiles`.
    - Skip calls `chooseFiles(folder, [], files)`.
    - `onChooseFiles(folder)` loads `listFolderFiles` and opens the dialog in `later` mode, and Save calls `chooseFiles`.
  - **Markdown labels**
    - Home meta: `MarkdownIcon` + "Markdown · <project>".
    - Viewer crumbs: `MarkdownIcon` + "Markdown › <project>".
    - `ToolBadge` for Markdown draws `MarkdownIcon`.
  - **`GONE_NOTE.unchosen`** = "You took this file out of Spec Vault. Every saved version is still here. Use Copy to get it back."

- [ ] **Step 1: Write the failing tests**
  - **`[PICK-08] the banner says "1 new file in grok-routines." with Review and Skip`**, and "2 new files in …" for two.
  - **`[PICK-09] Review opens New files in “grok-routines” and Add files sends the ticks`**: `chooseFiles` is called with `(folder, ['new-routine.md'], [])`, or with an unticked file in the second list.
  - **`[PICK-10] Skip sends every new file as unticked with no dialog`**
  - **`[PICK-12] Choose Files… opens the dialog with included ticked and skipped unticked, and Save sends the change`**
  - **`[PICK-13] in a code project the dialog shows the automatic note and starts unticked`**
  - **`[PICK-15] home and viewer show Markdown with the document icon, and the sidebar name is the path without extension`**
  - **`[PICK-12] an unchosen spec's viewer shows the took-out note`**
- [ ] **Step 2:** Run `npx vitest run test/renderer`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test && npx tsc --noEmit && npm run lint`. Expected: PASS.
- [ ] **Step 5:** Commit with `feat: ask about new files and choose files later`.

### Task 9: Demo folder, layout check, README

**Files:**
- Create: `test/fixtures/demo/home/projects/grok-routines/README.md`, `daily/news-digest.md`, `daily/market-open.md`, `weekly/recap.md`
- Modify: `test/main/startDemo.test.ts`, `test/layout/stub-preload.cjs`, `test/layout/v4.layout.mjs` (or a new `folderFiles.layout.mjs`), `README.md`

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `prepareDemo` copies grok-routines but does **not** add it (`addedFolders` stays `[home/projects/docs-site]`).
  - The stub preload takes `?choose=1` to open the dialog with 40 files.
- The README gets a short "Adding a folder of plain Markdown" paragraph in the user section. No new GIF (builder's call: the PR says so).

- [ ] **Step 1: Write the failing tests**
  - In `startDemo.test.ts`: `the demo has a grok-routines folder that is not added yet`.
  - Layout check **`[PICK-02] the dialog list scrolls inside the dialog and the buttons stay visible`**:
    - At a 760 × 440 window with 40 files, the dialog's bottom ≤ the window height.
    - The Add folder button is inside the viewport.
    - `.plist` has `scrollHeight > clientHeight`.
- [ ] **Step 2:** Run `npx vitest run test/main/startDemo.test.ts && npm run check:layout`. Expected: the new checks FAIL.
- [ ] **Step 3:** Add the fixture, the stub, any CSS fix the check needs, and the README text.
- [ ] **Step 4:** Run `npm test && npx tsc --noEmit && npm run lint && npm run check:layout`. Expected: all PASS.
- [ ] **Step 5:** Commit with `feat: demo Grok folder, dialog layout check and README`.

---

## After the tasks

- **Final whole-branch review** (`superpowers:requesting-code-review`).
- **Verify (CLAUDE.md step 7)** on a temporary home with `npm run start:demo`, plus the smoke checks.
  - Add `projects/grok-routines`. README is unticked, and Add folder brings in 3 specs labelled Markdown.
  - Drop a new `.md` in. The banner appears, and Review and Skip both work.
  - Right-click → Choose Files…, untick a routine. It moves to Deleted with the note.
  - Remove and re-add the folder.
- **PR:** base `docs/v4` while PR #20 is open (retarget to `main` after it merges). Follow the PR template. "For you to check" includes PICK-18 on the owner's real Grok folder.
