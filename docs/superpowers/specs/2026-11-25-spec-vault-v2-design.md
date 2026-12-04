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

## Future goals

Planned for v3 (owner's decision, 2026-11-26). Kept apart from Non-goals, which are things v2 deliberately won't do, so neither list hides the other (owner's decision, 2026-11-26).

- **Backing up a single spec on its own.** For now every back-up icon starts the full backup, which keeps one push path and one batch.
- **Searching the text inside specs**, showing the matching line under each result. Search covers names, tools and types for now.
- **A CI check that flags pull requests changing the app's behavior without touching the spec**, so the spec can't quietly fall behind the code.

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
- The token is saved in a file in Spec Vault's settings folder that only the user's Mac account can read (permissions 600), not in the Keychain (owner's decision, 2026-12-03). Locking it with a Keychain key made macOS ask for the Mac's password after every install or update of the unsigned app, which scares people off. The token is a fine-grained token limited to one repo, so the trade is small, and it's how `git` and many developer tools keep tokens. A token file saved by an older version, which was locked with the Keychain key, counts as no token: the user connects GitHub once more, and the same repo resumes (builder's call).
- Network use: the update check (v1), GitHub sign-in, and pushes to the connected repo. Nothing else.

## Libraries to build on

Checked 2026-11-25; all are widely used and maintained by the projects that own the protocols. The builder confirms current versions when planning.

- **`isomorphic-git`** (already used by v1's vault): the library repo, commits, `fetch`, fast-forward merge of outside commits, and `push`, with the token supplied through its `onAuth` callback. No system `git` needed.
- **`@octokit/auth-oauth-device`** (GitHub's official Octokit project): the device-flow sign-in for a GitHub App (`clientType: "github-app"`), using only the App's public client ID, no client secret.
- **`@octokit/rest`** or **`@octokit/core`** (official): GitHub's web API for the parts git can't do: checking the App is installed, listing the repos the user can reach through it (`GET /user/installations` and each installation's repositories), and checking whether the repo is private.
- **`isbinaryfile`**: deciding which supporting files in a skill folder are binary and should be skipped.
- **`chokidar`** (already used) for watching the new Devin locations and whole skill folders.

No existing app or library does what Spec Vault's sync does (watch AI tool folders and keep a readable, filtered library on GitHub), so the sync logic itself is Spec Vault's own code.

## Approaches considered (GitHub sync)

1. **A separate, readable "library" git repo on the Mac, pushed with `isomorphic-git` (chosen by the owner).** Spec Vault keeps a second repo in its own settings folder, laid out for people. Included versions are committed there and pushed in batches.
   *For:* the local vault does not change; Always-local specs never enter the pushed history at all; offline work queues up as ordinary commits; other git hosts are easy later.
   *Against:* a second copy of each pushed spec on disk (small text files, in a folder the user never sees).
2. **Push the existing vault repo directly.** Least work, but the vault's layout is internal IDs, and every spec is in its history, so an Always-local spec would still reach GitHub. Ruled out.
3. **Write files through GitHub's web API, with no local repo.** Ruled out by the owner: versions recorded offline would be lost or need a separate fragile queue, and it ties the app to GitHub only.

The owner also considered **redesigning the local vault into the readable layout**. It would not remove the second repo (Always-local specs would still be in the vault's history), it needs a risky migration of every v1 user's only copy of their history, and it makes v2 larger. Kept as a possible later project.

## How scenarios work

Each Design section ends with **Scenarios**: the acceptance criteria for v2, written so a developer new to Spec Vault can see what the app must do. Each has an ID (for example LOCK-03) and reads "given … when … then …". Every scenario has an automated test whose name starts with its ID in brackets (`[LOCK-03] …`), and `test/specScenarios.test.ts` fails when a scenario has no test, so `npm test` is the checklist. A scenario marked "(checked by hand)" can't be automated (real GitHub, real tool installs, how something looks) and is checked by running the app before each pull request. Before a pull request goes to the owner, every scenario passes (owner's decision, 2026-11-26: the spec's behaviors and tests are the builder's acceptance checklist, so the owner reviews a change already shown to meet the spec).

When behavior changes, its scenario changes first, then a failing test, then the code.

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

**Scenarios: discovery**

- **DISC-01 Devin global skills.** Given `~/.config/devin/skills/notes/SKILL.md`, when Spec Vault scans, then "notes" appears under Devin as a slash workflow.
- **DISC-02 Devin global rules.** Given `~/.devin/global_rules.md` and `~/.devin/rules/style.md`, when Spec Vault scans, then both appear under Devin as instructions.
- **DISC-03 Devin global workflows.** Given `~/.codeium/windsurf/global_workflows/deploy.md`, when Spec Vault scans, then "deploy" appears under Devin as a slash workflow.
- **DISC-04 Devin hooks.** Given `~/.config/devin/config.json` with a `hooks` section and other settings, when Spec Vault scans, then one Devin hooks spec holds only the `hooks` section.
- **DISC-05 Devin in projects.** Given an added project folder with `.devin/skills/`, `.devin/rules/`, `.devin/workflows/`, `.devin/hooks.v1.json` or a `hooks` section in `.devin/config.json`, when Spec Vault scans, then each appears in that project's group with the type above.
- **DISC-06 Older Windsurf locations.** Given an added project folder with `.windsurf/skills/`, `.windsurf/rules/*.md`, `.windsurf/workflows/*.md`, `.windsurfrules` or `.windsurf/global_rules.md`, when Spec Vault scans, then each is found as a Devin spec.
- **DISC-07 Shared files appear once.** Given a skill in `~/.agents/skills/` or a `CLAUDE.md` / `AGENTS.md`, when Spec Vault scans, then it appears once, under the tool that owns the location, labelled "Also used by Devin".
- **DISC-08 Whole skill folders.** Given a skill folder with `SKILL.md` and a `scripts/run.sh`, when only `run.sh` changes, then a new version is recorded and it holds both files.
- **DISC-09 Large and binary files skipped.** Given a skill folder holding a file over 1 MB and a binary file, when the skill is saved, then neither is stored and the viewer lists both as skipped.
- **DISC-10 Ignored folders.** Given a skill folder containing `.git/` or `node_modules/`, when the skill is saved, then nothing inside them is read, watched or stored, and each is listed once as "Not saved: ignored folder".
- **DISC-11 File limit.** Given a skill folder with more than 500 supporting files, when it is saved, then the first 500 by path are stored and the rest are listed as "Not saved: too many files in this skill".
- **DISC-12 One bad spec doesn't block the rest.** Given a scan where one spec can't be saved, when the scan finishes, then the other specs are saved and the status banner names the problem until that spec saves.
- **DISC-13 v1 vaults need no migration.** Given a v1 vault whose skills have only `SKILL.md`, when v2 next saves such a skill, then its supporting files are added in that new version and earlier versions are untouched.
- **DISC-14 Tool folders are never written.** Given any scan, save or sync, then no file in a tool's folder is created, changed, moved or deleted.
- **DISC-15 Real installs.** Given real Devin, older Windsurf and Cursor installs, the paths above find their specs (checked by hand; see Open items).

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

**Scenarios: sidebar and footer**

- **SB-01 Grouping.** Given specs from several tools, an added project folder and a spec whose source file is gone, when the sidebar shows Folders, then each tool is a top-level folder with a subfolder per type, Projects holds a folder per added folder, and the gone spec is under No longer in use.
- **SB-02 Folders open and close.** Given a folder row, when the user clicks it, then it opens or closes and its chevron shows which; folder rows never show counts.
- **SB-03 Folders stay as left.** Given the user closed a folder, when the app restarts, then it is still closed; on first launch every folder is open except No longer in use.
- **SB-04 Empty groups hidden.** Given a tool or type with no specs, then it isn't shown; when a gone spec's file comes back, then the spec returns to its normal folder.
- **SB-05 Tool colors and logos.** Given a tool folder, then it shows the tool's badge and its brand color on guide lines and subfolder icons, and Projects and No longer in use use grey.
- **SB-06 Resizable width.** Given the sidebar edge, when the user drags it, then the width changes between 200 and 420 px; double-clicking resets it to 260 px; with the edge focused, left and right arrows change it by 16 px; the width is the same after a restart.
- **SB-07 Pinned footer.** Given more specs than fit, then only the folder tree scrolls; the tiles, the sync footer and Add folder stay in place. That only the tree scrolls is also checked by hand.
- **SB-08 Whole row opens the spec.** Given a spec row, when the user clicks anywhere on it except the status icon, then the spec opens; clicking the status icon only asks to lock or unlock; the name is a button, so Enter opens it from the keyboard.
- **SB-09 Removing an added folder.** Given a folder under Projects, then it shows a trash icon on hover and focus, and right-clicking offers "Remove Folder…"; tool folders have neither. When the user chooses either, then a dialog asks "Remove “<folder>” from Spec Vault?" with Cancel as the default; on Remove, Spec Vault stops watching the folder, its specs move to No longer in use with their versions kept, and nothing on disk changes. The trash icon appearing on hover is also checked by hand.
- **SB-10 A spec found twice stays.** Given a spec found through two watched folders, when one folder is removed, then the spec stays where it is.
- **SB-11 Unreachable folder.** Given an added folder that was moved or deleted, then the banner says "Can't reach <folder>. Versions saved so far are kept." with a Remove folder button that removes it as in SB-09.
- **SB-12 Dismissing banner messages.** Given a banner message, when the user clicks its ✕, then it hides while the problem lasts; when the problem goes away and comes back, then the message shows again.
- **SB-13 Unread in bold.** Given a spec that changed since it was last opened, then its name is bold in the sidebar and on the main page and screen readers hear "changed since you last opened it"; when the user opens it, then the name is regular again.
- **SB-14 Tiles.** Given the sidebar, then Recent and a Folders | Backup switch sit side by side. When Recent is clicked, then the main page opens and Recent is marked current; when Backup or Folders is clicked, then exactly that part is pressed and the scroll area swaps views. Choosing Recent leaves the view as it is, and the view is back to Folders after a restart.
- **SB-15 Backup tile dot.** Given the GitHub state, then the Backup tile shows no dot when everything is backed up, grey while backing up, clay while not connected or connecting, and red on an error or pause, and its accessible name says the same in words ("Backup, backing up").
- **SB-16 Backup view groups.** Given locked, waiting, failed and backed-up specs, when the Backup view opens, then the groups are Locked to this Mac, Needs backing up and Backed up · N, in that order, each hidden when empty, each holding tool folders with the specs under them; Backed up starts collapsed; open and closed groups last for the session only.
- **SB-17 Backup view notes.** Given a locked spec still on GitHub, then its row says "Removing from GitHub on next backup"; given a spec that couldn't be backed up, then its row says "Couldn't back up".
- **SB-18 Back up now.** Given specs waiting, when the user clicks the upload icon after "Needs backing up" ("Back up all now") or on any of its specs, then the full backup starts at once; each spec's button has its own accessible name, "Back up now: everything waiting, including <spec name>".
- **SB-19 Backup view while not connected.** Given GitHub isn't connected, then the Backup view shows "Not backed up yet" with Connect GitHub and still lists locked specs; before the GitHub state is known, that line isn't shown.
- **SB-20 Calm footer while backing up.** Given changes waiting, pushing or the first upload running, then the footer shows only "Backing up…" and GitHub settings, with no spinner, numbers or countdown, and no banner appears at the top of the window.
- **SB-21 Backed-up footer.** Given everything is backed up, then the footer shows "Backed up to GitHub" with a check to its right, the last backup time below (for example "Just now", refreshed every 30 seconds) and GitHub settings.
- **SB-22 Footer problems.** Given GitHub can't be reached, then the footer shows the error with its retry countdown ticking; given an expired sign-in, then "Sign in to GitHub again" with a Sign in again button; given a pause, then "Sync paused" with See details; given no connection, then "Not backed up yet" with Connect GitHub.
- **SB-23 Main page status icons.** Given the main page, then every spec shows the same status icon as the sidebar, and it works as the same lock switch (with confirmation).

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
- Retries after GitHub can't be reached come 30 seconds, 1 minute, then every 5 minutes, and the footer says "Can't reach GitHub. Retrying in <n>s." Each GitHub request gives up after 60 seconds. An expired or revoked sign-in shows "Sign in to GitHub again" in the footer, with a Sign in again button, and does not retry on its own (owner's decision, 2026-11-26: the short title fits the footer). A repo made public is checked again every 5 minutes (builder's call).
- If GitHub refuses a push because it has new commits, Spec Vault fetches and rebuilds once at once. If the push is refused again, or GitHub declines the update itself (branch protection or another server-side rule), it stops with "GitHub refused the push. Check the repo's branch protection settings." and does not retry on its own (builder's call).
- If Spec Vault can't read what is waiting to be backed up (its own vault or library can't be read), the footer shows an error and the message "Spec Vault couldn't check what needs backing up. Retrying in <n>s.", and it tries again on the same 30 s, 1 min, 5 min schedule; once it can read again, the batch starts as usual. It never shows "Backed up" while a version waits (builder's call).
- If the repo on GitHub contains a symlink or a submodule link, Spec Vault never checks it out (a link could lead a write into a tool folder) and pauses with "Your library repo on GitHub contains a link Spec Vault can't safely use (<path>). Remove it on GitHub to keep syncing." It looks again every 5 minutes. Every write into the local library also refuses to go through a link (builder's call, required by the anti-goals).
- Before each push, Spec Vault fetches the repo. Commits made elsewhere that touch no file Spec Vault manages (for example the developer adding a file on github.com) are kept, and the library builds on top of them. If an outside commit changed a file Spec Vault manages, it pauses and shows that file with one choice, "Use my Mac's version", which adds a new commit on top so nothing on GitHub is lost; the developer can also disconnect. It never force-pushes (builder's call). A pause caused by an edit made on GitHub opens the sync-paused panel automatically, on whichever page is open; it can be dismissed and reopened with "See details". The panel shows above every page (builder's call).

**Locking a spec (Always local)** (owner's decision, 2026-11-25: one lock, which also replaces a separate per-push "leave out" choice):
- **The status icon is the switch.** Each spec in the sidebar shows one status icon: a loading symbol (waiting to push), a check mark (on GitHub), an ✗ (couldn't push) or a lock (locked).
- **Confirmation** (owner's decision, 2026-11-26): every place a lock is toggled (the sidebar status icons in Folders and Backup, the home page's status icons, and the viewer's Always local checkbox) first opens a small dialog: "Lock to this Mac?" or "Back up to GitHub?", the spec's name and tool, and a short explanation ("This spec stays on this Mac and won't be backed up. If it's already on GitHub, it's removed on the next backup; earlier versions stay in the repo's history." or "This spec will be backed up to GitHub with the next backup, in about a minute."; while GitHub isn't connected, unlocking says "This spec will be backed up once GitHub is connected." instead, because locks can be changed while disconnected and nothing would back up in a minute (owner's decision, 2026-11-26)), with **Cancel** and **Lock** / **Back up**. Nothing changes until the user confirms; Cancel and Escape leave the spec as it was. The dialog keeps focus inside and returns it to the control that opened it (builder's call).
- **Locks work before connecting** (builder's call): while GitHub isn't connected, an unlocked spec shows an outline lock labelled "Not backed up. Click to keep it on this Mac only", and the viewer still shows the Always local checkbox, so a developer can keep specs out of the first full-history upload. A spec locked while disconnected shows the lock and is left out when GitHub is connected. Clicking a loading symbol, check mark or ✗ locks the spec; clicking a lock unlocks it. Several specs can be switched one after another while a batch waits. The home page rows' icons work the same way, and the viewer has the same switch as an "Always local" checkbox (builder's call, for consistency).
- A locked spec's versions never enter the library, and a waiting version is taken out of the batch.
- Locked specs show the lock icon in the sidebar and on the main page, a "Local only" tag on the main page, and a ticked Always local checkbox in the viewer; searching "local" (or the tag text) on the main page finds them (owner's decision, 2026-11-26: the sidebar rows are tight and the lock already says it).
- Locking a spec that is already on GitHub removes it from the library in a new commit. Its earlier versions remain in the repo's history on GitHub; the app says so when it is locked.
- Unlocking a spec adds its current version to the next batch.
- Locking a spec while commits are still waiting to be pushed (for example while offline) removes that spec's waiting versions before the next push, so they never reach GitHub (builder's call, required by the anti-goals).

**Open on GitHub.** The viewer shows "Open on GitHub" for a spec that has been pushed. It opens the spec's file in the repo in the default browser. Hidden for Always-local specs and when no repo is connected.

**GitHub settings** (builder's call): while connected, the sidebar footer shows a small "GitHub settings" link. It opens a dialog naming the connected repo, with "Open repo on GitHub" and "Disconnect GitHub". Disconnecting asks first: "Stop backing up to <repo>? Your specs stay on this Mac." The sync-paused panel also offers Disconnect GitHub.

**Disconnecting** stops pushes and forgets the sign-in. The local vault and library stay, and so does the record of what was last pushed; reconnecting to the same repo resumes from there, while connecting a different repo starts its record fresh (builder's call).

**Scenarios: connecting**

- **CONN-01 Device sign-in.** Given the connect dialog, when the user signs in, then it shows a code and opens github.com/login/device, and continues once GitHub accepts the code.
- **CONN-02 Token instead.** Given the connect dialog, when the user chooses "Use a token instead" and pastes a token and the repo's URL, then that repo is connected without device sign-in.
- **CONN-03 App not installed.** Given the user signed in but the Spec Vault GitHub App has no access to their repo, then the app opens GitHub's install page and waits, then continues once access is given.
- **CONN-04 Choosing the repo.** Given device sign-in, then the repo list shows the repos the App's installation can reach, and the user picks one.
- **CONN-05 Empty repo.** Given an empty private repo, when it is connected, then it becomes this Mac's library with a marker holding this Mac's ID.
- **CONN-06 This Mac's library.** Given a repo whose marker holds this Mac's ID, when it is connected, then syncing resumes without asking.
- **CONN-07 Continuing another Mac's library.** Given a repo whose marker holds another ID, when it is connected, then "Continue this library on this Mac?" shows where and when it was last pushed and how many specs and versions it holds; on yes, the repo is downloaded, the marker gets this Mac's ID, and new versions build on top; "Choose another repo" cancels.
- **CONN-08 One Mac at a time.** Given this Mac is syncing, when another Mac continues the library, then this Mac stops pushing and says why in plain words.
- **CONN-09 Repos that are refused.** Given a repo with other content and no marker, branches but no `main`, or a symlink or submodule link, when the user picks it, then it is refused with a plain explanation and nothing is pushed.
- **CONN-10 Public repos refused.** Given a public repo, when the user picks it, then it is refused and the app asks for a private one.
- **CONN-11 Full history first.** Given a vault with several versions of several specs, one of them locked, when GitHub is connected, then the first push holds one commit per version, in date order, and none for the locked spec.
- **CONN-12 Catching up after reconnecting.** Given versions recorded while disconnected, when the same repo is reconnected, then those versions are pushed the same way; given a different repo, then its record starts fresh.
- **CONN-13 Real GitHub sign-in.** Given the registered Spec Vault GitHub App, the device sign-in and install steps work against github.com (checked by hand; the App isn't registered yet, see Open items).

**Scenarios: the library repo**

- **LIB-01 Layout for people.** Given specs from each tool and an added project, when they are pushed, then the repo holds them at the paths shown above, a generated README lists every spec with its tool, type and description, and `.specvault-library` holds the marker.
- **LIB-02 Name collisions.** Given two specs that would land on the same path, including names differing only in case, then the later one gets a short suffix.
- **LIB-03 Deleted sources kept.** Given a pushed spec whose source file is deleted, when the next backup runs, then its last version moves to `no-longer-in-use/`.
- **LIB-04 One commit per version.** Given a spec with a new version, when it is pushed, then the commit has the version's original time and a message like "Updated review (Claude Code)".
- **LIB-05 Hooks only.** Given a tool settings file with a hooks section, then the library file holds only that section.

**Scenarios: backing up**

- **BATCH-01 Batches.** Given a push just finished, when a spec changes, then a batch starts and is pushed about 60 seconds later, and other changes in that minute join it.
- **BATCH-02 Status while waiting and after.** Given a spec in a waiting batch, then it shows a loading symbol; after the push succeeds, then it shows a check mark.
- **BATCH-03 Back up now skips the wait.** Given a waiting batch, when the user asks to back up now, then it is pushed at once.
- **BATCH-04 Repo made public.** Given a connected repo that is made public, when the next push is due, then nothing is pushed, syncing pauses with a plain message, it checks again every 5 minutes, and resumes once the repo is private.
- **BATCH-05 GitHub unreachable.** Given GitHub can't be reached, then waiting specs show ✗, the footer says "Can't reach GitHub. Retrying in <n>s.", commits wait in the library, retries come after 30 seconds, 1 minute, then every 5 minutes, each request gives up after 60 seconds, and everything waiting is pushed once GitHub is back.
- **BATCH-06 Expired sign-in.** Given a revoked or expired sign-in, then the footer says "Sign in to GitHub again" with a Sign in again button, waiting versions are kept, and nothing retries on its own.
- **BATCH-07 Push refused.** Given GitHub refuses a push because it has new commits, then Spec Vault fetches, rebuilds and pushes once more; if that is refused too, or GitHub declines the update (for example branch protection), then it stops with "GitHub refused the push. Check the repo's branch protection settings." and doesn't retry on its own.
- **BATCH-08 Can't read what's waiting.** Given Spec Vault's own vault or library can't be read, then the footer says "Spec Vault couldn't check what needs backing up. Retrying in <n>s." on the 30 s, 1 min, 5 min schedule, never "Backed up" while a version waits, and the batch starts as usual once reading works.
- **BATCH-09 Links on GitHub.** Given the repo on GitHub contains a symlink or submodule link, then it is never checked out, syncing pauses with "Your library repo on GitHub contains a link Spec Vault can't safely use (<path>). Remove it on GitHub to keep syncing.", and it looks again every 5 minutes; no write into the local library goes through a link.
- **BATCH-10 Outside commits kept.** Given someone adds a file on github.com that Spec Vault doesn't manage, when the next push runs, then that commit is kept and the push builds on top of it.
- **BATCH-11 Outside edits to managed files.** Given someone edits a file Spec Vault manages on github.com, when the next push runs, then syncing pauses and the sync-paused panel opens on whatever page is showing, with the GitHub edit and the Mac's version side by side; "Use my Mac's version" adds a commit on top so nothing on GitHub is lost; the panel can be dismissed and reopened with See details; Spec Vault never force-pushes.

**Scenarios: locking**

- **LOCK-01 The status icon is the switch.** Given a spec, then its status icon is a loading symbol, check mark, ✗ or lock (an outline lock while not connected), and its label says what clicking does, for example "Waiting to push. Click to lock it to this Mac". How each icon looks is also checked by hand.
- **LOCK-02 Confirm first.** Given any lock control (sidebar in Folders or Backup, main page, or the viewer's Always local checkbox), when the user clicks it, then a dialog asks "Lock to this Mac?" or "Back up to GitHub?" with the spec's name and tool; nothing changes until Lock or Back up is clicked; Cancel and Escape leave the spec as it was; focus stays in the dialog and returns to the control afterwards.
- **LOCK-03 Unlock wording.** Given GitHub is connected, when the user unlocks a spec, then the dialog says "This spec will be backed up to GitHub with the next backup, in about a minute."; given it isn't connected, then it says "This spec will be backed up once GitHub is connected."
- **LOCK-04 Locks before connecting.** Given GitHub isn't connected, then unlocked specs show an outline lock labelled "Not backed up. Click to keep it on this Mac only"; when a spec is locked now and GitHub is connected later, then the first upload leaves it out.
- **LOCK-05 Locked specs never leave the Mac.** Given a locked spec, then none of its versions enter the library or any pushed commit; when a spec in a waiting batch is locked, then it is taken out of the batch.
- **LOCK-06 Locking a spec already on GitHub.** Given a pushed spec, when it is locked, then the next backup removes it from the library in a new commit, its earlier versions stay in the repo's history, and the app says so.
- **LOCK-07 Unlocking.** Given a locked spec, when it is unlocked, then its current version joins the next batch.
- **LOCK-08 Locking while commits wait.** Given commits waiting to be pushed (for example while offline) that include a spec, when that spec is locked, then its waiting versions are removed before the next push and never reach GitHub.
- **LOCK-09 Local only tag.** Given a locked spec, then the main page shows it with a "Local only" tag, and searching "local" there finds it.
- **LOCK-10 Always local in the viewer.** Given the viewer, when the user ticks or unticks Always local and cancels the dialog, then the checkbox goes back to how it was.

**Scenarios: viewer and settings**

- **VIEW-01 Open on GitHub.** Given a pushed spec, then the viewer shows Open on GitHub, which opens the spec's file in the repo in the browser; given a locked spec or no connected repo, then the button isn't shown.
- **VIEW-02 Up to date chip.** Given a spec whose current version is on GitHub, then the viewer shows "On GitHub · up to date".
- **VIEW-03 Files in this skill.** Given a skill with supporting and skipped files, then the viewer lists its files and marks the skipped ones with the reason.
- **VIEW-04 Pushed versions marked.** Given a spec's history, then each version that has been pushed shows a check mark.
- **SET-01 GitHub settings.** Given GitHub is connected, when the user opens GitHub settings, then the dialog names the repo and offers Open repo on GitHub and Disconnect GitHub; Disconnect first asks "Stop backing up to <repo>? Your specs stay on this Mac."
- **SET-02 Disconnecting.** Given GitHub is connected, when the user disconnects, then pushes stop and the sign-in is forgotten, while the vault, the library and the record of what was pushed stay.
- **SET-03 Disconnect from a pause.** Given syncing is paused, then the sync-paused panel also offers Disconnect GitHub.

### Visual design

The agreed mockup for v2 is committed in [`docs/design/v2/`](../../design/v2/README.md) (owner's decision, 2026-11-25): one source file per screen, plus a README with the rules for building from it. It was exported from the Spec Vault v2 Mockups canvas (https://claude.ai/artifact/14ndTegy2MnqFxGLgJ24Dz, private to the owner until shared), which the owner reviewed and agreed on 2026-11-25. The files are a visual reference only: where they and this document differ, this document wins, and their sample data and canvas-specific markup are not part of the design. Its screens:

1. **Recent, synced** (the main page, once called Home): the folder sidebar, the list with status icons, "Also used by Devin" and "Local only" tags, and the sync footer.
2. **Backup:** the sidebar view opened with the Backup tile (see Sidebar grouping), with its lock / unlock confirmation (owner's decision, 2026-11-26). There is no batch banner above the pages (the mockup's banner screen is replaced).
3. **Viewer:** Copy, **Open on GitHub**, an "On GitHub · up to date" chip, the **Always local** checkbox (which hides Open on GitHub and explains that earlier versions stay in the repo's history), a "Files in this skill" list showing skipped binary files, and a check mark on each pushed version in the history panel.
4. **Connect GitHub:** a four-step dialog (create a private repo, sign in with a code, give access to the repo, choose it) with "Use a token instead".
5. **Continue this library on this Mac?:** the takeover dialog, showing where the library was last pushed from, when, and how many specs and versions it holds.
6. **Sync paused:** the GitHub edit and the Mac's version side by side, with **Use my Mac's version** and Disconnect GitHub; the sidebar shows ✗ on affected specs and "Sync paused" in its footer.

Look and feel follow v1, plus each tool's brand color and logo in the sidebar (see Sidebar grouping): cream background (#f0eee6), paper panels (#fdfcf8), Newsreader serif for titles, system sans for everything else, clay accent (#d97757) for the brand dot beside "Spec Vault", and #b5562f for primary buttons (which keeps white text readable). Unread specs are shown in bold, not with a dot. Status colors: green check (#3f6b2a), clay loading symbol (#b5562f), red ✗ (#a2321a), grey lock (#4a4740). Every status icon is a real button with a label that says what clicking it does (for example "Waiting to push. Click to lock it to this Mac"), at least 28 px in the sidebar (22 px in the Backup view's Needs backing up group, where an upload icon follows it) and 44 px on the home page.

### Logo, splash and share image

The app icon from v1 (concept A1, "Tilted drop": a coral folder with a white page dropping into it, on cream; source `assets/icon/icon.svg`) is also used in three more places (owner's decision, 2026-11-26). The agreed mockup is [`docs/design/logo/placements.html`](../../design/logo/placements.html); where it and this section differ, this section wins.

- **Splash screen.** When the app opens, the icon's folder and page appear on the cream background without the rounded tile. The page drops into the folder while "Spec Vault" fades in below it in Newsreader, both at the same time, taking about 0.6 seconds. The owner chose this over the page dropping first and the name appearing after (about 1.3 seconds) so the splash isn't a burden on someone opening the app to work (owner's decision, 2026-11-26). It replaces v1's cursive "Spec Vault" written out by a pen, and the Great Vibes font is no longer bundled (builder's call). As in v1, the splash plays while the startup scan runs. Once both the animation and the scan are done, the splash fades out while the main page fades in behind it and grows slightly, from 98% to full size, over about 0.3 seconds, so the whole splash takes about 0.9 seconds when the scan is quick (owner's decision, 2026-11-26, chosen over the logo shrinking into the sidebar). The main page takes clicks as soon as it starts to appear. A click or a key press while the page is dropping skips the rest of the drop; the main page still waits for the startup scan (builder's call). If the system's "Reduce motion" setting is on, the icon and name appear still, the splash doesn't wait for an animation, and the main page replaces it without the fade.
- **README header.** The README opens with the icon centered above the name, then the line "Every version of your AI specs, saved in a vault **you** own." with "you" in bold, then a "Download for Mac" link to the Releases page. There is no tile listing the supported tools (owner's decision, 2026-11-26).
- **Share image.** `assets/social/social-preview.png` (1280 × 640) is the picture shown when the repo link is shared: the icon on the left, and on the right "Spec Vault" in Newsreader, "Every version of your AI specs, saved in a vault **you** own." and, in clay, "For Claude, Codex, and More · Free for Mac" (owner's decision, 2026-11-26, including the capital M). Its source is `assets/social/social-preview.html`. GitHub doesn't read this image from the repository, so the owner uploads it in the repo's Settings → General → Social preview once the repo is public; GitHub doesn't offer that setting on a private repo.
- The sidebar keeps the coral dot beside "Spec Vault" for now.

**Scenarios**

- **BRAND-01 Splash.** Given the app opens, then the splash shows the icon's folder and page and the name "Spec Vault", and the main page appears only once both the 0.6-second animation and the startup scan are done, whichever finishes last. How it moves is also checked by hand.
- **BRAND-02 Reduced motion.** Given "Reduce motion" is on, when the app opens, then the splash doesn't wait for the animation, and the main page replaces it without a fade as soon as the startup scan is done.
- **BRAND-03 Crossfade into the main page.** Given the animation and the startup scan are done, then the main page appears behind the splash and takes clicks, and the splash fades out over 0.3 seconds and is then removed. How the fade and the slight growth look is also checked by hand.
- **BRAND-04 Skip.** Given the page is still dropping, when the user clicks or presses a key, then the splash stops waiting for the animation, and the main page appears as soon as the startup scan is done.

### Safety and read-only

- Discovery and the vault stay exactly as read-only toward tools as in v1. The only new writes are to Spec Vault's own settings folder (the library repo, sync state) and to the connected GitHub repo.
- Sign-in tokens are never written to the vault, the library, logs or crash reports.

**Scenarios: safety**

- **SAFE-01 Tokens stay secret.** Given a sign-in token, then it is never written to the vault, the library, logs or crash reports, and it is saved only in a file that just the user's Mac account can read, with no Keychain prompt. Crash reports are also checked by hand.
- **SAFE-02 Network use.** Given normal use, the only network traffic is the update check, GitHub sign-in and pushes to the connected repo (checked by hand).
- **SAFE-03 Look and feel.** Given the app, it matches the Visual design section and the committed mockup (checked by hand).

## Left to the builder

- Fine visual details beyond the Visual design section.
- The generated library README's exact content and format.
- Retry and backoff timing, and how sign-in refresh is handled.
- Name sanitizing for library paths and the collision suffix.
- How skipped skill files are listed in the viewer, and whether non-`SKILL.md` text files can be opened read-only there.
- Test strategy beyond the scenarios, including a fake GitHub remote for tests.

## Open items

- **Owner:** register the Spec Vault GitHub App before release (permissions: repository Contents read and write, Metadata read; device flow enabled; "Expire user authorization tokens" off). Until then the token fallback is the only sign-in.
- **Owner:** confirm Spec Vault may show the Claude Code, Codex, Cursor and Devin logos (each company's brand guidelines), and get the official logo files and colors. If a logo can't be used, that tool keeps a colored badge with its name.
- Verify every Devin and legacy Windsurf path on a real install; Devin's docs are mid-transition from Windsurf.
- Verify the Cursor commands path, still open from v1.
- **Owner:** upload `assets/social/social-preview.png` in the repo's Settings → General → Social preview when the repo goes public. GitHub doesn't show that setting on this private repo (checked 2026-11-26).
- Open: whether the sidebar should show the app icon instead of the coral dot beside "Spec Vault".
- Let "Choose another repo" return to the repo list instead of cancelling.
- Confirm the exact Octokit calls for listing an installation's repos with a user token (`GET /user/installations/{installation_id}/repositories`) when planning.
