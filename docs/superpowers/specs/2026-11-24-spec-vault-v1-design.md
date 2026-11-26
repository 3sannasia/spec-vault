# Spec Vault v1: read-only vault with automatic versioning

Status: draft for approval. Date: 2026-11-24.

## Intent and why

People write useful specs, workflows and routines inside AI coding tools (Claude Code, Cursor, Codex, later Grok Bot and Claude Duet). Those files live in each tool's own folders. When a subscription ends, or the user switches tools, the work is scattered or lost, and reusing a spec in another tool means hunting for the file and copying it by hand.

Spec Vault is a Mac app that keeps a durable copy of those specs with their full history, in a folder the user owns, independent of any subscription. The customer experience is the priority: install, open, and see your specs and their history with no setup, no account and no surprises.

The first milestone proves the core promise: **your specs are saved and versioned automatically, you can see every version, and you can copy any of them out.**

## Goals

- Automatically detect when a spec file changes in a supported tool's folder and record a new version, with no user action.
- Show all specs, grouped by type (slash workflows, instructions, subagents, hooks; the owner decided to keep hooks in v1), and each spec's version history, in a document-style viewer.
- Let the user copy the current or any past version to the clipboard.
- Keep versions even after the source file is deleted or the tool is uninstalled.
- First launch works with no configuration: it finds the standard tool folders and starts.
- A DMG the user drags to Applications. v1 is an unsigned build for testers (owner has no Apple Developer membership yet); the install steps for approving an unsigned app are written into the README and shown on the download page.

## Non-goals (v1)

- Editing specs in the app.
- Restoring or writing a version back into a tool's folder.
- Converting a spec between tools.
- Grok Bot routines and Claude Duet (formats unknown or unreleased).
- MCP server configs (owner's decision: they live inside shared config files and carry tokens, which adds complexity). They return in a later milestone.
- Connecting the vault to a GitHub repo and pushing versions there (owner's decision: milestone 1 keeps the git vault local; the GitHub connection is milestone 2, see the notes below).
- Menu bar icon (planned next; the sync engine ships now, the icon later).
- Windows and Linux, mobile, accounts, cloud sync, telemetry.
- Code signing, notarization and silent automatic updates (need a paid Apple Developer membership). Until then, updates are manual: the app checks GitHub Releases for a newer version and links to it.

## Anti-goals

Failures even if it technically works:

- The app ever modifies, moves or deletes a file in a tool's folder.
- A secret (API token, key) ends up stored in the vault in readable form. (Owner decision, 2026-11-24: masking is removed for v1; files are stored verbatim and the README tells users to keep secrets out of specs.)
- A macOS permission prompt appears unexpectedly in the background.
- The sync silently stops and the user believes it is still saving versions.
- Anything is uploaded or sent anywhere. The only network use is the update check.

## Constraints

- Mac only, Apple Silicon and Intel (universal build).
- Electron shell, TypeScript (decided).
- Versions are stored in the app's own vault folder, a normal folder the user can open in Finder.
- Tool file locations come from the tools' own documentation (Claude: `.claude/skills`, `.claude/agents`, `.claude/commands`, `CLAUDE.md`, `hooks` key in `.claude/settings.json`; Cursor: `.cursor/skills`, `.cursor/agents`, `.cursor/rules`, `.cursor/hooks.json`; Codex: `.agents/skills`, `.codex/agents`, `AGENTS.md`, `.codex/hooks.json`). Cursor commands (`.cursor/commands`) come from a secondary source and need checking against a real install before that adapter is trusted.
- Git for the vault must not depend on a system `git`, because a fresh Mac's `git` can trigger an installer prompt.

## Approaches considered

How the vault stores versions:

- **A. Git repository in `~/SpecVault` via `isomorphic-git` (chosen by the owner).** One commit per detected change. History, diffs and restore come with it, the data is open and durable, and the user can back it up to GitHub. Costs extra care managing the repo.
- **B. Plain timestamped files plus an index.** No dependencies, easy to read, but the app must build diffs and history itself.
- **C. SQLite.** Fast queries, opaque data, and a native module that complicates the universal Mac build.

Why A: it directly delivers "specs outlive a subscription" because the vault is an ordinary folder with ordinary history.

Interface: plain TypeScript, Preact, or React. Proposed: Preact with TypeScript and Vite (small, and v2 editing builds on it instead of replacing it). The owner chose React with TypeScript and Vite instead.

Background process: a separate helper process was rejected for v1 as too much install complexity. The sync engine runs in the Electron main process.

## Design

### Behavior

- The app watches the standard user-level tool folders (`~/.claude`, `~/.cursor`, `~/.codex`, `~/.agents`) and any project folders the user adds with an "Add folder" button.
- When a watched spec file's content changes, wait a short period for saves to settle, then if the content differs from the last stored version, create a new version labeled with its source (for example "Updated in Claude Code").
- On launch, scan everything and create a version for anything changed while the app was closed (one combined version per spec; intermediate edits made while closed are not recovered).
- Closing the window keeps the app running and syncing. An "Open at login" setting exists. If the watcher fails or access to a folder is lost, the app shows that plainly instead of failing silently.
- A spec's identity is its source file path. A moved file appears as a new spec. A deleted source file keeps its history, marked as "source removed".

### Screens

The mockup is the visual reference for the viewer: https://claude.ai/artifact/8pEv7BL5mzruyhPZDQb9Kc. It does not yet show the splash screen or the home page, and it still shows a Restore button and an MCP group. Follow this document where they differ.

**1. Splash screen.** When the app opens, "Spec Vault" is written out in black, fancy cursive text, animated as if by a pen, centered on the app's cream background (owner's decision). It was first chosen to stand in for a logo; the app now has an icon (below), and the splash stays as it is until the owner decides otherwise. The animation is short, about 1.5 seconds (builder's call), and plays while the startup scan runs. The home page appears as soon as both are done. The splash is not drawn out any longer. If the system's "Reduce motion" setting is on, the text appears without the animation.

**2. Home page.** The first screen after the splash. It lists every spec, with:
- the spec's name, its type (slash workflow, instruction, subagent, hooks) and its source tool,
- the date it was last updated, shown relative when recent ("2 hours ago", "Yesterday") and as a date after that,
- an orange "unread" dot when the spec has changed since the user last opened it.

The list is sorted by last updated, newest first, so recent changes are at the top. Clicking a spec opens it in the viewer. A sidebar "Home" entry returns here.

**Search (owner's request, 2026-11-24).** A search box sits at the top of the home page. As the user types, the list narrows to specs whose name, source tool or type label contains the text, ignoring case; the order stays newest first. When nothing matches, the page says so ("No specs match …"). Clearing the box shows every spec again. The box is hidden while there are no specs at all, so the "No specs found yet" message shows on its own. Search covers names and labels only, not the text inside specs (builder's call; full-text search is a possible later step).

**3. Viewer.** The document-style viewer from the mockup: a sidebar of specs grouped by type, a read-only page showing the current spec with a Copy button, and a version history panel grouped by day. Selecting an older version shows it read-only, with "Highlight changes" and Copy. "Highlight changes" is on by default, so an older version opens with its differences from the current version already marked (owner's decision, 2026-11-24); the user can turn it off, and it is on again after "Back to current". Copy always copies the plain text of the shown version, without highlight marks. v1 has no Restore button and no "Lives at" line.

**App icon (owner's decision, 2026-11-26).** The Mac app icon, shown in the Dock, Finder, Launchpad and the DMG, is concept A1, "Tilted drop": a cream rounded square holding a coral folder, with a white page tilted slightly as it drops into the folder, to suggest specs being filed away for safekeeping. It is minimal and flat, in the spirit of Claude's and Obsidian's logos, with coral on cream. The source is `assets/icon/icon.svg`. The coral (`#d26b47`) is a little deeper than the interface accent so the icon is not mistaken for Claude's own (builder's call). The icon body fills the standard macOS 824-pixel area of a 1024-pixel canvas, flat, without a drawn shadow (builder's call). The in-app sidebar keeps its coral dot next to the name for now.

**Unread dot.** A spec gets the orange dot when a new version is saved after the user last opened that spec. The dot shows both on the spec's home page row and on its sidebar entry. Opening the spec clears the dot. Each spec is marked unread by itself, like an email inbox, not by app launch, so a dot stays until the user actually looks at that spec. A spec found for the first time on the first scan starts read, so a new user doesn't see every spec with a dot. A spec found later, such as a new skill, starts unread. The read state is stored locally, outside the vault's git history. (The owner confirmed these rules.)

### Safety

- Read-only toward tools: the app has no code path that writes inside a tool's folders. It writes only to its own vault.
- The interface cannot access files directly; it can only call list specs, read spec and copy text through a narrow bridge (Electron context isolation).
- Secrets: **v1 does not mask secrets (owner decision, 2026-11-24).** Files are stored verbatim; the README warns users that a secret in a spec stays in the vault history. Earlier design, kept for reference: Secrets: the owner decided secrets must be masked (originally for MCP configs, which are now out of scope). The principle still stands for everything saved: versioned history must never keep a leaked secret. Masked values appear as placeholders named after the setting, for example `${GITHUB_TOKEN}`. For `settings.json` store only the `hooks` section. Masking applies to keys that look like tokens, keys, secrets, passwords or authorization values, to secret-looking values passed as command arguments, and to well-known token formats found in free text (builder's call on scope: specs are free text and a user may paste a key into one). The owner confirmed that masking must happen before saving, because versioned history would otherwise keep leaked secrets forever: the mask is applied before saving, so the vault never holds the real value at all, not only at copy time. A changed secret therefore does not create a new version. Because pattern matching can miss a secret, the viewer shows a visible "secrets hidden" note on any spec where masking was applied, and the README says masking is best effort.
- Folder access prompts happen only when the user clicks "Add folder", never during background scanning.

### Distribution

- The packaging tool, Electron Forge (the official Electron-maintained tool; owner's decision), produces a universal DMG and publishes it to GitHub Releases from GitHub Actions. The build is unsigned apart from whatever free ad-hoc signature Apple Silicon requires to launch an app at all; the builder must confirm the DMG launches on both chip types after the user approves it.
- Testers approve the unsigned app once in macOS System Settings. The README documents this with screenshots. Users should be told plainly why.
- The in-app update check is manual (see Non-goals). Silent updates, notarization and a Homebrew cask in the official tap all come after the owner joins the Apple Developer Program, because the official tap and the free Electron update service both require signed builds.
- The repository is private during development and becomes public at release (owner's decision). Until then, testers get the DMG by being invited to the repo as collaborators or by receiving the file directly, since private release downloads need GitHub access. Free CI minutes on a private repo are limited and macOS builds use them faster; the builder should check current limits and may build locally until the repo is public.
- Because the full git history becomes public at release, no real token, key or personal path may ever be committed, including in test fixtures. Fixtures use obviously fake values.
- A website is a later step.

## Left to the builder

- Exact debounce interval and how to detect file-system events reliably (chokidar is the expected choice).
- Parsing details per file type (frontmatter, TOML, JSON).
- Exact masking rules for secrets and how to show masked values. (Not in v1: masking was removed.)
- Vault folder layout inside `~/SpecVault`.
- Visual details beyond the mockup, and empty and error states.
- Test strategy.
- How to combine Forge with Vite and React (the owner chose React over Preact). The builder must check how well Forge's Vite support works today; if it is not solid, use another Forge template and keep Vite for the interface only. This was not verified during design.

## Notes for milestone 2: GitHub connection (not part of milestone 1)

Research done during design, kept so it is not repeated. The local vault is the source of truth; GitHub is a backup copy, added by pushing the existing local history, so milestone 1 does not need to change to support it.

- Sign-in options considered: a GitHub App with device flow (least access; tokens limited to repos both user and app can reach; expire after 8 hours and need refresh handling; owner registers the app for free), an OAuth App with device flow (one step, but the `repo` permission is broad), or a user-pasted token limited to one repo (no registration, poor experience). Recommended: GitHub App with device flow, with the pasted token as a fallback for testers. Owner has not chosen.
- Creating the repo from the app may not be possible with GitHub App tokens on personal accounts (unverified after a recent GitHub change); the user creates an empty private repo first.
- Token storage: Electron `safeStorage` (async API; the sync API is deprecated and removed in Electron 46). On macOS it relies on the Keychain, which can re-prompt on updates for an unsigned app.
- Rules to keep: never push to a public repo without explicit confirmation; one Mac per repo; stop and report if the remote has commits the app did not make; failed pushes are visible and retried, never silent.

## Builder's calls (marked as calls, not agreed with the owner)

- **Unit of a spec for configs:** the whole `hooks` section of a settings or hooks file is one spec. Instruction files and skills, subagents and commands are one spec per file.
- **Project folders:** an added project folder is scanned only for the same relative paths listed under Constraints, not recursively through the whole project.
- **First scan:** each spec starts at version 1 on the first scan. Earlier history is not imported in v1, so a new user sees one version per spec until something changes.
- **Duplicates:** if the same file is reachable through two watched folders, it is tracked once, by its resolved path.
- **Labels:** each version is labeled with its source tool, taken from which folder the file lives in; the app does not try to tell who or what made the edit.

## Open items

- Decided: the owner chose React instead of Preact.
- Verify the Cursor commands path (`.cursor/commands`) on a real install.
- Decided: the app icon is concept A1, "Tilted drop" (owner's decision, 2026-11-26; see Screens → App icon).
- Open: whether the splash screen and the sidebar should use the new icon instead of the cursive text and the coral dot. Until decided they stay as they are. The splash font must have a license that allows bundling it (an open-license script font from Google Fonts).
- Decided: the license is MIT (owner's decision, 2026-11-24).
- Apple Developer membership: owner has none; v1 ships unsigned for testers (decided). Revisit before any public launch.
