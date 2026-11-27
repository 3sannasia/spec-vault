# Spec Vault v1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A read-only Mac app that watches Claude Code, Cursor and Codex spec files, saves every change as a version in a local git vault, and shows specs and their history with a splash screen, a home page with unread dots, and a document viewer with Copy.

**Architecture:** Electron main process owns everything that touches disk: discovery of spec files, extraction, secret masking, a git vault (`isomorphic-git`) and a chokidar-based sync engine. A Preact renderer talks to it only through a narrow `contextBridge` API. Read state (unread dots) and settings live in Electron's `userData` folder, outside the vault's history.

**Tech Stack:** Electron + TypeScript, Electron Forge (Vite plugin), Preact, Vite, isomorphic-git, chokidar v4, Vitest (+ jsdom, @testing-library/preact), @fontsource fonts (bundled, no network).

**Spec:** `docs/superpowers/specs/2026-11-24-spec-vault-v1-design.md`

## Global Constraints

- Mac only, Apple Silicon and Intel (universal build). Electron shell, TypeScript.
- The app never modifies, moves or deletes a file in a tool's folder. It writes only to the vault and to `userData`.
- Vault: `~/SpecVault`, a plain folder that is a git repo via `isomorphic-git`. Never call a system `git`.
- No network use except the update check against GitHub Releases. Fonts are bundled (`@fontsource/*`), never loaded from Google's CDN. Renderer CSP: `default-src 'self'`.
- Secrets are masked **before** saving. Placeholders are `${NAME}` named after the setting (for example `${GITHUB_TOKEN}`). For `settings.json` only the `hooks` section is stored.
- The renderer has `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and uses only the `window.specVault` API.
- Folder access prompts happen only when the user clicks "Add folder", never during background scanning.
- No real token, key or personal path is ever committed, including tests. Fake tokens are built at runtime in tests (for example `'ghp_' + 'FAKE'.repeat(9)`), never written as literals.
- v1 has no editing, no Restore, no MCP configs, no GitHub push, no menu bar icon, no Grok Bot / Claude Duet.
- Visual reference: `docs/design/v1/index.html` (mockup). Palette tokens: `--bg:#f0eee6; --paper:#fdfcf8; --line:#ddd9cc; --text:#2b2a27; --muted:#7a776d; --accent:#d97757; --accent-dark:#c0613f; --accent-soft:#f6e2d8; --accent-ink:#8f3f22; --add:#dce8c8; --del:#f5d6cc`. Serif: Newsreader. Where the mockup and the spec differ, follow the spec.
- Dev/test overrides: `SPEC_VAULT_DIR` (vault folder) and `SPEC_VAULT_HOME` (base for user-level tool folders). Both default to the real locations.

## Review Focus

1. **A burst of saves** (an editor writing a file several times in 200 ms, or many files changing at once) must produce one version per settled change and never a git lock or index error. Pinned in Task 5 (serialized writes) and Task 7 (debounce).
2. **A half-written or invalid file** (a `settings.json` caught mid-save, a file deleted between event and read, a permission-denied file) must be skipped without crashing and without saving a broken version; the next event retries. Pinned in Task 3 and Task 7.
3. **A large `~/.claude`** (thousands of files under `projects/`, `todos/`, etc.) must not be scanned or watched; only the spec paths are. Pinned in Task 2 (`isRelevantPath`) and Task 7.
4. **Symlinks** (a skill folder symlinked into another tool, or a symlink loop) must give one spec per resolved file and must not hang. Pinned in Task 2.
5. **`~/SpecVault` already exists and is not a vault, or an added folder is unreachable** must not be overwritten or have its specs marked "source removed"; the user sees a plain message. Pinned in Task 5 and Task 7.

---

## File Structure

```
package.json, forge.config.ts, tsconfig.json, vitest.config.ts
vite.main.config.ts, vite.preload.config.ts, vite.renderer.config.ts
index.html                         renderer entry (Forge Vite template location)
src/shared/types.ts                types shared by main, preload, renderer
src/main/index.ts                  app lifecycle, window, menu
src/main/ipc.ts                    IPC handlers backing the API
src/main/settings.ts               added folders, persisted in userData
src/main/update.ts                 manual GitHub Releases check
src/main/sources/toolPaths.ts      which files are specs, per tool
src/main/sources/discover.ts       find spec files under roots
src/main/sources/extract.ts        file -> stored content
src/main/mask/mask.ts              secret masking
src/main/vault/vault.ts            isomorphic-git vault
src/main/state/readState.ts        unread tracking
src/main/sync/syncEngine.ts        scan + watch + save
src/preload/index.ts               contextBridge API
src/renderer/main.tsx, App.tsx, styles.css
src/renderer/components/{Splash,Sidebar,Home,Viewer,HistoryPanel,StatusBanner}.tsx
src/renderer/lib/{relativeTime,diff,groupByDay}.ts
test/helpers/tmp.ts, test/main/*.test.ts, test/renderer/*.test.ts(x)
.github/workflows/{test,release}.yml
README.md
```

---

### Task 1: Scaffold the Electron Forge + Vite + Preact app

**Files:**
- Create: everything the Forge `vite-typescript` template generates, at the repo root (keep `README.md` and `docs/design/v1/`)
- Create: `vitest.config.ts`, `test/helpers/tmp.ts`, `test/smoke.test.ts`
- Modify: `package.json`, `tsconfig.json`, `vite.renderer.config.ts`, `.gitignore`

**Interfaces:**
- Produces: `npm test` (Vitest), `npm start` (dev app), `npm run make` (Forge make); `makeTmpDir(): Promise<string>` and `writeAt(base: string, rel: string, content: string): Promise<string>` (returns absolute path, creates parent dirs) in `test/helpers/tmp.ts`.

- [ ] **Step 1: Check Forge's Vite support today.** Read the Electron Forge docs page for the Vite plugin and the `vite-typescript` template. Record in the commit message whether it is still marked experimental. If it is broken for current Electron (template fails to start), use the `webpack-typescript` template instead and build the renderer with Vite separately; the rest of the plan does not change except the config file names.
- [ ] **Step 2: Generate the template** in a temp dir with `npx create-electron-app@latest spec-vault --template=vite-typescript` and copy its files into the repo root without overwriting `README.md` or `docs/design/v1/`.
- [ ] **Step 3: Add dependencies.** Runtime: `preact`, `isomorphic-git`, `chokidar@^4`, `@fontsource/newsreader`, `@fontsource/great-vibes`. Dev: `vitest`, `jsdom`, `@testing-library/preact`, `@preact/preset-vite`, `@electron-forge/maker-dmg`, `@electron-forge/publisher-github`. Add `@preact/preset-vite` to `vite.renderer.config.ts`; set `"jsx": "react-jsx", "jsxImportSource": "preact"` in `tsconfig.json`.
- [ ] **Step 4: Write the smoke test** `test/smoke.test.ts`: `expect(1 + 1).toBe(2)` plus a test that `writeAt(await makeTmpDir(), 'a/b.txt', 'x')` creates a readable file containing `'x'`.
- [ ] **Step 5: Run** `npm test`. Expected: 2 passed.
- [ ] **Step 6: Run** `npm start`. Expected: an Electron window opens with the template page. Confirm the window's `webPreferences` are `contextIsolation: true, nodeIntegration: false, sandbox: true`.
- [ ] **Step 7: Commit** `chore: scaffold Electron Forge + Vite + Preact app`.

---

### Task 2: Spec types, tool path rules and discovery

**Files:**
- Create: `src/shared/types.ts`, `src/main/sources/toolPaths.ts`, `src/main/sources/discover.ts`
- Test: `test/main/discover.test.ts`

**Interfaces:**
- Produces (`src/shared/types.ts`):
  ```ts
  export type ToolName = 'Claude Code' | 'Cursor' | 'Codex';
  export type SpecType = 'workflow' | 'instruction' | 'subagent' | 'hooks';
  export type SpecFormat = 'markdown' | 'toml' | 'json';
  export interface Root { path: string; scope: 'user' | 'project'; userAdded: boolean }
  export interface FoundSpec {
    id: string;            // sha256(resolvedPath) hex, first 16 chars
    sourcePath: string;    // path as found under the root
    resolvedPath: string;  // fs.realpath
    rootPath: string;
    tool: ToolName; type: SpecType; format: SpecFormat;
    name: string; hooksOnly: boolean;
  }
  ```
- Produces (`toolPaths.ts`): `RULES: SourceRule[]` where `SourceRule = { tool; type; format; pattern: string; scope: 'user' | 'project' | 'both'; hooksOnly?: boolean }`, `pattern` relative to the root, `*` matches exactly one path segment. `isRelevantPath(root: Root, absPath: string): boolean` is true when `absPath` matches a rule or is an ancestor directory of a rule's pattern. `specName(rule, absPath, root): string`.
- Produces (`discover.ts`): `discover(roots: Root[]): Promise<{ specs: FoundSpec[]; unreachable: string[] }>`.

Rules (copy exactly; user roots use `SPEC_VAULT_HOME ?? os.homedir()` as their path):

| tool | type | format | pattern | scope |
|---|---|---|---|---|
| Claude Code | workflow | markdown | `.claude/skills/*/SKILL.md` | both |
| Claude Code | workflow | markdown | `.claude/commands/*.md` | both |
| Claude Code | subagent | markdown | `.claude/agents/*.md` | both |
| Claude Code | instruction | markdown | `.claude/CLAUDE.md` | both |
| Claude Code | instruction | markdown | `CLAUDE.md` | project |
| Claude Code | hooks | json | `.claude/settings.json` (hooksOnly) | both |
| Cursor | workflow | markdown | `.cursor/skills/*/SKILL.md` | both |
| Cursor | workflow | markdown | `.cursor/commands/*.md` (unverified path, see spec) | both |
| Cursor | subagent | markdown | `.cursor/agents/*.md` | both |
| Cursor | instruction | markdown | `.cursor/rules/*.mdc` | both |
| Cursor | hooks | json | `.cursor/hooks.json` (hooksOnly) | both |
| Codex | workflow | markdown | `.agents/skills/*/SKILL.md` | both |
| Codex | subagent | toml | `.codex/agents/*.toml` | both |
| Codex | instruction | markdown | `.codex/AGENTS.md` | user |
| Codex | instruction | markdown | `AGENTS.md` | project |
| Codex | hooks | json | `.codex/hooks.json` (hooksOnly) | both |

Names: `SKILL.md` → its parent folder name; `CLAUDE.md` / `AGENTS.md` → `"CLAUDE.md (~)"` for user roots or `"CLAUDE.md (<project folder name>)"`; hooks → `"Hooks (~)"` or `"Hooks (<project folder name>)"`; everything else → file name without extension.

- [ ] **Step 1: Write failing tests** in `test/main/discover.test.ts` using a tmp home:
  - `finds one spec per rule`: create one file for each user-scope rule; `discover([{path: home, scope:'user', userAdded:false}])` returns 14 specs (all 16 rules except the two project-only ones) with the table's tool/type/format.
  - `names skills by folder`: `.claude/skills/review-pr/SKILL.md` → `name === 'review-pr'`, `type === 'workflow'`.
  - `ignores unrelated files`: files at `.claude/projects/x/y.jsonl`, `.claude/skills/a/notes.md`, `.cursor/rules/sub/deep.mdc` are not returned.
  - `isRelevantPath prunes big folders`: `isRelevantPath(root, home+'/.claude/projects')` is `false`; `.../.claude/skills` and `.../.claude/skills/a` are `true`.
  - `tracks a symlinked file once`: `.cursor/skills/s` is a symlink to `.claude/skills/s`; result has one spec for that resolved path (the first rule in table order wins, so tool is `Claude Code`).
  - `survives a symlink loop`: `.claude/skills/loop` → symlink to `.claude/skills`; `discover` resolves within 2 s and returns the other specs.
  - `reports unreachable added folders`: a `userAdded` root that does not exist is listed in `unreachable`; a missing user-level tool folder (no `.cursor`) is **not** listed.
  - `project scope`: a project root with `CLAUDE.md` and `AGENTS.md` at its top level returns them with names `"CLAUDE.md (<folder>)"` and `"AGENTS.md (<folder>)"`.
- [ ] **Step 2: Run** `npx vitest run test/main/discover.test.ts`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** `toolPaths.ts` and `discover.ts`. Walk each rule's pattern segment by segment with `fs.readdir` (no glob library); dedupe by `resolvedPath` via a `Map`, first match wins; catch per-file errors (`ENOENT`, `EACCES`, `ELOOP`) and skip.
- [ ] **Step 4: Run** the test file. Expected: PASS.
- [ ] **Step 5: Commit** `feat: discover spec files across Claude Code, Cursor and Codex`.

---

### Task 3: Extract stored content from a spec file

**Files:**
- Create: `src/main/sources/extract.ts`
- Test: `test/main/extract.test.ts`

**Interfaces:**
- Consumes: `FoundSpec` (Task 2).
- Produces: `extract(spec: FoundSpec): Promise<ExtractResult>` where `ExtractResult = { kind: 'ok'; content: string } | { kind: 'absent' } | { kind: 'unreadable'; reason: string }`.
  - `absent`: the file is gone (`ENOENT`), or a hooksOnly file has no `hooks` key.
  - `unreadable`: invalid JSON, permission denied, or other read error (try again on the next event; never saved).
  - hooksOnly content is `JSON.stringify({ hooks: parsed.hooks }, null, 2) + '\n'`. Other files are stored as read, with `\r\n` normalized to `\n`.

- [ ] **Step 1: Write failing tests:**
  - `stores only the hooks section of settings.json`: input `{"model":"x","env":{"A":"1"},"hooks":{"PostToolUse":[]}}` → content equals `'{\n  "hooks": {\n    "PostToolUse": []\n  }\n}\n'`.
  - `no hooks key is absent`: `{"model":"x"}` → `{kind:'absent'}`.
  - `half-written JSON is unreadable, not absent`: `{"hooks": {` → `kind === 'unreadable'`.
  - `deleted file is absent`.
  - `markdown is kept as-is with LF line endings`: `'a\r\nb'` → `'a\nb'`.
- [ ] **Step 2: Run** `npx vitest run test/main/extract.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `extract`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: extract stored spec content, hooks section only for settings`.

---

### Task 4: Mask secrets

**Files:**
- Create: `src/main/mask/mask.ts`
- Test: `test/main/mask.test.ts`

**Interfaces:**
- Produces: `mask(content: string, format: SpecFormat): { content: string; masked: boolean }`.

Rules, applied in this order; a value that is already a placeholder (`${...}`) or an env reference (`$VAR`) is left alone:
1. **Secret-looking keys.** A key that **ends with** one of these, case-insensitive: `/(token|secret|password|passwd|api[_-]?key|access[_-]?key|private[_-]?key|authorization|auth|bearer|credentials?)$/i`, with a string value. Ending-with keeps `author` and `max_tokens` unmasked. JSON: walk the parsed object and re-serialize with 2-space indent. TOML/markdown: line regex for `key = "value"`, `key: value`, `KEY=value`. The placeholder is the key upper-cased with non-alphanumerics turned into `_` (`apiKey` → `${API_KEY}`; `GITHUB_TOKEN` → `${GITHUB_TOKEN}`; camelCase splits on case change).
2. **Command arguments.** `--token=X`, `--token X`, `--api-key X`, `--password X`, and `Authorization: Bearer X` / `Authorization: Basic X` inside strings → the value becomes `${TOKEN}`, `${API_KEY}`, `${PASSWORD}`, `${AUTHORIZATION}`.
3. **Known token formats in free text:**

| pattern | placeholder |
|---|---|
| `sk-ant-[A-Za-z0-9_-]{20,}` | `${ANTHROPIC_API_KEY}` |
| `sk-(proj-)?[A-Za-z0-9_-]{20,}` | `${OPENAI_API_KEY}` |
| `gh[pousr]_[A-Za-z0-9]{36,}` and `github_pat_[A-Za-z0-9_]{22,}` | `${GITHUB_TOKEN}` |
| `xox[abprs]-[A-Za-z0-9-]{10,}` | `${SLACK_TOKEN}` |
| `AKIA[0-9A-Z]{16}` | `${AWS_ACCESS_KEY_ID}` |
| `AIza[0-9A-Za-z_-]{35}` | `${GOOGLE_API_KEY}` |
| `xai-[A-Za-z0-9]{20,}` | `${XAI_API_KEY}` |
| `-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----` | `${PRIVATE_KEY}` |

Check `sk-ant-` before `sk-`.

- [ ] **Step 1: Write failing tests** (build every fake token at runtime, for example `const gh = 'ghp_' + 'FAKE'.repeat(9)`):
  - `masks a token key in JSON hooks`: `{"hooks":{"env":{"GITHUB_TOKEN":gh}}}` → contains `"${GITHUB_TOKEN}"`, does not contain `gh`, `masked === true`.
  - `masks a command argument`: `"command": "deploy --token " + gh` → `deploy --token ${TOKEN}`.
  - `masks a bearer header`: `curl -H "Authorization: Bearer abc123def456"` → `Authorization: Bearer ${AUTHORIZATION}`.
  - `masks a pasted key in markdown`: `'Use key sk-ant-' + 'x'.repeat(30) + ' here'` → `'Use key ${ANTHROPIC_API_KEY} here'`.
  - `masks a TOML key`: `api_key = "abcdef123456"` → `api_key = "${API_KEY}"`.
  - `leaves placeholders and env refs alone`: `"token": "${GITHUB_TOKEN}"` and `--token $GH_TOKEN` are unchanged and `masked === false`.
  - `leaves ordinary prose alone`: `'The password field must be validated.'` is unchanged and `masked === false`.
  - `leaves look-alike keys alone`: frontmatter `author: Jane` and JSON `"max_tokens": "4096"` are unchanged.
  - `is stable`: `mask(mask(x).content)` equals `mask(x).content`.
  - `two different secrets mask to the same text`: masking the same file with `gh` and with `'ghp_' + 'ZZZZ'.repeat(9)` gives identical content (so a changed secret makes no new version).
- [ ] **Step 2: Run** `npx vitest run test/main/mask.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `mask`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: mask secrets before anything is saved`.

---

### Task 5: Git vault

**Files:**
- Create: `src/main/vault/vault.ts`
- Test: `test/main/vault.test.ts`

**Interfaces:**
- Consumes: `FoundSpec` (Task 2).
- Produces (also add `StoredSpec` and `VersionInfo` to `src/shared/types.ts`):
  ```ts
  export interface StoredSpec {
    id: string; name: string; type: SpecType; tool: ToolName; format: SpecFormat;
    sourcePath: string; resolvedPath: string; rootPath: string;
    sourceRemoved: boolean; secretsHidden: boolean;
    updatedAt: string;     // ISO time of the latest version
    contentHash: string;   // sha256 hex of the stored content
  }
  export interface VersionInfo { oid: string; label: string; at: string }
  export class VaultConflictError extends Error {}
  export class Vault {
    static open(dir: string): Promise<Vault>;
    readonly isNew: boolean;
    save(input: { spec: FoundSpec; content: string; secretsHidden: boolean; at: Date }): Promise<string | null>;
    setSourceRemoved(id: string, removed: boolean, at: Date): Promise<void>;
    listSpecs(): Promise<StoredSpec[]>;
    listVersions(id: string): Promise<VersionInfo[]>;   // newest first
    readVersion(id: string, oid: string): Promise<string>;
  }
  ```

Layout inside the vault: `.specvault` (marker file, contents `spec-vault 1\n`), `README.md` (one paragraph: what this folder is, do not edit), `specs/<id>/spec.<md|toml|json>`, `specs/<id>/meta.json` (a `StoredSpec`, 2-space JSON). Format to extension: markdown → `md`, toml → `toml`, json → `json`.

Commits: author `Spec Vault <spec-vault@localhost>`, branch `main`. The message's first line is the label: `Added from <tool>` for the first version, `Updated in <tool>` after that, `Source removed` / `Source restored` for `setSourceRemoved`. Second paragraph: `spec: <id>`.

Behavior:
- `open`: if `dir` does not exist or is empty, create it, `git.init` with `defaultBranch: 'main'`, write the marker and README, commit `Create vault`, `isNew = true`. If it exists with a `.specvault` marker, open it, `isNew = false`. Otherwise throw `VaultConflictError` and write nothing.
- `save`: returns `null` and writes nothing if the content hash equals the stored `contentHash`; otherwise writes `spec.*` and `meta.json`, commits, returns the commit oid. If the spec was `sourceRemoved`, it becomes `false` in the same commit.
- `listVersions`: `git.log({ fs, dir, filepath: 'specs/<id>/spec.<ext>' })`, so meta-only commits are not versions.
- All writes go through one private promise queue, so concurrent calls never overlap.

- [ ] **Step 1: Write failing tests:**
  - `creates a vault in an empty folder`: `isNew === true`, `.specvault` exists, `git.log` has one commit `Create vault`.
  - `refuses a folder that is not a vault`: a dir containing `notes.txt` → `Vault.open` rejects with `VaultConflictError`, and the dir still has only `notes.txt`.
  - `reopens an existing vault`: second `open` → `isNew === false`.
  - `first save is a version labeled Added from`: label `'Added from Claude Code'`, `listVersions` length 1.
  - `unchanged content makes no version`: saving the same content again returns `null`.
  - `changed content makes a new version`: label `'Updated in Claude Code'`, `listVersions` newest first, `readVersion` of each returns that version's content.
  - `source removed is not a version`: `setSourceRemoved(id, true)` → `listSpecs()[0].sourceRemoved === true`, `listVersions` length unchanged.
  - `concurrent saves are serialized`: 20 `save` calls for 20 specs via `Promise.all` all resolve; `listSpecs` has 20 entries; `git.log` has 21 commits.
- [ ] **Step 2: Run** `npx vitest run test/main/vault.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `Vault` with `isomorphic-git` and `node:fs`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: local git vault with one commit per version`.

---

### Task 6: Read state (unread dots)

**Files:**
- Create: `src/main/state/readState.ts`
- Test: `test/main/readState.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export class ReadState {
    static load(file: string): Promise<ReadState>;   // missing or corrupt file -> empty state
    isUnread(id: string, contentHash: string): boolean; // true when no entry or entry !== contentHash
    markSeen(id: string, contentHash: string): Promise<void>;
    markAllSeen(entries: { id: string; contentHash: string }[]): Promise<void>;
  }
  ```
  The file is `userData/read-state.json`, shaped `{ "seen": { "<id>": "<contentHash>" } }`, written atomically (write to a temp file, then rename).

- [ ] **Step 1: Write failing tests:**
  - `a spec never seen is unread`.
  - `markSeen clears the dot until the content changes`: after `markSeen('a','h1')`, `isUnread('a','h1') === false` and `isUnread('a','h2') === true`.
  - `persists across load`.
  - `a corrupt file loads as empty`: file contents `{"seen":` → `load` resolves and `isUnread` is `true`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: per-spec read state for unread dots`.

---

### Task 7: Sync engine

**Files:**
- Create: `src/main/sync/syncEngine.ts`
- Test: `test/main/syncEngine.test.ts`

**Interfaces:**
- Consumes: `discover`, `isRelevantPath`, `RULES` (Task 2), `extract` (Task 3), `mask` (Task 4), `Vault` (Task 5), `ReadState` (Task 6).
- Produces (add `SyncStatus` to `src/shared/types.ts`):
  ```ts
  export interface SyncStatus {
    state: 'starting' | 'watching' | 'error';
    problems: string[];      // plain sentences shown in the UI banner
    lastSavedAt: string | null;
  }
  export class SyncEngine extends EventEmitter {   // events: 'specs-changed' (ids: string[]), 'status' (SyncStatus)
    constructor(opts: { vault: Vault; readState: ReadState; roots: Root[]; debounceMs?: number; now?: () => Date });
    start(): Promise<void>;          // initial scan, then watching; resolves after the scan
    addRoot(root: Root): Promise<void>;
    stop(): Promise<void>;
    status(): SyncStatus;
  }
  ```
  `debounceMs` defaults to `500`.

Behavior:
- **Initial scan:** `discover(roots)`; for each spec, `extract` → `mask` → `vault.save`. `ok` saves; `absent` marks a tracked spec source-removed; `unreadable` skips it and adds no version. Then any stored spec whose `resolvedPath` was not found **and whose `rootPath` is reachable** gets `setSourceRemoved(true)`. Specs under an unreachable added folder are left as they are, and the problem `Can't reach <path>. Versions saved so far are kept.` is added.
- **First run:** if `vault.isNew`, after the initial scan call `readState.markAllSeen` for every stored spec, so nothing starts with a dot. After that, a new spec has no read entry, so it shows a dot.
- **Watching:** one `chokidar.watch` over the existing root folders with `ignoreInitial: true`, `followSymlinks: true`, `depth: 4`, and `ignored: (p) => !isRelevantPath(rootFor(p), p)`. Missing user-level tool folders are not watched (they are picked up on next launch). On `add`/`change`/`unlink`, debounce per path, then process that path like the scan does. A watcher `error` sets `state: 'error'` with the problem `Spec Vault stopped watching for changes: <message>. Restart the app to resume.`
- Emit `specs-changed` with the ids that got a new version or a changed removed flag; emit `status` on every status change.

- [ ] **Step 1: Write failing tests** (tmp home, tmp vault, `debounceMs: 50`; wait with a polling helper `waitFor(fn, 3000)`):
  - `first scan saves version 1 and marks everything seen`: two skills → 2 specs, each with 1 version, `readState.isUnread(...) === false`.
  - `an edit while running makes a new version`: change a skill's text → `listVersions` length 2, label `'Updated in Claude Code'`, `specs-changed` emitted with that id, and the spec is unread.
  - `a burst of writes makes one version`: write the same file 5 times 10 ms apart → exactly 1 new version, with the last content.
  - `a new skill appears unread`.
  - `half-written settings.json makes no version`: write `{"hooks": {` → no new version and no crash; then write valid JSON → 1 new version.
  - `a changed secret makes no new version`: change only the `GITHUB_TOKEN` value in a hooks file → version count unchanged.
  - `deleting a source keeps history`: delete a skill → `sourceRemoved === true`, versions unchanged.
  - `changes made while closed are caught on launch`: stop, edit a file, start a new engine on the same vault → one new version.
  - `an unreachable added folder is not marked removed`: save specs from an added folder, delete that folder, restart → its specs keep `sourceRemoved === false`, and `status().problems` has one entry starting with `Can't reach`.
  - `ignores noise in ~/.claude`: create 2,000 files under `.claude/projects/` → initial scan completes in under 2 s and no specs come from there.
- [ ] **Step 2: Run** `npx vitest run test/main/syncEngine.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `SyncEngine`.
- [ ] **Step 4: Run.** Expected: PASS. Then run `npm test`. Expected: all suites pass.
- [ ] **Step 5: Commit** `feat: background sync engine with debounce and catch-up scan`.

---

### Task 8: Main process, IPC bridge, settings and update check

**Files:**
- Create: `src/main/ipc.ts`, `src/main/settings.ts`, `src/main/update.ts`
- Modify: `src/main/index.ts` (template's `main.ts` moved here; update `forge.config.ts` and `vite.main.config.ts` entry paths), `src/preload/index.ts`
- Add to: `src/shared/types.ts`
- Test: `test/main/update.test.ts`, `test/main/ipc.test.ts`

**Interfaces:**
- Consumes: `Vault`, `ReadState`, `SyncEngine`.
- Produces (in `src/shared/types.ts`; this is the only surface the renderer uses):
  ```ts
  export interface SpecSummary extends StoredSpec { unread: boolean }
  export type AddFolderResult = { added: true; path: string } | { added: false };
  export type UpdateInfo = { state: 'current' } | { state: 'available'; version: string; url: string } | { state: 'failed' };
  export interface SpecVaultApi {
    whenReady(): Promise<{ vaultError: string | null }>;  // resolves after the initial scan
    listSpecs(): Promise<SpecSummary[]>;
    listVersions(id: string): Promise<VersionInfo[]>;
    readVersion(id: string, oid: string): Promise<string>;
    markOpened(id: string): Promise<void>;
    copyText(text: string): Promise<void>;
    addFolder(): Promise<AddFolderResult>;
    getStatus(): Promise<SyncStatus>;
    getOpenAtLogin(): Promise<boolean>;
    setOpenAtLogin(on: boolean): Promise<void>;
    checkForUpdate(): Promise<UpdateInfo>;
    openReleasePage(url: string): Promise<void>;   // only opens https://github.com/3sannasia/spec-vault/releases/...
    onSpecsChanged(cb: () => void): () => void;
    onStatus(cb: (s: SyncStatus) => void): () => void;
  }
  declare global { interface Window { specVault: SpecVaultApi } }
  ```
- `update.ts`: `isNewer(tag: string, current: string): boolean` (strips a leading `v`, compares numeric `major.minor.patch`); `checkForUpdate(current: string, fetchFn = fetch): Promise<UpdateInfo>` calls `https://api.github.com/repos/3sannasia/spec-vault/releases/latest` and returns `failed` on any non-200 (including 404 while the repo is private).
- `ipc.ts`: `registerIpc(deps: { vault: Vault; readState: ReadState; engine: SyncEngine; settings: Settings; ready: Promise<{vaultError: string|null}> }): void`, with channels named `spec-vault:<method>`. Also export `toSummaries(specs: StoredSpec[], rs: ReadState): SpecSummary[]` so it can be tested without Electron.
- `settings.ts`: `Settings.load(file)` with `addedFolders: string[]` and `addFolder(path): Promise<void>` (dedupes), stored at `userData/settings.json`.

Main process behavior (`index.ts`):
- Vault dir `process.env.SPEC_VAULT_DIR ?? ~/SpecVault`. On `VaultConflictError`, `whenReady` resolves with `vaultError: "A folder named SpecVault already exists in your home folder and isn't a Spec Vault. Rename or move it, then reopen Spec Vault."` and the engine does not start.
- Roots: the user root (`SPEC_VAULT_HOME ?? homedir`, `scope: 'user'`) plus each added folder (`scope: 'project'`, `userAdded: true`).
- `addFolder` opens `dialog.showOpenDialog({ properties: ['openDirectory'] })`, reads the folder once right away (so any macOS prompt appears now, while the user is there), saves it, then calls `engine.addRoot`.
- Closing the window hides it; the app keeps syncing. `activate` re-shows it. Cmd+Q calls `engine.stop()` and then quits.
- App menu: standard macOS menu plus "Check for Updates…" (calls `checkForUpdate`, shows the result in a `dialog.showMessageBox` with an "Open download page" button) and an "Open at Login" checkbox item (`app.setLoginItemSettings({ openAtLogin })`).
- Renderer CSP meta tag in `index.html`: `default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:`.

- [ ] **Step 1: Write failing tests:**
  - `update.test.ts`: `isNewer('v1.2.0','1.1.9') === true`; `isNewer('1.0.0','1.0.0') === false`; `isNewer('v1.10.0','1.9.0') === true`; `checkForUpdate` with a fake fetch returning 404 → `{state:'failed'}`; with `{tag_name:'v2.0.0', html_url:'https://github.com/3sannasia/spec-vault/releases/tag/v2.0.0'}` and current `1.0.0` → `available`.
  - `ipc.test.ts`: `toSummaries` sets `unread` from `ReadState` and sorts by `updatedAt` newest first.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** `update.ts`, `settings.ts`, `ipc.ts`, the preload `contextBridge.exposeInMainWorld('specVault', api)` and `index.ts`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Manual check:** `SPEC_VAULT_DIR=/tmp/sv npm start`, then in DevTools run `await window.specVault.listSpecs()`. Expected: an array of your real specs; `/tmp/sv/specs` exists. Run `typeof require` in DevTools. Expected: `'undefined'`.
- [ ] **Step 6: Commit** `feat: main process wiring, IPC bridge and manual update check`.

---

### Task 9: Splash screen, app shell, sidebar and home page

**Files:**
- Create: `src/renderer/main.tsx`, `src/renderer/App.tsx`, `src/renderer/styles.css`, `src/renderer/components/Splash.tsx`, `src/renderer/components/Sidebar.tsx`, `src/renderer/components/Home.tsx`, `src/renderer/components/StatusBanner.tsx`, `src/renderer/lib/relativeTime.ts`
- Test: `test/renderer/relativeTime.test.ts`, `test/renderer/home.test.tsx`, `test/renderer/splash.test.tsx`

**Interfaces:**
- Consumes: `window.specVault` (Task 8), `SpecSummary`, `SyncStatus`.
- Produces: `relativeTime(iso: string, now: Date): string`; `App` route state `{ page: 'home' } | { page: 'spec'; id: string }` (Task 10 renders the `spec` page); `<Splash done={boolean} onFinished={() => void} />`; `<Sidebar specs route onNavigate />`; `<Home specs onOpen={(id) => void} />`; `TYPE_LABELS: Record<SpecType, string> = { workflow: 'Slash workflows', instruction: 'Instructions', subagent: 'Subagents', hooks: 'Hooks' }`.

Copy and behavior (from the spec):
- **Splash:** "Spec Vault" in `Great Vibes` (from `@fontsource/great-vibes`), black (`#000`), centered on `--bg`. SVG `<text>` drawn with a `stroke-dasharray`/`stroke-dashoffset` animation, then filled, about 1.5 s total. With `prefers-reduced-motion: reduce`, the text is shown filled with no animation. `onFinished` fires once the animation has ended **and** `done` is true (`done` = `whenReady()` resolved). The splash never waits longer than that.
- **Home:** one row per spec, sorted by `updatedAt` newest first: name, type label · tool, relative updated time, and an orange dot (`--accent`, 8 px) with `aria-label="Changed since you last opened it"` when `unread`. A `source removed` tag shows when `sourceRemoved`. Clicking a row navigates to `{ page:'spec', id }`. Empty state: `No specs found yet. Spec Vault looks in ~/.claude, ~/.cursor, ~/.codex and ~/.agents. Use "Add folder" to include a project.`
- **Sidebar:** "Spec Vault" brand, a "Home" entry, groups in `TYPE_LABELS` order (an empty group is hidden), the same dot on unread specs, and an "Add folder" button at the bottom.
- **Status banner:** shown above the content when `status.problems` is non-empty or `vaultError` is set; one line per problem.
- The app re-fetches `listSpecs()` on every `onSpecsChanged`.
- **relativeTime:** under 1 minute → `Just now`; under 60 minutes → `N minutes ago` (`1 minute ago`); same calendar day → `N hours ago` (`1 hour ago`); previous calendar day → `Yesterday`; same year → `Nov 3`; other years → `Nov 3, 2025`. Uses local time.

- [ ] **Step 1: Write failing tests:**
  - `relativeTime.test.ts`, with `now = new Date(2026, 10, 24, 15, 0)`: `-30s → 'Just now'`, `-1m → '1 minute ago'`, `-2h → '2 hours ago'`, `2026-11-23 23:00 → 'Yesterday'`, `2026-11-03 → 'Nov 3'`, `2025-11-03 → 'Nov 3, 2025'`.
  - `home.test.tsx` (jsdom): rows are in newest-first order; only the unread spec has an element with `aria-label="Changed since you last opened it"`; clicking a row calls `onOpen` with its id; an empty list shows text starting with `No specs found yet.`
  - `splash.test.tsx` (jsdom, fake timers): with `done=false`, `onFinished` is not called after 2 s; after re-rendering with `done=true`, it is called once.
- [ ] **Step 2: Run** `npx vitest run test/renderer`. Expected: FAIL.
- [ ] **Step 3: Implement** the components and `styles.css` (palette from Global Constraints; layout from `docs/design/v1/index.html`). Import the fonts in `main.tsx`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Manual check:** `npm start`. Expected: the cursive splash writes itself for about 1.5 s, then the home page lists your specs. Turn on System Settings → Accessibility → Display → Reduce motion and relaunch. Expected: the text appears with no animation.
- [ ] **Step 6: Commit** `feat: splash screen, home page with unread dots, sidebar`.

---

### Task 10: Spec viewer, version history and Copy

**Files:**
- Create: `src/renderer/components/Viewer.tsx`, `src/renderer/components/HistoryPanel.tsx`, `src/renderer/lib/diff.ts`, `src/renderer/lib/groupByDay.ts`
- Modify: `src/renderer/App.tsx`
- Test: `test/renderer/diff.test.ts`, `test/renderer/groupByDay.test.ts`, `test/renderer/viewer.test.tsx`

**Interfaces:**
- Consumes: `window.specVault.listVersions/readVersion/markOpened/copyText`, `relativeTime`.
- Produces: `diffLines(oldText: string, newText: string): { kind: 'same' | 'add' | 'del'; text: string }[]` (LCS line diff, as in the mockup's `diffLines`); `groupByDay(versions: VersionInfo[], now: Date): { day: string; versions: VersionInfo[] }[]` with day labels `Today`, `Yesterday`, or `Nov 3`; `<Viewer spec={SpecSummary} />`.

Behavior:
- Opening a spec calls `markOpened(id)`. While a spec is open and the window is focused, a new version of it is marked opened too, so no dot appears for something the user is looking at.
- The page shows the spec name as the title (Newsreader), a meta line `<type label> · <tool> · Updated <relativeTime>`, and a **Copy** button at the top right. The content is rendered as monospace pre-wrapped text (no markdown rendering in v1).
- If `secretsHidden`, a note under the meta line: `Secrets hidden. Spec Vault replaced values that look like keys or tokens with placeholders like ${GITHUB_TOKEN} before saving.`
- If `sourceRemoved`, a note: `The original file was removed. Its history is kept here.`
- The history panel on the right lists versions grouped by day; each shows its label and time. Selecting an older version shows a banner `Viewing an earlier version from <time>` with a **Back to current** button and a **Highlight changes** toggle. When on, the toggle shows `diffLines(selected, current)` with `--add`/`--del` backgrounds. **Copy** always copies the version being shown, without highlight marks.
- No Restore button and no "Lives at" line.
- After a copy, the button reads `Copied` for 1.5 s.

- [ ] **Step 1: Write failing tests:**
  - `diff.test.ts`: `diffLines('a\nb\nc', 'a\nc\nd')` → `[same a, del b, same c, add d]`; identical inputs → all `same`.
  - `groupByDay.test.ts`: three versions today, yesterday and Nov 3 → three groups labeled `Today`, `Yesterday` and `Nov 3`, newest first.
  - `viewer.test.tsx` (jsdom, with a mocked `window.specVault`): mounting calls `markOpened` with the id; clicking Copy calls `copyText` with the current content; selecting the older version and clicking Copy calls `copyText` with the older content; the secrets note shows only when `secretsHidden`; no element has the text `Restore`.
- [ ] **Step 2: Run** `npx vitest run test/renderer`. Expected: FAIL.
- [ ] **Step 3: Implement** the viewer, history panel and libs, and wire the `spec` route in `App.tsx`.
- [ ] **Step 4: Run** `npm test`. Expected: all suites pass.
- [ ] **Step 5: Manual check:** with the app running, edit a skill in `~/.claude/skills`. Expected within about 1 s: the home row moves to the top with a dot; opening it clears the dot; history shows two versions; Highlight changes marks your edit; Copy pastes the right text.
- [ ] **Step 6: Commit** `feat: spec viewer with version history, highlight changes and copy`.

---

### Task 11: Packaging, release workflow and README

**Files:**
- Modify: `forge.config.ts`, `package.json`, `README.md`
- Create: `.github/workflows/test.yml`, `.github/workflows/release.yml`, `LICENSE` (only once the owner picks one; leave a TODO line in README until then)

**Interfaces:**
- Consumes: the whole app.
- Produces: `npm run make -- --arch=universal --platform=darwin` → `out/make/*.dmg`; tag `v*` → draft GitHub Release with the DMG.

- [ ] **Step 1: Configure Forge:** `packagerConfig: { name: 'Spec Vault', appBundleId: 'io.github.3sannasia.specvault', icon: undefined }`, makers `@electron-forge/maker-dmg` and `@electron-forge/maker-zip` (darwin), publisher `@electron-forge/publisher-github` with `repository: { owner: '3sannasia', name: 'spec-vault' }, draft: true`. No `osxSign` or `osxNotarize`.
- [ ] **Step 2: Build** `npm run make -- --arch=universal --platform=darwin` on a Mac. Expected: a DMG in `out/make`.
- [ ] **Step 3: Check the signature:** `codesign -dv --verbose=2 "out/Spec Vault-darwin-universal/Spec Vault.app"`. Expected: `Signature=adhoc` and no "invalid signature" from `codesign --verify --deep --strict`. If it is invalid after the universal merge, add a Forge `postPackage` hook that runs `codesign --force --deep --sign - <app path>` and rebuild.
- [ ] **Step 4: Launch test on both chips:** install from the DMG on an Apple Silicon Mac and an Intel Mac (or Rosetta-free Intel VM), approve it in System Settings → Privacy & Security → Open Anyway. Expected: the splash, then the home page. Also check: add a project folder under `~/Documents`, quit, relaunch. Record whether macOS shows a folder access prompt at relaunch; if it does, note it in the README rather than working around it.
- [ ] **Step 5: Workflows:** `test.yml` runs `npm ci && npm test` on `ubuntu-latest` for pushes and PRs. `release.yml` runs on tags `v*` on `macos-latest`: `npm ci`, `npm test`, `npx electron-forge publish --arch=universal --platform=darwin` with `GITHUB_TOKEN`. Add a comment that macOS minutes cost more on a private repo and the owner may build locally until the repo is public.
- [ ] **Step 6: README:** what Spec Vault does (one paragraph), the folders it reads, where the vault lives, that it never changes tool folders, that masking is best effort, install steps for an unsigned app with the System Settings "Open Anyway" path and a plain sentence on why (no Apple Developer membership yet), how to check for updates, and `npm install / npm start / npm test` for developers.
- [ ] **Step 7: Commit** `build: universal unsigned DMG, release workflow and README`.

---

## Self-review notes

- Spec coverage: Goals → Tasks 2–10; Non-goals respected in Global Constraints; anti-goals → Tasks 4, 5, 7, 8 (read-only to tools, masking, no silent stop, no network beyond update check, prompts only on Add folder); Screens → Tasks 9–10; Distribution → Task 11; Open items (Cursor commands path, license, logo font) are marked where they land.
- The engine and IPC names match across tasks: `SyncEngine.start/addRoot/stop/status`, `Vault.save/setSourceRemoved/listSpecs/listVersions/readVersion`, `ReadState.isUnread/markSeen/markAllSeen`, `SpecVaultApi`.
