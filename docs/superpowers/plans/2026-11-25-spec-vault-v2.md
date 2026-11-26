# Spec Vault v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Back up every spec to a readable private GitHub library repo in automatic one-minute batches, discover Devin specs and whole skill folders, and show everything in a folder sidebar with a per-spec lock switch, all still read-only toward tool folders.

**Architecture:** v1's vault (`~/SpecVault`, one commit per version, commit messages end with `spec: <id>`) stays the source of truth. A second git repo, the *library*, in `userData/library/`, is rebuilt on every push: reset to the last fetched GitHub head, replay every vault version recorded since the last successful push (skipping locked specs), reconcile the current state (locks, moved and removed specs, README index), then push with `isomorphic-git`. Because the library's unpushed commits are always rebuilt from the vault, offline work is never lost and a lock always takes effect before the next push.

**Tech Stack:** Electron 45, TypeScript, React 19, Vite 8, Vitest 5, `isomorphic-git` (existing), `chokidar` (existing), new: `@octokit/auth-oauth-device`, `@octokit/rest`, `isbinaryfile`; dev: `git-http-mock-server` (isomorphic-git's own test server, for a fake GitHub remote). Node 26.

**Spec:** `docs/superpowers/specs/2026-11-25-spec-vault-v2-design.md` (approved 2026-11-25). Mockup: `docs/design/v2/` (visual reference only; read its README rules). v1 spec: `docs/superpowers/specs/2026-11-24-spec-vault-v1-design.md`.

## Global Constraints

- Never write, move or delete anything under a tool's folders or an added project folder. Writes go only to `~/SpecVault`, `app.getPath('userData')` and the connected GitHub repo.
- Network use: the v1 update check, GitHub sign-in and API calls, and fetch/push to the connected repo. Nothing else.
- No system `git`: all git work through `isomorphic-git`.
- Batch window: **60 seconds** after the first change since the last push.
- Skill folder files: skip any file **over 1 MB** (`1_048_576` bytes) or that `isbinaryfile` says is binary; list skipped files with reason `'too-large'` or `'binary'`.
- Library repo folder: `path.join(app.getPath('userData'), 'library')`. Marker file at its root: `.specvault-library`.
- Sign-in tokens never appear in the vault, the library, logs, error messages shown to the user, or crash reports. Stored only via Electron `safeStorage` (async API) in `userData/github-token.bin`.
- GitHub App client ID from build-time env `SPEC_VAULT_GITHUB_CLIENT_ID`, App slug from `SPEC_VAULT_GITHUB_APP_SLUG`. If the client ID is empty, hide device sign-in and offer only the pasted token.
- Never force-push. Refuse public repos at connect, and pause if the repo becomes public.
- One Mac per repo: the marker's `macId` must equal this Mac's `Settings.macId` before any push.
- No secret masking, scanning or warnings (owner's decision).
- Tool names, exactly: `'Claude Code' | 'Codex' | 'Cursor' | 'Devin'`. Library folder slugs: `claude-code`, `codex`, `cursor`, `devin`, `projects`, `no-longer-in-use`.
- Every behavior change updates the spec in the same PR (see `CLAUDE.md`).

## Review Focus

1. **A spec locked while its versions wait unpushed (offline):** those versions never reach GitHub. Test in Task 9 (`lock while offline drops waiting versions`).
2. **Two added project folders with the same folder name** (`~/a/my-app`, `~/b/my-app`): each gets its own library path (`projects/my-app/…` and `projects/my-app-2/…`), stable across pushes and after takeover. Test in Task 5 (`collision suffix is stable`).
3. **GitHub moves while a push is in flight** (outside commit lands between fetch and push): the push is rejected, Spec Vault refetches and rebuilds on top, never force-pushes. Test in Task 9 (`rejected push refetches and retries`).
4. **A skill folder with a large binary, a symlink loop or deep nesting:** no hang, no crash; large or binary files are listed as skipped, loops are not followed. Test in Task 2 (`skill folder edge cases`).
5. **Sign-in revoked or App uninstalled mid-session:** specs show ✗, the footer says "Sign in to GitHub again", waiting versions are kept and pushed after re-sign-in. Test in Task 9 (`auth failure keeps waiting versions`).

---

### Task 1: Devin discovery, shared files and library paths

**Files:**
- Modify: `src/shared/types.ts`, `src/main/sources/toolPaths.ts`, `src/main/sources/discover.ts`
- Test: `test/main/discover.test.ts`, `test/main/toolPaths.test.ts` (create)

**Interfaces:**
- Produces:
  - `ToolName = 'Claude Code' | 'Codex' | 'Cursor' | 'Devin'`
  - `SourceRule` gains `alsoUsedBy?: ToolName[]`, `skill?: true` (pattern ends in `/SKILL.md`), and `library: string`: the library path below the tool slug, using the same `*` segments as `pattern` (e.g. pattern `.config/devin/skills/*/SKILL.md` → library `skills/*/SKILL.md`).
  - `FoundSpec` and `StoredSpec` gain `alsoUsedBy: ToolName[]` and `libraryRel: string` (the library path below the tool slug with `*` filled in, e.g. `skills/review/SKILL.md`). `StoredSpec` fields are missing in v1 vaults; treat missing `alsoUsedBy` as `[]` and derive a missing `libraryRel` with `libraryRelForStored`.
  - `libraryRelFor(rule: SourceRule, root: Root, absPath: string): string` in `toolPaths.ts`.
  - `libraryRelForStored(meta: StoredSpec, userRootPath: string): string`: rebuilds the root from `meta.rootPath` (scope `'user'` when it equals `userRootPath`, else `'project'`), finds the rule for `meta.sourcePath`, and calls `libraryRelFor`; falls back to the source file's basename if no rule matches.

- [ ] **Step 1: Write failing tests**

In `test/main/toolPaths.test.ts`, for a user root `{ path: H, scope: 'user' }` and a project root `{ path: P, scope: 'project' }`, assert `ruleFor` + `libraryRelFor` + `alsoUsedBy` for each of these (path → tool, type, libraryRel, alsoUsedBy):

| Source (relative) | Scope | Tool | Type | libraryRel | alsoUsedBy |
|---|---|---|---|---|---|
| `.config/devin/skills/triage/SKILL.md` | user | Devin | workflow | `skills/triage/SKILL.md` | `[]` |
| `.devin/global_rules.md` | user | Devin | instruction | `global_rules.md` | `[]` |
| `.devin/rules/style.md` | both | Devin | instruction | `rules/style.md` | `[]` |
| `.codeium/windsurf/global_workflows/ship.md` | user | Devin | workflow | `workflows/ship.md` | `[]` |
| `.config/devin/config.json` | user | Devin | hooks (hooksOnly) | `hooks.json` | `[]` |
| `.devin/skills/x/SKILL.md`, `.windsurf/skills/x/SKILL.md` | project | Devin | workflow | `skills/x/SKILL.md` | `[]` |
| `.devin/workflows/w.md`, `.windsurf/workflows/w.md` | project | Devin | workflow | `workflows/w.md` | `[]` |
| `.windsurf/rules/r.md` | project | Devin | instruction | `rules/r.md` | `[]` |
| `.windsurfrules` | project | Devin | instruction | `.windsurfrules` | `[]` |
| `.windsurf/global_rules.md`, `.devin/global_rules.md` | project | Devin | instruction | `global_rules.md` | `[]` |
| `.devin/hooks.v1.json` | project | Devin | hooks (whole file, not hooksOnly) | `hooks.json` | `[]` |
| `.devin/config.json` | project | Devin | hooks (hooksOnly) | `hooks.json` | `[]` |
| `.agents/skills/deploy/SKILL.md` | both | Codex | workflow | `skills/deploy/SKILL.md` | `['Devin']` |
| `.claude/CLAUDE.md` | user | Claude Code | instruction | `CLAUDE.md` | `['Devin']` |
| `CLAUDE.md` | project | Claude Code | instruction | `CLAUDE.md` | `['Devin']` |
| `AGENTS.md` | project | Codex | instruction | `AGENTS.md` | `['Devin']` |
| `.claude/settings.json` | both | Claude Code | hooks | `hooks.json` | `[]` |
| `.claude/commands/review.md` | both | Claude Code | workflow | `commands/review.md` | `[]` |

Add to `discover.test.ts`: `discover` on a temp home with `.config/devin/skills/a/SKILL.md` and `.agents/skills/b/SKILL.md` returns both, with `tool` `'Devin'` and `'Codex'` and `alsoUsedBy` `[]` and `['Devin']`.

- [ ] **Step 2: Run and see them fail**

Run: `npx vitest run test/main/toolPaths.test.ts test/main/discover.test.ts --config config/vitest.config.mts`
Expected: FAIL (no Devin rules, `libraryRelFor` not exported).

- [ ] **Step 3: Implement**

Add the Devin rules to `RULES` (after Codex, so v1 rules keep matching first) and the `library`, `alsoUsedBy`, `skill` fields to every rule; when two rules map to the same `libraryRel` in one root (`.devin/global_rules.md` and `.windsurf/global_rules.md`), the first found wins, as v1's resolved-path dedupe already does. `libraryRelFor` fills `*` from the matched path segments. `foundSpec` in `discover.ts` sets `alsoUsedBy` and `libraryRel`. Devin's project `.devin/hooks.v1.json` is stored whole (format `json`, `hooksOnly` false).

- [ ] **Step 4: Run tests, all pass**

Run: `npm test` — Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/shared/types.ts src/main/sources test/main
git commit -m "feat: discover Devin specs, mark shared files, library paths"
```

### Task 2: Whole skill folders

**Files:**
- Modify: `src/shared/types.ts`, `src/main/sources/extract.ts`, `src/main/sources/toolPaths.ts`, `src/main/vault/vault.ts`, `src/main/sync/syncEngine.ts`, `package.json`
- Test: `test/main/extract.test.ts`, `test/main/vault.test.ts`, `test/main/syncEngine.test.ts`

**Interfaces:**
- Consumes: `SourceRule.skill` (Task 1).
- Produces:
  - `export interface SkippedFile { path: string; reason: 'binary' | 'too-large' }` (path is POSIX, relative to the skill folder).
  - `ExtractResult` ok variant becomes `{ kind: 'ok'; content: string; files: Record<string, string>; skipped: SkippedFile[] }`. `files` excludes `SKILL.md` and is `{}` for non-skills.
  - `StoredSpec` gains `files: string[]` (sorted relative paths) and `skipped: SkippedFile[]` (missing in v1 vaults → `[]`).
  - `Vault.save(input: { spec: FoundSpec; content: string; files?: Record<string, string>; skipped?: SkippedFile[]; at: Date })`. Files live at `specs/<id>/files/<relative path>`. `contentHash` = sha256 of `content`, then for each file in sorted order `\0<path>\0<content>`, then `\0skipped\0` + JSON of `skipped`. A file no longer present is deleted in the same commit.
  - `isRelevantPath` returns true for any path inside a skill folder (`<skills dir>/<name>/**`), and `matchSpec` maps such a path to its skill's `SKILL.md` spec.

- [ ] **Step 1: Write failing tests**

- `extract.test.ts` `skill folder files`: a skill with `SKILL.md`, `scripts/check.sh` (text), `templates/a.md`, `logo.png` (bytes `0x89 0x50 0x4e 0x47 0x00 …`) and `big.txt` (1,048,577 bytes) → `files` keys `['scripts/check.sh', 'templates/a.md']`, `skipped` `[{ path: 'big.txt', reason: 'too-large' }, { path: 'logo.png', reason: 'binary' }]` (sorted by path).
- `extract.test.ts` `skill folder edge cases`: a symlink loop (`loop -> .`) and 40 nested folders resolve within 2 s, the loop is not followed, nested text files are included.
- `vault.test.ts` `stores skill files and deletes removed ones`: save with `files {a.md: '1'}`, then `{b.md: '2'}` → second commit contains `specs/<id>/files/b.md` and no `files/a.md`; `meta.files` is `['b.md']`. Saving identical content and files again returns `null`.
- `vault.test.ts` `v1 meta without files reads as empty`: a meta.json without `files`/`skipped`/`alsoUsedBy`/`libraryRel` lists with `files: []`, `skipped: []`, `alsoUsedBy: []`.
- `syncEngine.test.ts` `editing a skill's supporting file saves a new version`: change `scripts/check.sh` under a watched skill → one new vault commit for that skill within the debounce.

- [ ] **Step 2: Run and see them fail** — Run: `npm test` — Expected: the new tests FAIL.

- [ ] **Step 3: Implement**

`npm install isbinaryfile`. In `extract`, for skill specs, walk `path.dirname(spec.resolvedPath)` with `fs.readdir({ withFileTypes: true })`, never following symlinked directories, checking size with `lstat` before reading and `isBinaryFile(buffer)` after. Normalize `\r\n` to `\n` in text files as v1 does for content. Update the vault and the sync engine to pass `files` and `skipped` through.

- [ ] **Step 4: Run tests, all pass** — Run: `npm test`.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json src test
git commit -m "feat: keep whole skill folders, skipping binary and large files"
```

### Task 3: Settings for locks, folders, Mac ID and GitHub

**Files:**
- Modify: `src/main/settings.ts`
- Test: `test/main/settings.test.ts`

**Interfaces:**
- Produces, on `Settings` (each setter writes the file before updating memory, like `addFolder`):
  - `readonly macId: string` (a `crypto.randomUUID()` created and saved on first load).
  - `lockedSpecs: string[]`; `setLocked(id: string, locked: boolean): Promise<void>`.
  - `closedFolders: string[] | null` (`null` = never set); `setFolderOpen(key: string, open: boolean): Promise<void>`.
  - `github: GithubSettings | null`; `setGithub(g: GithubSettings | null): Promise<void>`; `updateGithub(p: Partial<GithubSettings>): Promise<void>`.
  - `sidebarWidth: number` (default `260`); `setSidebarWidth(px: number): Promise<void>` (rounds and clamps to `200`–`420`).
  - `export interface GithubSettings { repo: string; cloneUrl: string; htmlUrl: string; auth: 'app' | 'token'; lastPushedVaultOid: string | null; lastPushedRemoteOid: string | null; lastPushAt: string | null }`
- Folder keys (used by Task 11): `tool:<ToolName>`, `type:<ToolName>/<SpecType>`, `projects`, `project:<rootPath>`, `removed`. Default when `closedFolders` is `null`: `['removed']`.

- [ ] **Step 1: Write failing tests** — `macId persists across loads`, `setLocked adds and removes once`, `setFolderOpen records closed keys`, `closedFolders is null until first set`, `github round-trips and clears`, `sidebarWidth defaults to 260 and clamps to 200–420`, `v1 settings file loads with defaults` (`{"addedFolders":["/p"]}` → `lockedSpecs []`, `closedFolders null`, `github null`, a new `macId`).
- [ ] **Step 2: Run and see them fail** — Run: `npx vitest run test/main/settings.test.ts --config config/vitest.config.mts`.
- [ ] **Step 3: Implement** — extend `SettingsData` and `parse` (unknown or wrong-typed fields fall back to defaults); keep the queued, atomic write.
- [ ] **Step 4: Run tests, all pass** — Run: `npm test`.
- [ ] **Step 5: Commit** — `git commit -m "feat: settings for locks, folder state, Mac ID and GitHub"`

### Task 4: Vault history for replay

**Files:**
- Modify: `src/main/vault/vault.ts`
- Test: `test/main/vault.test.ts`

**Interfaces:**
- Produces:
  - `export interface VaultChange { oid: string; at: string; meta: StoredSpec; content: string; files: Record<string, string> }`
  - `Vault.headOid(): Promise<string>`
  - `Vault.changesSince(oid: string | null): Promise<VaultChange[]>` (oldest first; `null` = all history). One entry per commit whose message has a `spec: <id>` trailer, holding that spec's meta, content and files as of that commit. `Create vault` and commits without a trailer are skipped. If `oid` is not in history, throw `Error('vault history does not contain <oid>')`.

- [ ] **Step 1: Write failing tests** — `changesSince(null) lists every version oldest first`, `changesSince(oid) lists only later versions`, `a source-removed commit yields meta.sourceRemoved true with the same content`, `unknown oid throws`.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement** with `git.log` on `refs/heads/main` and `git.readBlob` / `git.readTree` at each commit; run through `enqueue` like the other vault reads.
- [ ] **Step 4: Run tests, all pass.**
- [ ] **Step 5: Commit** — `git commit -m "feat: vault history for library replay"`

### Task 5: The library repo

**Files:**
- Create: `src/main/library/layout.ts`, `src/main/library/library.ts`
- Test: `test/main/libraryLayout.test.ts`, `test/main/library.test.ts`

**Interfaces:**
- Consumes: `StoredSpec.libraryRel`, `VaultChange` (Tasks 1, 4).
- Produces:
  - `layout.ts`: `toolSlug(tool: ToolName): string`; `basePath(meta: StoredSpec, userRootPath: string, projectNames: Record<string, string>): string` = (`no-longer-in-use/` if `sourceRemoved`) + (`projects/<projectNames[meta.rootPath]>/` if `meta.rootPath !== userRootPath`) + `<toolSlug>/<libraryRel>`. For a skill, the base path is its folder (`…/skills/<name>`), holding `SKILL.md` and the files.
  - `assignPath(id: string, base: string, taken: Record<string, string>): string`: returns `taken[id]` if it already has a path with the same base; otherwise `base`, or the first of `base-2`, `base-3`… (suffix on the last segment's name, before the extension) not used by another id.
  - `library.ts`:
    - `export const LIBRARY_MARKER = '.specvault-library'`
    - `export interface LibraryMarker { version: 1; macId: string; macName: string; paths: Record<string, string>; projectNames: Record<string, string> }`
    - `class Library`: `static open(dir: string): Promise<Library>` (init an empty repo with branch `main` if missing); `head(): Promise<string | null>`; `resetTo(oid: string | null): Promise<void>` (hard reset of `main` and the work tree; `null` = empty branch); `readMarker(): Promise<LibraryMarker | null>`; `apply(change: VaultChange, marker: LibraryMarker): Promise<string | null>` (one commit `"<Added|Updated|Removed source of> <name> (<tool>)"` with the change's time; moves files when the spec's path changed; `null` when nothing differs); `reconcile(current: VaultChange[], locked: Set<string>, marker: LibraryMarker, at: Date): Promise<string | null>` (one commit that removes locked specs' paths, writes every unlocked spec's current version where it differs, regenerates `README.md`, and writes the marker); `managedPaths(marker: LibraryMarker): Set<string>` (every path in `marker.paths` with its files, plus `README.md` and the marker).
    - `README.md` lists each pushed spec as a Markdown table row: name, tool, type label, the first `description:` value from its frontmatter (or empty), and a relative link to its file. Sorted by tool, then type, then name.
  - Project names: `projectNames[rootPath]` = the project folder's basename, suffixed `-2`, `-3` on collision by the same rule as `assignPath`, kept in the marker so a takeover keeps them.

- [ ] **Step 1: Write failing tests**
  - `libraryLayout.test.ts`: `basePath` for a user command, a project `CLAUDE.md` (root `/x/my-app`) → `projects/my-app/claude-code/CLAUDE.md`, a removed skill → `no-longer-in-use/codex/skills/deploy`; `collision suffix is stable`: two project roots both named `my-app` → `projects/my-app/…` and `projects/my-app-2/…`, and the same answer when called again with the saved marker.
  - `library.test.ts`: `apply writes one commit per change with the change time`; `apply moves a spec to no-longer-in-use when its source is removed`; `reconcile removes a locked spec and keeps history`; `reconcile writes README index sorted by tool, type, name`; `reconcile is a no-op when nothing changed (returns null)`; `resetTo(null) empties the branch`.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement** with `isomorphic-git` against the library dir (author `Spec Vault <spec-vault@localhost>`, as the vault uses).
- [ ] **Step 4: Run tests, all pass.**
- [ ] **Step 5: Commit** — `git commit -m "feat: readable library repo built from vault history"`

### Task 6: GitHub remote transport

**Files:**
- Create: `src/main/github/remote.ts`
- Modify: `package.json` (dev dependency `git-http-mock-server`)
- Test: `test/main/remote.test.ts`, fixture `test/fixtures/remotes/` (bare repos made in the test's setup)

**Interfaces:**
- Produces:
  - `export class GithubAuthError extends Error {}`, `export class GithubNetworkError extends Error {}`, `export class PushRejectedError extends Error {}`. Messages never contain the token.
  - `fetchRemote(dir: string, url: string, token: string): Promise<string | null>`: fetch `main` into `refs/remotes/origin/main`; return its oid, or `null` for an empty repo.
  - `pushRemote(dir: string, url: string, token: string): Promise<void>`: push `main`, never with `force`.
  - `outsideTouched(dir: string, fromOid: string | null, toOid: string, managed: Set<string>): Promise<string[]>`: managed paths changed by the commits after `fromOid` up to `toOid`. The caller passes its last pushed remote oid as `fromOid`, so every commit in that range was made outside this Mac. Returns sorted paths.
  - `onAuth` uses `{ username: 'x-access-token', password: token }`; HTTP 401/403 → `GithubAuthError`; connection failures → `GithubNetworkError`; non-fast-forward → `PushRejectedError`.

- [ ] **Step 1: Write failing tests** against `git-http-mock-server` serving a bare repo: `fetch empty remote returns null`, `push then fetch returns the pushed oid`, `push never forces: a diverged remote raises PushRejectedError`, `bad credentials raise GithubAuthError without the token in the message`, `server down raises GithubNetworkError`, `outsideTouched ignores unmanaged files and commits up to fromOid`.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement** with `git.fetch`, `git.push` and `isomorphic-git/http/node`.
- [ ] **Step 4: Run tests, all pass.**
- [ ] **Step 5: Commit** — `git commit -m "feat: fetch and push the library to GitHub"`

### Task 7: GitHub account: sign-in, token storage and API

**Files:**
- Create: `src/main/github/config.ts`, `src/main/github/tokenStore.ts`, `src/main/github/account.ts`
- Modify: `package.json` (`@octokit/auth-oauth-device`, `@octokit/rest`), `forge.config.mts`/Vite define for the two env values
- Test: `test/main/account.test.ts`, `test/main/tokenStore.test.ts`

**Interfaces:**
- Produces:
  - `config.ts`: `GITHUB_CLIENT_ID: string`, `GITHUB_APP_SLUG: string`, `deviceSignInAvailable(): boolean` (client ID non-empty), `installUrl(): string` = `https://github.com/apps/<slug>/installations/new`.
  - `TokenStore`: `constructor(file: string, crypto: { encrypt(s: string): Promise<Buffer>; decrypt(b: Buffer): Promise<string> })`; `load(): Promise<string | null>`; `save(token: string): Promise<void>`; `clear(): Promise<void>`. Production passes Electron `safeStorage` async methods.
  - `startDeviceSignIn(onCode: (c: { userCode: string; verificationUri: string }) => void): Promise<string>` resolving to the user token (`clientType: 'github-app'`, client ID only, no secret).
  - `export interface RepoInfo { fullName: string; private: boolean; cloneUrl: string; htmlUrl: string }`
  - `class GithubApi`: `constructor(token: string, octokit?: Octokit)`; `hasInstallation(): Promise<boolean>`; `listReachableRepos(): Promise<RepoInfo[]>` (`GET /user/installations` then each installation's repositories with the user token; for a pasted token, `[]`); `getRepo(fullName: string): Promise<RepoInfo>`; `parseRepoUrl(url: string): string` (accepts `https://github.com/o/r`, `…/o/r.git`, `o/r`; throws on anything else).

- [ ] **Step 1: Write failing tests** with a stubbed Octokit: `listReachableRepos merges installations`, `getRepo maps private and urls`, `parseRepoUrl accepts the three forms and rejects others`, `deviceSignInAvailable false when client id empty`; `TokenStore round-trips through the crypto stub and clear deletes the file`; `the token never appears in thrown errors` (stub throws with a URL containing the token; the rethrown message has `***`).
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run tests, all pass.**
- [ ] **Step 5: Commit** — `git commit -m "feat: GitHub sign-in, token storage and repo API"`

### Task 8: Connecting a repo

**Files:**
- Create: `src/main/github/connector.ts`
- Test: `test/main/connector.test.ts`

**Interfaces:**
- Consumes: Tasks 3, 5, 6, 7.
- Produces:
  - `export type RepoCheck = { kind: 'empty' } | { kind: 'resume' } | { kind: 'takeover'; macName: string; lastPushAt: string | null; specCount: number; versionCount: number } | { kind: 'refused'; reason: 'public' | 'not-a-library' }`
  - `checkRepo(repo: RepoInfo, library: Library, token: string): Promise<RepoCheck>`: public → refused `'public'`; fetch; no commits → empty; marker missing but commits present → refused `'not-a-library'`; marker `macId === settings.macId` → resume; otherwise takeover (counts from the marker's `paths` and the fetched history).
  - `adopt(repo: RepoInfo, check: RepoCheck, deps): Promise<void>`: for empty and resume, saves `GithubSettings` (`lastPushedVaultOid: null` for empty, kept for resume); for takeover, resets the library to the fetched head, rewrites the marker with this Mac's `macId` and `os.hostname()` as `macName`, saves settings with `lastPushedVaultOid: null` (so full history replays on top); refused never saves.
  - Copy for refusals (exact): public → `"This repo is public. Spec Vault only backs up to private repos. Make it private on GitHub or choose another repo."`; not-a-library → `"This repo already has files that Spec Vault didn't create. Choose an empty private repo."`

- [ ] **Step 1: Write failing tests** with the mock remote: `empty private repo is accepted`, `public repo is refused`, `repo with foreign files is refused`, `own marker resumes`, `another Mac's marker offers takeover with counts`, `takeover rewrites the marker and clears lastPushedVaultOid`.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run tests, all pass.**
- [ ] **Step 5: Commit** — `git commit -m "feat: connect, resume or take over a library repo"`

### Task 9: Batches, pushing and sync state

**Files:**
- Create: `src/main/github/githubSync.ts`
- Modify: `src/shared/types.ts`, `src/main/summaries.ts`, `src/main/index.ts` (wire SyncEngine `specs-changed` → `notifyVaultChanged`)
- Test: `test/main/githubSync.test.ts`

**Interfaces:**
- Consumes: Tasks 3–8.
- Produces:
  - In `types.ts`: `export type SpecSyncStatus = 'none' | 'pending' | 'ok' | 'error' | 'local'`; `SpecSummary` gains `syncStatus: SpecSyncStatus` and `githubUrl: string | null`; and
    ```ts
    export type GithubState =
      | { kind: 'disconnected'; deviceSignIn: boolean }
      | { kind: 'signing-in'; userCode: string; verificationUri: string }
      | { kind: 'needs-install'; installUrl: string }
      | { kind: 'choose-repo'; repos: { fullName: string; private: boolean }[]; error: string | null }
      | { kind: 'confirm-takeover'; repo: string; macName: string; lastPushAt: string | null; specCount: number; versionCount: number }
      | { kind: 'uploading'; repo: string }
      | { kind: 'idle'; repo: string; lastPushAt: string | null }
      | { kind: 'waiting'; repo: string; pushAt: string; count: number; locked: number }
      | { kind: 'pushing'; repo: string }
      | { kind: 'error'; repo: string; message: string; signInAgain: boolean; retryAt: string | null }
      | { kind: 'paused'; repo: string; reason: 'public' | 'taken-over' | 'conflict'; message: string; conflict: ConflictInfo | null };
    export interface ConflictInfo { path: string; specId: string; specName: string; githubText: string; macText: string }
    ```
  - `class GithubSync extends EventEmitter` (event `'state'` with `GithubState`, `'statuses'` with no payload): `constructor(opts: { vault: Vault; settings: Settings; library: Library; tokens: TokenStore; now?: () => Date; batchMs?: number /* 60_000 */; retryMs?: number[] /* [30_000, 60_000, 300_000] */ })`; `state(): GithubState`; `syncStatusFor(specs: StoredSpec[]): Map<string, SpecSyncStatus>`; `githubUrlFor(meta: StoredSpec): string | null` (`<htmlUrl>/blob/main/<path>` once pushed); `notifyVaultChanged(): void`; `pushNow(): Promise<void>`; `setLocked(id: string, locked: boolean): Promise<void>`; `useMacVersion(): Promise<void>`; plus the connect calls that drive `Connector`: `beginDeviceSignIn()`, `useToken(token: string, repoUrl: string)`, `installDone()`, `chooseRepo(fullName: string)`, `confirmTakeover()`, `cancelConnect()`, `disconnect()`.
  - The push cycle (`runPush`), in order: check the repo is private (else pause `'public'` with message `"Your library repo is now public, so syncing is paused. Make it private again on GitHub, or connect another repo."`); fetch; if the marker's `macId` differs, pause `'taken-over'` with `"Another Mac is now backing up to this library, so this Mac has stopped pushing."`; if `outsideTouched(lastPushedRemoteOid, fetchedOid)` returns paths, pause `'conflict'` with a `ConflictInfo` for the first one and `"<name> was edited on GitHub. Use your Mac's version to keep syncing."`, unless `useMacVersion()` was called for that state; `library.resetTo(fetchedOid)`; `apply` each `vault.changesSince(lastPushedVaultOid)` change whose spec is not locked; `reconcile(current, locked)`; push; on success save `lastPushedVaultOid = vault head`, `lastPushedRemoteOid = library head` and `lastPushAt = now`. `useMacVersion()` sets `lastPushedRemoteOid` to the fetched oid (accepting the outside commits as the base) and runs the cycle, so this Mac's versions land on top. `PushRejectedError` → refetch and rerun once immediately; `GithubNetworkError` → state `error` (`"Can't reach GitHub. Retrying in <n>s."`, `retryAt` set) and retry on the `retryMs` schedule; `GithubAuthError` → state `error` with `signInAgain: true` and `"Sign in to GitHub again to keep backing up."`, no automatic retry.
  - Status per spec: `local` if locked; `pending` if it has unpushed vault versions or was just unlocked; `error` if pending and the state is `error` or `paused`; `ok` if its current version is pushed; `none` when disconnected.
  - Batch timer: the first `notifyVaultChanged()` or unlock while `idle` sets `waiting` with `pushAt = now + batchMs`; later changes join without moving `pushAt`; `pushNow()` runs immediately.

- [ ] **Step 1: Write failing tests** with fake timers and the mock remote:
  - `first change starts a 60s batch and pushes once` (two changes 10 s apart → one push at 60 s, two library commits).
  - `first connect pushes full history` (three earlier vault versions → three library commits plus a reconcile commit).
  - `lock removes a pushed spec in a new commit and history keeps it`.
  - `lock while offline drops waiting versions` (network down at push, lock the spec, network back → remote has no commit for that spec).
  - `unlock adds the current version to the next batch`.
  - `rejected push refetches and retries` (an outside commit touching `NOTES.md` lands between fetch and push → final remote has it plus ours, no force).
  - `edit on GitHub to a managed file pauses with conflict info`; `useMacVersion adds a commit on top and resumes`.
  - `repo made public pauses`; `another Mac's marker pauses taken-over`.
  - `auth failure keeps waiting versions` (→ `error` with `signInAgain`; after `useToken` with a good token and `pushNow`, versions arrive).
  - `takeover replays this Mac's history on top` (after `confirmTakeover`, the remote keeps the other Mac's commits and gains this Mac's versions).
  - `disconnect stops pushes and forgets the token` (no push after a change; `TokenStore.load()` is `null`; library and vault untouched).
  - `statuses: local, pending, error, ok, none` across states.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement**; one push at a time (a promise chain like the vault's); never log the token.
- [ ] **Step 4: Run tests, all pass.**
- [ ] **Step 5: Commit** — `git commit -m "feat: batched GitHub sync with locks, pauses and retries"`

### Task 10: IPC and preload

**Files:**
- Modify: `src/shared/types.ts` (`SpecVaultApi`), `src/main/ipc.ts`, `src/preload/index.ts`, `src/main/index.ts`
- Test: `test/main/ipc.test.ts`

**Interfaces:**
- Produces, added to `SpecVaultApi`:
  `getGithubState(): Promise<GithubState>`; `onGithubState(cb: (s: GithubState) => void): () => void`; `beginDeviceSignIn(): Promise<void>`; `useToken(token: string, repoUrl: string): Promise<void>`; `installDone(): Promise<void>`; `chooseRepo(fullName: string): Promise<void>`; `confirmTakeover(): Promise<void>`; `cancelConnect(): Promise<void>`; `disconnectGithub(): Promise<void>`; `pushNow(): Promise<void>`; `useMacVersion(): Promise<void>`; `setLocked(id: string, locked: boolean): Promise<void>`; `getClosedFolders(): Promise<string[]>` (defaults applied); `setFolderOpen(key: string, open: boolean): Promise<void>`; `getSidebarWidth(): Promise<number>`; `setSidebarWidth(px: number): Promise<void>` (rejects non-finite numbers); `openOnGitHub(id: string): Promise<void>`; `openExternalGithub(kind: 'new-repo' | 'device' | 'install'): Promise<void>`.
- `listSpecs` now fills `syncStatus`, `githubUrl`, `alsoUsedBy`, `files`, `skipped`. `specs-changed` is also sent when sync statuses change.
- `openOnGitHub` only opens URLs starting with the connected repo's `htmlUrl + '/blob/main/'`; `openExternalGithub` opens only `https://github.com/new`, `https://github.com/login/device` and `installUrl()`. Ids and folder keys are validated (`ID_RE`, and keys matching `^(tool:|type:|project:|projects$|removed$)` up to 300 characters); `useToken` rejects tokens over 255 characters or containing whitespace.

- [ ] **Step 1: Write failing tests**: `openOnGitHub refuses other URLs`, `openExternalGithub allows only the three pages`, `setFolderOpen rejects bad keys`, `listSpecs includes syncStatus and githubUrl`, `useToken rejects malformed tokens`.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement**, following v1's `handle()` pattern.
- [ ] **Step 4: Run tests, all pass.**
- [ ] **Step 5: Commit** — `git commit -m "feat: GitHub, lock and folder IPC"`

### Task 11: Folder sidebar

**Files:**
- Create: `src/renderer/components/ToolBadge.tsx`, `src/renderer/components/StatusSwitch.tsx`, `src/renderer/components/SidebarResizer.tsx`, `src/renderer/components/SyncFooter.tsx`, `src/renderer/lib/sidebarTree.ts`
- Modify: `src/renderer/components/Sidebar.tsx`, `src/renderer/styles.css`, `src/renderer/App.tsx`
- Test: `test/renderer/sidebarTree.test.ts`, `test/renderer/sidebar.test.tsx`

**Interfaces:**
- Consumes: Task 10's API, `SpecSummary.syncStatus`.
- Produces:
  - `TOOL_BRANDS: Record<ToolName, { slug: string; mark: string; color: string; line: string; tint: string }>`, placeholder values from the mockup (`Claude Code` CC `#d97757`/`#e8b4a0`/`#fbe7de`, `Codex` Cx `#0f8a68`/`#9fd3c2`/`#dff2ea`, `Cursor` Cu `#26251e`/`#bdbab0`/`#ebe9e2`, `Devin` Dv `#3b6fd8`/`#aec4ef`/`#e2eafa`). `ToolBadge` renders `src/renderer/assets/logos/<slug>.svg` when that file exists at build time, else the colored monogram.
  - `buildTree(specs: SpecSummary[]): FolderNode[]` where `FolderNode = { key: string; label: string; tool: ToolName | null; children: FolderNode[]; specs: SpecSummary[] }`: tool folders in the order Claude Code, Codex, Cursor, Devin (user-scope, in-use specs, grouped by type in v1's `TYPE_LABELS` order), then `Projects` (one folder per project root, its specs directly inside, sorted by name), then `No longer in use` (removed specs, flat). Empty folders are omitted. Folder keys as in Task 3.
  - `StatusSwitch({ spec, onToggle })`: a `<button>` showing the icon for `syncStatus` (check, loading, ✗, lock; nothing for `none`) with `aria-label` from the spec's mockup labels (`"On GitHub. Click to lock it to this Mac"`, `"Waiting to push. Click to lock it to this Mac"`, `"Couldn't push. Click to lock it to this Mac"`, `"Locked to this Mac. Click to push it"`). Clicking calls `setLocked(id, status !== 'local')`. Not rendered when `syncStatus` is `'none'`.
  - `SidebarResizer({ width, onChange, onCommit })`: a `role="separator"` element on the sidebar's right edge (`aria-orientation="vertical"`, `aria-valuemin=200`, `aria-valuemax=420`, `aria-valuenow`, `tabIndex=0`, `cursor: col-resize`). Pointer drag (with pointer capture) calls `onChange` with the width clamped to 200–420 while dragging and `onCommit` once on release; double-click resets to 260; ArrowLeft/ArrowRight change by 16. `App` loads the width with `getSidebarWidth()` and saves it with `setSidebarWidth()` on commit only, not on every move.
  - `SyncFooter({ state })`: one line per `GithubState` kind (copy from the mockup: "Backed up to GitHub" + relative time + repo; "Pushing N changes in Xs"; "Can't reach GitHub · retrying in Xs"; "Sync paused" + "See details"; "Not backed up yet" + **Connect GitHub** button when disconnected).
- Visual rules from the spec and mockup: chevrons before names, no spec counts on folder rows, a 2 px guide line in the tool's `line` color under each open folder, specs indented under their subfolder's name (`margin-left: 26px; padding-left: 14px`), the status icon placed right after the spec's name (not pushed to the right edge), sidebar status icon hit area 28 px. Unread specs show their name in bold (`font-weight: 700`) with a visually hidden "changed since you last opened it"; delete `UnreadDot.tsx` and its uses.

- [ ] **Step 1: Write failing tests**: `unread spec name is bold and has no dot`, `buildTree groups by tool then type`, `buildTree puts project specs under their project folder`, `buildTree hides empty folders`; `sidebar.test.tsx`: `clicking a folder closes it and calls setFolderOpen`, `folders open from getClosedFolders on mount`, `clicking a check mark calls setLocked(id, true)`, `clicking a lock calls setLocked(id, false)`, `dragging the resizer clamps to 200–420 and saves once on release`, `double-click resets to 260`, `arrow keys resize by 16`, `no status button when disconnected`.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run tests, all pass.**
- [ ] **Step 5: Commit** — `git commit -m "feat: folder sidebar with tool colors and lock switch"`

### Task 12: Home and viewer changes

**Files:**
- Modify: `src/renderer/components/Home.tsx`, `src/renderer/components/Viewer.tsx`, `src/renderer/components/HistoryPanel.tsx`, `src/renderer/styles.css`
- Test: `test/renderer/home.test.tsx`, `test/renderer/viewer.test.tsx`

**Interfaces:**
- Consumes: `StatusSwitch` (Task 11), Task 10's API.
- Behavior:
  - Home rows show unread specs with the name in bold (no dot), and `StatusSwitch` (44 px hit area), an "Also used by <tool>" tag per `alsoUsedBy`, and a "Local only" tag when locked. Search also matches `local` / `local only` for locked specs.
  - Viewer: an "On GitHub · up to date" chip when `syncStatus === 'ok'`; **Open on GitHub** (calls `openOnGitHub(id)`) when `githubUrl` is set and not locked; an **Always local** checkbox calling `setLocked`, with the hint `"Keep this spec on this Mac only. It will never be pushed to GitHub."` or, when locked, `"Not pushed to GitHub. Earlier versions already pushed stay in the repo's history there."`; a "Files in this skill" list (`SKILL.md` "shown above", each file, each skipped file with `"Not saved: binary file"` or `"Not saved: over 1 MB"`).
  - History panel: a check mark on versions at or before the last pushed time when the spec is not locked (`lastPushAt` from `GithubState`).

- [ ] **Step 1: Write failing tests**: `searching "local" finds locked specs`, `home status switch locks a spec`, `viewer shows Open on GitHub only when pushed and not locked`, `Always local toggles setLocked and the hint text`, `skipped files are listed with their reason`, `also-used-by tag shows`.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run tests, all pass.**
- [ ] **Step 5: Commit** — `git commit -m "feat: home and viewer show sync state, locks and skill files"`

### Task 13: Connect, takeover and paused screens

**Files:**
- Create: `src/renderer/components/ConnectDialog.tsx`, `src/renderer/components/ContinueDialog.tsx`, `src/renderer/components/SyncPausedPanel.tsx`, `src/renderer/components/BatchBanner.tsx`
- Modify: `src/renderer/App.tsx`, `src/renderer/styles.css`
- Test: `test/renderer/connect.test.tsx`, `test/renderer/paused.test.tsx`

**Interfaces:**
- Consumes: `GithubState`, Task 10's API.
- Behavior (copy and layout from `docs/design/v2/Connect.dc.html`, `Continue.dc.html`, `Conflict.dc.html`, `Batch.dc.html`):
  - `ConnectDialog` follows `GithubState`: step 1 links to github.com/new; `signing-in` shows `userCode` with **Copy code** and **Open GitHub**; `needs-install` shows **Give access** (opens `installUrl`) and **I've done this** (`installDone()`); `choose-repo` shows a `<select>` of repos and any `error` (the refusal copy from Task 8); **Use a token instead** shows token and repo URL fields calling `useToken`. Hidden device sign-in when `deviceSignIn` is false. **Cancel** calls `cancelConnect()`.
  - `ContinueDialog` for `confirm-takeover`, showing macName, last push, spec and version counts; **Continue on this Mac** → `confirmTakeover()`, **Choose another repo** → back to `choose-repo`.
  - `SyncPausedPanel` for `paused`: the message, and for `conflict` the two versions side by side with **Use my Mac's version** (`useMacVersion()`) and **Disconnect GitHub**.
  - `BatchBanner` above the home list while `waiting`: `"Pushing N changes to GitHub in Xs"` (+ `" · M locked"`), a live countdown from `pushAt`, and **Push now**.

- [ ] **Step 1: Write failing tests**: `device code shows and copies`, `token form validates and calls useToken`, `refusal message shows in the repo step`, `continue dialog confirms takeover`, `conflict panel calls useMacVersion`, `batch banner counts down and Push now calls pushNow`.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run tests, all pass.**
- [ ] **Step 5: Commit** — `git commit -m "feat: connect, takeover, paused and batch screens"`

### Task 14: Docs and release check

**Files:**
- Modify: `README.md`, `docs/superpowers/specs/2026-11-25-spec-vault-v2-design.md` (Open items, only if something was settled), `.github/workflows/release.yml` (pass the two env values from repository secrets)

- [ ] **Step 1: README**: add "Back up to GitHub" (create an empty private repo, connect, what is pushed, locking, Open on GitHub, takeover on a new Mac, the public-repo rule), Devin in "What it reads" with its paths, and skill folder backup with the 1 MB and binary rule.
- [ ] **Step 2: Release workflow**: set `SPEC_VAULT_GITHUB_CLIENT_ID` and `SPEC_VAULT_GITHUB_APP_SLUG` from repository secrets for the build step.
- [ ] **Step 3: Full check** — Run: `npm test && npm run typecheck && npm run package` — Expected: all pass and the app packages.
- [ ] **Step 4: Manual check on a Mac** (record results in the PR): connect with a pasted token to a new private repo; edit a skill and watch the 60 s batch push; lock and unlock from the sidebar; go offline and back; edit a managed file on github.com and use "Use my Mac's version"; make the repo public and see syncing pause; folders stay as left after a relaunch.
- [ ] **Step 5: Commit** — `git commit -m "docs: README for GitHub backup, Devin and skill folders"`
