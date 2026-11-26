# Spec Vault v2: GitHub library sync and global specs across tools

Status: draft for approval. Date: 2026-11-25. Builds on the v1 design (`2026-11-24-spec-vault-v1-design.md`); everything in v1 still holds unless this document changes it.

## Intent and why

Spec Vault is a developer's **personal library of the skills, commands and instructions they have built over time**, across AI coding tools. v1 proved the core: specs are found automatically, every version is kept locally, and any version can be copied out.

v2 is about winning customers (owner's focus). Two things make the library worth having:

1. **It is backed up to GitHub**, in a private repo the developer owns, laid out so a person can browse it and hand it straight to Claude or Codex. It survives a new laptop, a cancelled subscription or a deleted folder.
2. **It finds every global spec on its own**, for Claude Code, Codex, Cursor and now Devin (formerly Windsurf), and shows them cleanly grouped, with nothing to set up.

Rollback stays manual (owner's decision): the developer copies an old version and pastes it into their prompt or file. Spec Vault stays read-only toward every tool.

## Goals

- **GitHub sync.** The developer connects one private GitHub repo they created. From then on, spec changes are pushed automatically in batches, about a minute after a change, with each spec's sync state visible in the UI.
- **Control over what leaves the Mac.** Any spec can be **locked** (Always local), so it is never pushed. Locking is also how a spec is left out of a waiting push: there is one lock, not a separate per-push exclusion (owner's decision, 2026-11-25). Clicking a spec's status icon in the sidebar switches it between locked and pushed. Locked specs are searchable.
- **Open on GitHub.** When viewing a spec that is on GitHub, a button opens it there.
- **Global specs for four tools, found on startup:** Claude Code, Codex, Cursor and Devin, with no configuration.
- **Clean grouping:** the sidebar groups specs by tool, then by type, as folders that open and close like Obsidian's. Specs that no longer exist in their tool go to a "No longer in use" section. Each project folder the developer added gets its own group.
- **Whole skill folders.** A skill's supporting files (scripts, templates, checklists next to `SKILL.md`) are kept in the vault and pushed to GitHub, not only `SKILL.md`.

## Non-goals (v2)

- Writing anything into a tool's folders: no restore, no "install skill", no converting a spec into another tool's format (owner's decision).
- Secret handling of any kind: no masking, no warnings, no scanning (owner's decision, 2026-11-25). Files are stored and pushed exactly as written; v1's README warning stays.
- Git hosts other than GitHub (GitLab, Bitbucket, Codeberg). The design keeps them easy to add later.
- Choosing where the vault lives (for example inside iCloud Drive or Dropbox).
- Several Macs feeding one repo. v2 is one repo per Mac (owner's decision).
- Changing the local vault's internal layout (owner's decision; see Approaches).
- Code signing, notarization and silent updates. v2 stays unsigned (owner's decision).
- Menu bar icon, MCP server configs, Windows and Linux.
- Planned for v3 (owner's decision, 2026-11-26):
  - **Backing up a single spec on its own.** For now every back-up icon starts the full backup, which keeps one push path and one batch.
  - **Searching the text inside specs**, showing the matching line under each result. Search covers names, tools and types for now.
  - **A CI check that flags pull requests changing the app's behavior without touching the spec**, so the spec can't quietly fall behind the code.
  - **Linking each spec behavior to the test that proves it**, so a rebuild from the spec can be checked against it.

## Anti-goals

Failures even if they technically work:

- The app modifies, moves or deletes a file in any tool's folder.
- A locked (Always local) spec ends up in a commit that is pushed to GitHub.
- A version recorded while offline or while GitHub was unreachable never reaches GitHub once it is reachable again (unless the developer locked that spec).
- Sync stops or fails and the UI still looks healthy.
- Spec Vault pushes to a repo that already has commits it did not make, overwriting someone's work.
- Connecting GitHub requires more than a few minutes or any technical knowledge beyond creating a repo.

## Constraints

- Everything in v1's constraints: Mac only (universal build), Electron, TypeScript, React, `isomorphic-git` (no system `git`), local vault in `~/SpecVault` as v1 built it.
- Node 26 for development and CI.
- One GitHub repo per Mac, created by the developer before connecting.
- GitHub sign-in: a **GitHub App** using the device flow (the developer enters a short code on github.com), with a **pasted fine-grained personal access token** as a fallback (owner's decision). The owner registers the GitHub App (free) before release, with **device flow enabled** and **"Expire user authorization tokens" turned off** (owner's decision, 2026-11-25). Expiring tokens last eight hours and renewing them needs the App's client secret, which cannot be kept private in an open-source desktop app; with expiry off, one sign-in keeps background sync working until the developer revokes it.
- Tokens are stored with Electron's `safeStorage` asynchronous API (the synchronous one is deprecated). For an unsigned app, macOS may ask for Keychain access again after an update; that is acceptable for v2.
- Network use: the update check (v1), GitHub sign-in, and pushes to the connected repo. Nothing else.

## Libraries to build on

Checked 2026-11-25; all are widely used and maintained by the projects that own the protocols. The builder confirms current versions when planning.

- **`isomorphic-git`** (already used by v1's vault): the library repo, commits, `fetch`, fast-forward merge of outside commits, and `push`, with the token supplied through its `onAuth` callback. No system `git` needed.
- **`@octokit/auth-oauth-device`** (GitHub's official Octokit project): the device-flow sign-in for a GitHub App (`clientType: "github-app"`), using only the App's public client ID, no client secret.
- **`@octokit/rest`** or **`@octokit/core`** (official): GitHub's web API for the parts git can't do: checking the App is installed, listing the repos the user can reach through it (`GET /user/installations` and each installation's repositories), and checking whether the repo is private.
- **`isbinaryfile`**: deciding which supporting files in a skill folder are binary and should be skipped.
- Electron's built-in **`safeStorage`** (async API) for the sign-in token, and **`chokidar`** (already used) for watching the new Devin locations and whole skill folders.

No existing app or library does what Spec Vault's sync does (watch AI tool folders and keep a readable, filtered library on GitHub), so the sync logic itself is Spec Vault's own code.

## Approaches considered (GitHub sync)

1. **A separate, readable "library" git repo on the Mac, pushed with `isomorphic-git` (chosen by the owner).** Spec Vault keeps a second repo in its own settings folder, laid out for people. Included versions are committed there and pushed in batches.
   *For:* the local vault does not change; Always-local specs never enter the pushed history at all; offline work queues up as ordinary commits; other git hosts are easy later.
   *Against:* a second copy of each pushed spec on disk (small text files, in a folder the user never sees).
2. **Push the existing vault repo directly.** Least work, but the vault's layout is internal IDs, and every spec is in its history, so an Always-local spec would still reach GitHub. Ruled out.
3. **Write files through GitHub's web API, with no local repo.** Ruled out by the owner: versions recorded offline would be lost or need a separate fragile queue, and it ties the app to GitHub only.

The owner also considered **redesigning the local vault into the readable layout**. It would not remove the second repo (Always-local specs would still be in the vault's history), it needs a risky migration of every v1 user's only copy of their history, and it makes v2 larger. Kept as a possible later project.

## Design

### Discovery: tools and locations

On every start, and continuously while running (as in v1), Spec Vault looks in these global locations, plus the same project-level locations inside each added project folder. Claude Code, Codex and Cursor are unchanged from v1. **Devin is new.**

- **Claude Code**, **Codex**, **Cursor:** as in v1.
- **Devin** (Windsurf's agent was renamed; the owner chose the name "Devin" for the group). From Devin's documentation, checked 2026-11-25:
  - Skills: `~/.config/devin/skills/<name>/SKILL.md`; in projects `.devin/skills/<name>/SKILL.md`.
  - Rules: `~/.devin/global_rules.md` and `~/.devin/rules/*.md`; in projects `.devin/rules/*.md` and `.devin/global_rules.md`.
  - Workflows: `~/.codeium/windsurf/global_workflows/*.md`; in projects `.devin/workflows/*.md`.
  - Hooks: the `hooks` section of `~/.config/devin/config.json`; in projects `.devin/hooks.v1.json` and the `hooks` section of `.devin/config.json`.
  - Older Windsurf locations are also read, so older installs work (builder's call): in projects `.windsurf/skills/`, `.windsurf/rules/*.md`, `.windsurf/workflows/*.md`, `.windsurfrules`, `.windsurf/global_rules.md`.
  - Types map onto v1's: skills and workflows are slash workflows, rules are instructions, hooks are hooks.

**Shared files.** Some files are read by more than one tool: `~/.agents/skills/` (Codex and Devin), `CLAUDE.md` and `AGENTS.md` (Claude Code or Codex, and Devin). Each such spec appears **once**, under the tool that owns the location (Claude Code for `.claude/...` and `CLAUDE.md`, Codex for `.agents/...` and `AGENTS.md`), with a small "Also used by Devin" label (builder's call, confirmed by the owner).

**Whole skill folders.** For any skill (a folder with `SKILL.md`), the vault also stores the other files in that folder and its subfolders. A new version is recorded when any file in the folder changes. Limits (builder's call): skip files over 1 MB and anything that looks binary, and list skipped files in the viewer so nothing is silently missing. `.git` and `node_modules` folders inside a skill (a skill cloned from GitHub, say), and any other name git refuses to store, are never read, watched or saved; each is listed once as "Not saved: ignored folder". A skill keeps at most 500 supporting files (the first 500 by path); the rest are listed as "Not saved: too many files in this skill" (builder's call). If one spec can't be saved, the others found in the same scan are still saved, and the problem is shown in the status banner until that spec saves (builder's call). Existing v1 vaults need no migration: supporting files are simply added to each skill's next version.

### Sidebar grouping

Owner's decisions: group by tool, then type; deleted specs in their own section; each added project folder its own group; tool groups and type subgroups open and close like folders in Obsidian, so a developer skimming the sidebar can see which specs sit in which folder (2026-11-25).

```
Spec Vault
  [ Recent ] [ Folders | Backup ]   (Backup swaps the folder tree for the Backup view)
  ▾ CLAUDE CODE
  │ ▾ 📁 Slash workflows
  │ │   release-notes ✓
  │ │   **review** ↻     (bold name = unread, ↻ waiting to push)
  │ ▾ 📁 Instructions
  │ │   CLAUDE.md 🔒     (locked: Always local)
  ▾ CODEX
  │   ...
  ▸ CURSOR   (closed)
  ▾ DEVIN
  │   ...
  ▾ PROJECTS
  │ ▾ 📁 my-app   (each added folder; inside, its specs)
  │ ▸ 📁 docs-site
  ▸ NO LONGER IN USE   (specs whose source file is gone; history stays viewable)
  [ Backed up to GitHub ✓ / Just now / GitHub settings ]   (centered)
  [ Add folder ]
```

- **Pinned footer** (builder's call): only the folder tree scrolls. The brand and the tiles stay at the top, and the sync footer and Add folder stay at the bottom of the sidebar however many specs there are.

- **Folders:** each tool, Projects and No longer in use is a top-level folder; each type (and each project) inside it is a subfolder. Clicking a folder row opens or closes it; a chevron shows which. Folder rows show no spec counts (owner's decision, 2026-11-25: counts are clutter developers don't need).
- **Tool colors and logos** (owner's decision, 2026-11-25): each tool folder shows that tool's logo next to its name, and uses the tool's main brand color for its indent guide lines and its subfolder icons, so a developer can tell the tools apart at a glance. Projects and No longer in use use a neutral grey folder icon. Logos and colors come from each company's official brand assets and must follow their brand guidelines; the mockup uses colored placeholder badges (CC, Cx, Cu, Dv) and approximate colors.
- **Indentation:** every level is clearly indented further right than the one above it: subfolders sit under their tool's name, and specs sit under their subfolder's name, each with its own guide line in the tool's color, so nesting is clear at a glance.
- **Resizable width** (owner's decision, 2026-11-25, like Windsurf's sidebar): dragging the sidebar's right edge changes its width, between 200 px and 420 px (builder's call), default 260 px. The edge shows a resize cursor, highlights while dragging, and double-clicking it resets the width to 260 px. It can also be focused and resized with the left and right arrow keys, 16 px per press. The width is remembered across launches.
- **Folders stay as the user left them** (owner's decision, 2026-11-25): each folder opens or closes exactly as the user last set it, and that is remembered across launches. On first launch every folder is open except No longer in use.
- **Status icon on each spec** (the lock switch described under GitHub sync): check mark, loading symbol, ✗ or lock (or, while GitHub isn't connected, an outline lock), placed right after the spec's name with a small gap, not pushed to the row's right edge (owner's decision, 2026-11-25).
- **The whole spec row opens the spec** (owner's decision, 2026-11-25): clicking anywhere on a spec's row, not only its name, opens it. The status icon is the exception: it only toggles the lock and does not open the spec. The name stays a real button, so the keyboard works as before.
- **Removing an added project folder** (owner's decision, 2026-11-25): each folder the user added under Projects shows a small trash icon on the right of its row (on hover and on keyboard focus), and right-clicking the row offers "Remove Folder…". Tool folders have neither. Spec Vault asks first (builder's call): "Remove “<folder>” from Spec Vault?", explaining that it stops watching the folder, that its specs move to No longer in use with their history kept, and that nothing in the folder is changed; the buttons are Remove and Cancel, and Cancel is the default. On Remove, Spec Vault stops watching the folder and forgets it, and its specs move to No longer in use with their versions kept (builder's call). A spec that is also found through another watched folder stays where it is (builder's call). The folder and its files are never touched.
- **Unreachable added folders** (owner's decision, 2026-11-26): if an added folder can't be found (moved or deleted), the banner at the top of the window says "Can't reach <folder>. Versions saved so far are kept." with a **Remove folder** button (with a trash icon) to the right of the message that removes it exactly like the trash icon in the sidebar (confirm first; nothing on disk is deleted). This is the only way to remove a folder that has no specs left to show in the sidebar.
- **Dismissing banner messages** (owner's decision, 2026-11-26): every message in the top banner has a close (✕) button at its far left. A dismissed message stays hidden while the problem lasts; if the problem goes away and later comes back, the message shows again (builder's call).
- **Tiles** (owner's decision, 2026-11-26): two tiles sit side by side at the top of the sidebar, with centered labels. **Recent** (the main page, which was called Home) opens the page of all specs, newest first; while that page is open it shows a clay underline and no fill, and is marked as the current page. **Folders | Backup** is a two-part switch: the selected part is raised white on a light tray, so there are never two tiles with the same selected fill. It swaps the scroll area between the folder tree and the Backup view. Which view is open lasts for the session only, not across launches, and choosing Recent leaves it as it is (builder's call). The pinned footer and Add folder stay.
- **Backup tile dot** (owner's decision, 2026-11-26): a small dot after "Backup", hidden from screen readers (the status is part of the button's name, for example "Backup, backing up"): none when everything is backed up; grey while uploading, waiting or pushing ("backing up"); clay while GitHub is not connected or is connecting ("not connected"); red on an error or a pause ("needs attention").
- **Backup view** (owner's decision, 2026-11-26): looks and behaves like the folder tree (same rows, chevrons, indentation and guide lines, and groups open and close the same way), grouped by where each spec stands. Top-level groups, each hidden when empty and in this order: **Locked to this Mac** (grey lock tile; guide line #c9c4b5), **Needs backing up** (clay upload-arrow tile; specs waiting to push and specs that couldn't be backed up; guide line #ecc9b8) and **Backed up · N** (green check tile; guide line #cfdcc0; starts collapsed). Inside each group, the tool folders (Claude Code, Codex, Cursor, Devin, then Projects) with the tool's logo, and the spec rows indented under them. Open and closed groups are remembered for the session, not across launches (builder's call).
  - **Spec rows** are the folder tree's rows: clicking anywhere opens the spec, unread names are bold, and the status icon right after the name locks or unlocks (after confirming). In **Needs backing up**, an upload icon follows the status icon, close beside it (builder's call: the status button is 22 px wide and the upload button 18 px, so the name-to-icon gap stays the same as in Folders).
  - **Notes:** a locked spec that is still on GitHub shows "Removing from GitHub on next backup" under its row; a spec that couldn't be backed up shows "Couldn't back up".
  - **Back up now:** an upload icon right after the "Needs backing up" title, labelled "Back up all now", and the one on each spec both start the full backup straight away, without waiting for the minute. The per-spec icon shows "Back up now" on hover; screen readers hear "Back up now: everything waiting, including <spec name>", so the rows' buttons can be told apart and nobody expects only that spec to go (builder's call). Backing up a single spec on its own is planned for v3 (owner's decision, 2026-11-26).
  - While GitHub isn't connected, one line, "Not backed up yet", with **Connect GitHub** (builder's call: this also covers a connection in progress). Locked specs are still listed.
  - This view replaces the earlier Sync settings view, its Back to folders button, its Push now button and the one-line backed-up summary (replaced, owner's decision, 2026-11-26).
- **Calm footer while backing up** (owner's decision, 2026-11-26): while changes wait or push, or the first upload runs, the footer shows only the centered line "Backing up…" (no spinner, no numbers, no countdown) with **GitHub settings** underneath, laid out like the backed-up footer below. Errors, pauses, sign-in-again and not-connected keep their own footer lines.
- **Backed-up footer** (owner's decision, 2026-11-26): when everything is backed up, the sidebar footer is centered: "Backed up to GitHub" with the check mark to its right, the time of the last backup below it (for example "Just now", refreshed every 30 seconds), and **GitHub settings** underneath. The repo name is shown in GitHub settings rather than in the footer.
- **Unread** (owner's decision, 2026-11-25; replaces v1's orange dot): a spec that changed since the user last opened it shows its name in **bold**, in the sidebar and on the home page, with no extra mark. Screen readers hear "changed since you last opened it". Opening the spec makes the name regular again. The rules for what counts as unread are unchanged from v1.
- Empty tools and empty types are hidden. A spec whose file comes back returns to its normal folder. The home page stays as in v1 (all specs, newest first, with search) and shows the same status icons, which work as the same switch.

### GitHub sync

**Connecting (Settings or a "Connect GitHub" button in the sidebar):**
1. The developer creates an empty private repo on GitHub (the app links to github.com/new and says so).
2. They sign in: the GitHub App device flow by default (the app shows a code and opens github.com/login/device), or "Use a token instead" to paste a fine-grained token limited to that one repo with Contents read and write.
3. If the Spec Vault GitHub App is not yet installed on their account with access to the repo, the app opens GitHub's install page for it and waits; the developer picks the repo there (builder's call: device sign-in alone does not grant repo access).
4. They pick the repo from the repos the signed-in user can reach through the App's installation (with a pasted token, they paste the repo's URL instead).
5. The app checks the repo:
   - **Empty:** it becomes this Mac's library.
   - **A Spec Vault library from this Mac** (its marker file holds this Mac's library ID): syncing resumes.
   - **A Spec Vault library from another Mac, or from this Mac before a reinstall:** the app asks "Continue this library on this Mac?" The dialog's "when" is the time of the repo's latest commit (builder's call). On yes, it downloads the repo into a fresh local library, writes this Mac's ID into the marker, and builds on top of what is there (owner's decision, 2026-11-25). One Mac at a time still applies: the previous Mac, if it is still running, sees the new ID and stops pushing with a plain message. On this dialog, "Choose another repo" cancels the connect flow, because there is no way yet to return to the repo list (builder's call).
   - **Anything else** (a repo with other content and no marker, a repo with branches but no `main` branch, or a repo holding a symlink or submodule link) is refused with a plain explanation, so nobody's work is overwritten (builder's call for the last two).
   - **Public repos are refused** (owner's decision, 2026-11-25): the app checks the repo's visibility and asks for a private one.
6. The first push sends **each spec's full history**, not only its current version (owner's decision, 2026-11-25): the vault's history is replayed into the library in date order, one commit per version, leaving out Always-local specs. A v1 user's backup is complete from day one. Reconnecting after a disconnect sends whatever was recorded in between the same way.

**The library repo** lives in `~/Library/Application Support/Spec Vault/library/`, a git repo the user never needs to see. Its layout is for people, and so Claude or Codex can be pointed at it directly (owner's decision):

```
README.md                         index: every spec with its tool, type and description (generated)
claude-code/skills/release-notes/SKILL.md   (+ the skill's other files)
claude-code/commands/review.md
claude-code/agents/<name>.md
claude-code/CLAUDE.md
claude-code/hooks.json            (the hooks section only)
codex/...   cursor/...   devin/skills/...   devin/rules/...   devin/workflows/...
projects/my-app/claude-code/commands/review.md
no-longer-in-use/claude-code/commands/old-thing.md
.specvault-library                marker with this Mac's library ID
```

Names follow the source files. If two specs would land on the same path (two added project folders both called `my-app`), the later one gets a short suffix (builder's call). Names that differ only in case (`MyApp` and `myapp`) count as the same, since a Mac's disk treats them as one folder (builder's call). When a spec's source file is deleted, its last version moves to `no-longer-in-use/` instead of disappearing from the library, since the library is a backup (builder's call).

**History.** Each vault version of an included spec becomes its own commit in the library, including versions recorded before connecting (see step 6), with the original time and a message like "Updated review (Claude Code)". GitHub history therefore matches the local history, including versions recorded offline (builder's call, serving the owner's requirement that offline history is not lost).

**Batches and timing** (owner's decision: push automatically unless locked):
- The first change after a push starts a batch. About 60 seconds later the batch is committed and pushed. Changes in that minute join the batch. The app shows no countdown and no counts while a batch waits or pushes (owner's decision, 2026-11-26: batch countdowns alarmed users); the sidebar footer says "Backing up…" and the Backup view lists what is waiting under Needs backing up, with **Back up all now**. Error retry countdowns stay, because they explain an error.
- While a spec is in a waiting batch, it shows a **loading symbol**. Clicking it locks the spec, which takes it out of the batch (see Locking below).
- After a successful push, each pushed spec shows a **check mark**.
- Before each push the app checks the repo is still private. If it has been made public, syncing pauses with a plain message until it is private again or another repo is connected (owner's decision, 2026-11-25).
- If GitHub can't be reached (offline, expired sign-in, repo removed), the specs show an **✗** and the sidebar footer says why in plain words. Commits wait in the library and are pushed when GitHub is reachable again, retrying with backoff. An expired or revoked sign-in asks the developer to sign in again: the sidebar footer then shows a "Sign in again" button that reopens the connect dialog (builder's call).
- Retries after GitHub can't be reached come 30 seconds, 1 minute, then every 5 minutes, and the footer says "Can't reach GitHub. Retrying in <n>s." Each GitHub request gives up after 60 seconds. An expired or revoked sign-in says "Sign in to GitHub again to keep backing up." and does not retry on its own. A repo made public is checked again every 5 minutes (builder's call).
- If GitHub refuses a push because it has new commits, Spec Vault fetches and rebuilds once at once. If the push is refused again, or GitHub declines the update itself (branch protection or another server-side rule), it stops with "GitHub refused the push. Check the repo's branch protection settings." and does not retry on its own (builder's call).
- If Spec Vault can't read what is waiting to be backed up (its own vault or library can't be read), the footer shows an error and the message "Spec Vault couldn't check what needs backing up. Retrying in <n>s.", and it tries again on the same 30 s, 1 min, 5 min schedule; once it can read again, the batch starts as usual. It never shows "Backed up" while a version waits (builder's call).
- If the repo on GitHub contains a symlink or a submodule link, Spec Vault never checks it out (a link could lead a write into a tool folder) and pauses with "Your library repo on GitHub contains a link Spec Vault can't safely use (<path>). Remove it on GitHub to keep syncing." It looks again every 5 minutes. Every write into the local library also refuses to go through a link (builder's call, required by the anti-goals).
- Before each push, Spec Vault fetches the repo. Commits made elsewhere that touch no file Spec Vault manages (for example the developer adding a file on github.com) are kept, and the library builds on top of them. If an outside commit changed a file Spec Vault manages, it pauses and shows that file with one choice, "Use my Mac's version", which adds a new commit on top so nothing on GitHub is lost; the developer can also disconnect. It never force-pushes (builder's call). A pause caused by an edit made on GitHub opens the sync-paused panel automatically, on whichever page is open; it can be dismissed and reopened with "See details". The panel shows above every page (builder's call).

**Locking a spec (Always local)** (owner's decision, 2026-11-25: one lock, which also replaces a separate per-push "leave out" choice):
- **The status icon is the switch.** Each spec in the sidebar shows one status icon: a loading symbol (waiting to push), a check mark (on GitHub), an ✗ (couldn't push) or a lock (locked).
- **Confirmation** (owner's decision, 2026-11-26): every place a lock is toggled (the sidebar status icons in Folders and Backup, the home page's status icons, and the viewer's Always local checkbox) first opens a small dialog: "Lock to this Mac?" or "Back up to GitHub?", the spec's name and tool, and a short explanation ("This spec stays on this Mac and won't be backed up. If it's already on GitHub, it's removed on the next backup; earlier versions stay in the repo's history." or "This spec will be backed up to GitHub with the next backup, in about a minute."; while GitHub isn't connected, unlocking says "This spec will be backed up once GitHub is connected." instead, because locks can be changed while disconnected and nothing would back up in a minute (owner's decision, 2026-11-26)), with **Cancel** and **Lock** / **Back up**. Nothing changes until the user confirms; Cancel and Escape leave the spec as it was. The dialog keeps focus inside and returns it to the control that opened it (builder's call).
- **Locks work before connecting** (builder's call): while GitHub isn't connected, an unlocked spec shows an outline lock labelled "Not backed up. Click to keep it on this Mac only", and the viewer still shows the Always local checkbox, so a developer can keep specs out of the first full-history upload. A spec locked while disconnected shows the lock and is left out when GitHub is connected. Clicking a loading symbol, check mark or ✗ locks the spec; clicking a lock unlocks it. Several specs can be switched one after another while a batch waits. The home page rows' icons work the same way, and the viewer has the same switch as an "Always local" checkbox (builder's call, for consistency).
- A locked spec's versions never enter the library, and a waiting version is taken out of the batch.
- Locked specs show the lock icon and a "Local only" tag in the sidebar, home page and viewer, and searching "local" (or the tag text) finds them. The home page search added after v1 matches this tag.
- Locking a spec that is already on GitHub removes it from the library in a new commit. Its earlier versions remain in the repo's history on GitHub; the app says so when it is locked.
- Unlocking a spec adds its current version to the next batch.
- Locking a spec while commits are still waiting to be pushed (for example while offline) removes that spec's waiting versions before the next push, so they never reach GitHub (builder's call, required by the anti-goals).

**Open on GitHub.** The viewer shows "Open on GitHub" for a spec that has been pushed. It opens the spec's file in the repo in the default browser. Hidden for Always-local specs and when no repo is connected.

**GitHub settings** (builder's call): while connected, the sidebar footer shows a small "GitHub settings" link. It opens a dialog naming the connected repo, with "Open repo on GitHub" and "Disconnect GitHub". Disconnecting asks first: "Stop backing up to <repo>? Your specs stay on this Mac." The sync-paused panel also offers Disconnect GitHub.

**Disconnecting** stops pushes and forgets the sign-in. The local vault and library stay, and so does the record of what was last pushed; reconnecting to the same repo resumes from there, while connecting a different repo starts its record fresh (builder's call).

### Visual design

The agreed mockup for v2 is committed in [`docs/design/v2/`](../../design/v2/README.md) (owner's decision, 2026-11-25): one source file per screen, plus a README with the rules for building from it. It was exported from the Spec Vault v2 Mockups canvas (https://claude.ai/artifact/14ndTegy2MnqFxGLgJ24Dz, private to the owner until shared), which the owner reviewed and agreed on 2026-11-25. The files are a visual reference only: where they and this document differ, this document wins, and their sample data and canvas-specific markup are not part of the design. Its screens:

1. **Recent, synced** (the main page, once called Home): the folder sidebar, the list with status icons, "Also used by Devin" and "Local only" tags, and the sync footer.
2. **Backup:** the sidebar view opened with the Backup tile (see Sidebar grouping), with its lock / unlock confirmation (owner's decision, 2026-11-26). There is no batch banner above the pages (the mockup's banner screen is replaced).
3. **Viewer:** Copy, **Open on GitHub**, an "On GitHub · up to date" chip, the **Always local** checkbox (which hides Open on GitHub and explains that earlier versions stay in the repo's history), a "Files in this skill" list showing skipped binary files, and a check mark on each pushed version in the history panel.
4. **Connect GitHub:** a four-step dialog (create a private repo, sign in with a code, give access to the repo, choose it) with "Use a token instead".
5. **Continue this library on this Mac?:** the takeover dialog, showing where the library was last pushed from, when, and how many specs and versions it holds.
6. **Sync paused:** the GitHub edit and the Mac's version side by side, with **Use my Mac's version** and Disconnect GitHub; the sidebar shows ✗ on affected specs and "Sync paused" in its footer.

Look and feel follow v1, plus each tool's brand color and logo in the sidebar (see Sidebar grouping): cream background (#f0eee6), paper panels (#fdfcf8), Newsreader serif for titles, system sans for everything else, clay accent (#d97757) for the brand dot beside "Spec Vault", and #b5562f for primary buttons (which keeps white text readable). Unread specs are shown in bold, not with a dot. Status colors: green check (#3f6b2a), clay loading symbol (#b5562f), red ✗ (#a2321a), grey lock (#4a4740). Every status icon is a real button with a label that says what clicking it does (for example "Waiting to push. Click to lock it to this Mac"), at least 28 px in the sidebar (22 px in the Backup view's Needs backing up group, where an upload icon follows it) and 44 px on the home page.

### Safety and read-only

- Discovery and the vault stay exactly as read-only toward tools as in v1. The only new writes are to Spec Vault's own settings folder (the library repo, sync state) and to the connected GitHub repo.
- Sign-in tokens are never written to the vault, the library, logs or crash reports.

## Left to the builder

- Fine visual details beyond the Visual design section.
- The generated library README's exact content and format.
- Retry and backoff timing, and how sign-in refresh is handled.
- Name sanitizing for library paths and the collision suffix.
- How skipped skill files are listed in the viewer, and whether non-`SKILL.md` text files can be opened read-only there.
- Test strategy, including a fake GitHub remote for tests.

## Open items

- **Owner:** register the Spec Vault GitHub App before release (permissions: repository Contents read and write, Metadata read; device flow enabled; "Expire user authorization tokens" off). Until then the token fallback is the only sign-in.
- **Owner:** confirm Spec Vault may show the Claude Code, Codex, Cursor and Devin logos (each company's brand guidelines), and get the official logo files and colors. If a logo can't be used, that tool keeps a colored badge with its name.
- Verify every Devin and legacy Windsurf path on a real install; Devin's docs are mid-transition from Windsurf.
- Verify the Cursor commands path, still open from v1.
- Let "Choose another repo" return to the repo list instead of cancelling.
- Confirm the exact Octokit calls for listing an installation's repos with a user token (`GET /user/installations/{installation_id}/repositories`) when planning.
