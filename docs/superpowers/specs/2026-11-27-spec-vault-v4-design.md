# Spec Vault v4: search inside specs, one-spec backup, and a cleaner sidebar

Status: approved by the owner, 2026-11-27. Date: 2026-11-27. Builds on the v1, v2 and v3 designs: what they established still holds unless this document changes it. Read them only when you need that earlier behavior.

## Intent and why

The owner used the app end to end on 2026-11-27 and listed what got in the way. v4 fixes that list and builds two features held over from v2. Each change makes the app easier to start using and to keep using (the project's rule: customer experience and adoption drive decisions).

v4 covers only these (owner's decision, 2026-11-27):

1. **Search inside a spec's text**, showing the matching line under each result. Until now, search covered only names, tools and types.
2. **Backing up one spec on its own**, for "I just made an important edit and want it safe now". The other waiting specs keep their usual timer (owner's decision, 2026-11-27).
3. **The owner's list from using the app:**
   - no bold names (unread marks)
   - "No longer in use" becomes **Deleted**, with a way to delete specs from Spec Vault
   - status icons at the right edge of the sidebar
   - icons on the tiles, and a code-brackets icon for Projects
   - a search box in place of the Recent tile
   - aligned top edges across the window
   - spinning waiting icons
   - a spinner on the Backup tile while backing up
   - a lock that keeps GitHub's copy
   - no semicolons in anything the user reads
   - the app logo beside the name
   - a lighter sidebar footer
   - a slim viewer toolbar with icon buttons, and a Version history panel that can be hidden and resized

Merging the v1 to v3 specs and the spec-drift CI check are not part of v4 (owner's decision, 2026-11-27).

## Goals

- Find a spec by anything written inside it, from one search box that is always in the sidebar.
- Back up one spec right now without waiting for or pushing anything else.
- Make the Mac copy and the GitHub copy easy to reason about. Spec Vault only ever decides what is pushed **from now on**. It never takes away a copy that is already on GitHub because the user locked or deleted a spec (owner's decision, 2026-11-27).
- A calmer, tidier sidebar. Nothing the user can click sits right against a spec's name.

## Non-goals (v4)

- Writing anything into a tool's or project's folders. Spec Vault stays read-only toward them (owner's decision, 2026-11-27, restating v2). There is no restore. "Getting a spec back" means Copy.
- Removing or rewriting anything on GitHub when a spec is locked or deleted (owner's decision, 2026-11-27). The user can delete files on github.com themselves.
- Searching earlier versions. Search reads each spec's latest version only (builder's call: that is what someone looking for "my spec about X" wants, and it keeps results to one per spec).
- Regular expressions or fuzzy matching in search.

## Anti-goals

Failures even if they technically work. All of v2's anti-goals still apply.

- Locking or deleting a spec removes or changes a file on GitHub.
- Backing up one spec pushes another spec's versions, or resets the other specs' timer.
- A search result shows a spec the user deleted with the x button.
- Text appears in search results from a version that isn't the spec's latest.

## Constraints

Everything in the v2 and v3 constraints. The look and wording follow the approved v4 mockup (see Visual design).

## Approaches

The how was proposed by the builder. The owner approves it with this document.

- **Locks and the x button share one rule: "GitHub keeps what it has".**
  - *Chosen:* the backup keeps a list of library files it must leave alone. A locked spec's file stays at its last pushed content. A file whose spec was deleted with the x button stops being managed by Spec Vault at all. One rule means one place enforces "never removes from GitHub".
  - *Rejected:* handling locks and deletes separately. That is simpler at first, but the guarantee would then live in two places that can drift apart.
- **Backing up one spec reuses how locked specs are left out.**
  - *Chosen:* a backup already skips locked specs. "Back up this spec now" runs a backup at once that leaves out every spec except the chosen one.
  - *Rejected:* a separate push path for one spec. It means more code and a second way for a push to go wrong.
- **Search reads the latest versions on the fly.**
  - *Chosen:* the main process searches the latest version of each spec as the user types. Libraries are small (hundreds of files), so it is instant without an index.
  - *Rejected:* a search index. It would pay off only at thousands of specs.
- **Where search lives.** Two options were mocked up:
  - *A:* Search as a third tile beside Folders and Backup.
  - *B (chosen, owner's decision, 2026-11-27):* a search box at the top of the sidebar.

  B leaves the tiles to switch only the sidebar, which removes the odd mix of a page button next to a sidebar switch. It also makes in-text search easy to find.
- **Where the logo goes.**
  - *Chosen (owner's decision, 2026-11-27):* right of "Spec Vault".
  - *Rejected:* left of the name.

## Design

### Search

- **Search box.** A search box sits at the top of the sidebar, under "Spec Vault", above the Folders | Backup switch. It replaces the Recent tile (owner's decision, 2026-11-27).
  - The box has a magnifier icon, the placeholder "Search specs" and a "⌘K" hint at its right.
  - Clicking it or pressing ⌘K anywhere in the app focuses it.
  - While the search page is open, its border shows the clay accent.
- **The search page.** This is the main page, which v2 called Recent.
  - With the box empty, its heading is "Recent" and it lists every spec newest first, as before.
  - Typing in the box opens this page from any page, including the viewer. Keys typed elsewhere are not sent to the box (builder's call: Copy and other shortcuts keep working). The heading becomes “Results for “<query>””, and the list narrows as the user types.
  - Clearing the box shows Recent again. Escape in the box clears it (builder's call).
  - The box stays visible even when there are no specs. The page then shows "No specs found yet" as in v1 (builder's call, since the box is now part of the sidebar's frame).
- **What matches.** Matching ignores case and is plain text, with no patterns. A spec matches when the query appears in any of these:
  - its name, tool or type label
  - its tags ("Locked", "Deleted", "Also used by <tool>")
  - the text of its latest version. For a skill, that includes its other saved text files, not only `SKILL.md` (builder's call: a script or checklist is part of the skill).
- **The matching line.**
  - Under each result whose text matched, one line shows the line number and the first matching line, with the match highlighted in a soft clay mark.
  - A long line is shortened around the match.
  - If the match is in a skill file other than `SKILL.md`, the file name comes before the line number (builder's call).
  - A result that matched only by name, tool, type or tag shows no line.
- **Order and opening.** Results stay newest first. Clicking a result opens the spec.
- **No match.** The page says "No specs match “<query>”."
- **Speed.** Results update as the user types, within about 200 ms for a library of 1,000 specs (builder's call). Typing waits for a short pause (about 100 ms) before searching (builder's call).
- **No unread marks.** Names are never bold here either (see Sidebar).

**Scenarios: search**

- **SRCH-01 Search box.** Given any page, when the user presses ⌘K or clicks the sidebar's search box, then the box is focused. When they type, then the search page opens with the heading “Results for “<query>””. When they clear the box or press Escape in it, then the heading is "Recent" and every spec is listed newest first.
- **SRCH-02 What matches.** Given specs whose name, tool, type, tag or latest text contains the query in another case, then each one is listed. Given a spec whose earlier version contains the query but whose latest doesn't, then it isn't listed.
- **SRCH-03 The matching line.** Given a spec whose text matches, then its result shows the line number and the first matching line with the match highlighted. Given a match in a skill's other file, then the file name comes first. Given a match only in the name, then no line is shown.
- **SRCH-04 Locked and deleted specs.** Given a locked spec and a deleted spec, then the search page shows them with a "Locked" and a "Deleted" tag, and searching "locked" or "deleted" finds them.
- **SRCH-05 No match.** Given a query nothing matches, then the page says "No specs match “<query>”."
- **SRCH-06 Speed.** Given 1,000 specs, when the user types, then results update within about 200 ms (checked by hand).

### Sidebar

- **Logo** (owner's decision, 2026-11-27). The app icon's folder and page, without the rounded tile, sit to the right of "Spec Vault", about 26 px tall and centered on the name. This replaces the coral dot and settles v2's open item about it.
- **Projects icon** (owner's decision, 2026-11-27). The top-level Projects group shows code brackets (`</>`) in the same grey (#8a867b) instead of a folder. The sidebar already has a folder icon on every type and every project, so the group needed its own mark. Each project inside it keeps its folder icon, since it is a folder on the Mac. Chosen over a briefcase, a stack, a git branch, a terminal, a repo book and a box.
- **Tiles with icons** (owner's decision, 2026-11-27).
  - The Folders | Backup switch works as in v2, but each part now has an icon before its label: a folder for Folders and the upload arrow for Backup.
  - A part shrinks slightly (to 95%) while pressed, so a click always shows (builder's call, from the owner's note that re-clicking Recent did nothing visible).
- **The Backup tile's state.**
  - While changes wait or push, or the first upload runs, the Backup tile's upload arrow becomes the spinning icon. It no longer shows the grey dot (owner's decision, 2026-11-27).
  - While GitHub isn't connected (or connecting), the tile shows no dot (owner's decision, 2026-12-01: the footer's Connect GitHub already says so). The red dot (needs attention) stays as in v2.
  - **Empty while not connected** (owner's decision, 2026-12-01). While GitHub isn't connected, the Backup view shows nothing at all: no "Not backed up yet", no Connect GitHub and no locked specs. Connecting is offered once, in the footer. Locked specs are still shown under Folders (builder's call). Before the GitHub state is known, it is empty too.
  - When everything is backed up, the tile shows the arrow and no dot.
  - The button's accessible name still says the state in words.
- **Status icons at the right edge** (owner's decision, 2026-11-27, replacing v2's "right after the name").
  - In Folders and in the Backup view, each spec row's status icon sits at the row's right edge. The space between the name and the icon is empty, so clicking near the end of a name opens the spec instead of starting the lock dialog.
  - In Needs backing up, the upload icon sits just left of the status icon.
  - A long name is shortened with an ellipsis before it reaches the icons.
  - Icon sizes are unchanged from v2.
  - The trash icon on a Projects folder and the x on Deleted rows sit at the same right edge.
- **No unread marks anywhere** (owner's decision, 2026-11-27). No spec name is bold, in the sidebar or on the search page, and screen readers no longer hear "changed since you last opened it". The search page is newest first, so recent changes are already at the top, and the bold read as noise. This retires v1's unread rules (reversed, owner's decision, 2026-11-27). The builder removes the code that tracks read state (builder's call).
- **Spinning waiting icon** (owner's decision, 2026-11-27). The waiting icon is a clay arc that turns once about every 0.9 seconds, wherever it appears (sidebar, search page, Backup tile). When macOS's "Reduce motion" setting is on, it stays still (builder's call: Reduce motion is a choice the user made). The footer stays calm text ("Backing up…") as in v2.
- **Lighter, one-line footer** (owner's decisions, 2026-11-27 and 2026-12-01, chosen from the mockup).
  - A thin line separates the footer from the folder tree. There are no boxes.
  - **One line in every backup state** (owner's decision, 2026-12-01): the status on the left and its one action on the right, as a clay text link (#b5562f, semibold, underlined on hover). **Add folder** sits below, full width. The left text wraps onto more lines when the sidebar is narrow. The action never shrinks or overlaps it.

    | State | Left | Right |
    |---|---|---|
    | Not connected | Not backed up yet | Connect GitHub |
    | Connecting | Connecting to GitHub | Continue |
    | Backing up (waiting, pushing, first upload) | Backing up, with animated dots | GitHub settings |
    | Backed up | Backed up ✓ and the last backup time (for example "Just now"), muted | GitHub settings |
    | Can't reach GitHub, push refused, can't check | the error message | GitHub settings |
    | Sign in again | Sign in to GitHub again | Sign in again |
    | Sync paused | Sync paused | See details |

  - "Backed up to GitHub" is now "Backed up", because the link beside it already says GitHub (owner's decision, 2026-12-01). The repo name no longer shows under an error (it's in GitHub settings).
  - **Dots.** While backing up, the dots after "Backing up" appear one at a time (".", "..", "...", then start over), about 0.4 seconds each, in a space kept for them so the words don't move (owner's decision, 2026-11-27). Screen readers hear "Backing up…" once. With "Reduce motion" on, it shows a still "Backing up…" (builder's call).
  - **Colors.** Status text is the normal text color, the check mark green, the time muted. A failure's message is red (#a2321a): "Can't reach GitHub. Retrying in <n>s.", "GitHub refused the push…", "Spec Vault couldn't check what needs backing up…", "Sync paused" and "Sign in to GitHub again". "Not backed up yet" isn't a failure and stays muted.
  - **Add folder** is a full-width outline button: a 1 px dashed border in clay (#b5562f, owner's decision, 2026-11-27), 8 px corners, no fill, a folder icon before the label, 12 px text, 34 px tall.
- **Top edges line up** (owner's decision, 2026-11-27). The top of the sidebar's search box, the search page's heading, the viewer's toolbar and the "Version history" heading start at the same height (within 1 px), so the window reads as one grid.

**Scenarios: sidebar**

- **SB-27 Search box replaces Recent.** Given the sidebar, then it shows the search box above a Folders | Backup switch and no Recent tile. When Folders or Backup is clicked, then exactly that part is pressed and the scroll area swaps views. The view is back to Folders after a restart.
- **SB-28 Tile icons and Backup state.** Given the switch, then Folders shows a folder icon and Backup an upload arrow. Given changes waiting or pushing, then the Backup tile shows the spinning icon and no dot. Given not connected or connecting, then it shows no dot. Given an error or pause, then a red dot shows. Given everything backed up, then it shows no dot. In each case, its accessible name says the state in words ("Backup, backing up", "Backup, not connected").
- **SB-29 Icons at the right edge.** Given the sidebar in Folders and in Backup, then every spec row's status icon, every Projects folder's trash icon and every Deleted row's x end at the scroll area's right edge (within 4 px), and a long name ends in an ellipsis before them. This is checked in a real browser (`test/layout/`).
- **SB-30 No unread marks.** Given a spec that changed since it was last opened, then its name is regular weight in the sidebar and on the search page, and nothing says "changed since you last opened it".
- **SB-31 Logo beside the name.** Given the sidebar, then the app icon shows to the right of "Spec Vault", and no coral dot is shown.
- **SB-33 One-line footer.** Given each backup state in the table above, then the footer shows that state's text on the left and that action on the right as a link on the same row, with no box, and Add folder below as a dashed outline button with a folder icon. Given everything backed up, then the left reads "Backed up" with a green check and the time. Given an error, a pause or sign in again, then the message is red. Given a narrow sidebar, then the left text wraps and never overlaps the action (also checked in a real browser, `test/layout/`). How it looks is also checked by hand.
- **ANIM-02 Backing up dots.** Given changes waiting or pushing, then the footer shows "Backing up" with dots added one at a time in a kept space, the words don't move, and its accessible text is "Backing up…". Given "Reduce motion" is on, then it shows a still "Backing up…". How it moves is also checked by hand.
- **SB-35 Backup view while not connected.** Given GitHub isn't connected, or its state isn't known yet, then the Backup view is empty: no text, no Connect GitHub and no spec rows.
- **SB-34 Projects icon.** Given an added project folder, then the Projects group row shows the grey code-brackets icon, not a folder, and each project inside it shows a folder icon.
- **SB-32 Top edges line up.** Given the search page, then the top of the sidebar's search box and of the page heading are within 1 px. Given the viewer, then the search box, the viewer's toolbar and "Version history" are within 1 px. This is checked in a real browser (`test/layout/`).
- **ANIM-01 Spinning waiting icon.** Given a waiting spec, then its status icon is the spinning clay arc. Given "Reduce motion" is on, then it doesn't turn. How it turns is also checked by hand.

### Deleted

**One place for specs whose original is gone** (owner's decision, 2026-11-27). The top-level folder "No longer in use" is renamed **Deleted**, everywhere it appears. That includes the sidebar, the scenarios that name it and the folder in the library repo (see Library repo).

- A note sits at the top of the group: "Previous saved versions still exist" (owner's wording, 2026-11-27: for a removed project the files still exist, so "gone" would be wrong)
- Deleted holds two kinds of specs:
  - **Specs whose file was deleted in its tool.** They are listed directly under Deleted.
  - **Specs from a project folder the user removed.** They are grouped under a folder named after the project.

  Project folders come first, then the loose specs, each sorted by name (builder's call).
- As in v2, Deleted uses a grey icon (a trash can), starts closed on first launch, and a spec whose file comes back returns to its normal folder.
- **Why keep them.** The README promises your work survives deleting the original file. Keeping deleted specs is that promise.
- **Getting a spec back.** Open it and use Copy. Spec Vault stays read-only toward tools and projects (owner's decision, 2026-11-27).

**Viewer for a deleted spec.**
- A note above the text says one of these:
  - "The original file was deleted. Every saved version is still here. Use Copy to get it back."
  - for a removed project, "You removed this project folder. Every saved version is still here. Use Copy to get it back."
- There is no Always local checkbox and no Open on GitHub button. Version history works as usual.

**Search page.** Deleted specs show a "Deleted" tag, replacing v1's "source removed", and no status icon.

**Removing a project folder** (owner's decision, 2026-11-27).
- How to start it is unchanged from v2: the trash icon on its row, or right-click → Remove Folder….
- The dialog:
  - title: “Remove “<folder>”?”
  - body: "Spec Vault stops watching this folder. Nothing in the folder changes." then "Its specs move to Deleted, and their history stays on GitHub." While GitHub isn't connected, the last sentence is "Its specs move to Deleted." (builder's call).
  - buttons: Remove and Cancel, with Cancel the default.
- On Remove, the folder leaves Projects, and its specs appear under Deleted in a folder with the project's name, with all versions kept.
- A spec also found through another watched folder stays where it is (v2).
- Re-adding the same folder brings its specs back to Projects with their history (builder's call: a spec's identity is its path).
- v3's rule for project folders that aren't among the added folders (SB-24) now puts their specs under Deleted in the same way.

**Deleting from Spec Vault with the x button** (owner's decision, 2026-11-27).
- **Where it shows.** Every row under Deleted, both specs and project folders, has an x at its right edge. It shows on hover and on keyboard focus, like the Projects trash icon. Its label is "Delete <name> from Spec Vault".
- **The dialog.**
  - title: “Delete “<name>” from Spec Vault?”
  - subtitle: "Spec" or "Project and its specs"
  - body: “It’s removed from Spec Vault.” then, while GitHub is connected, “The copy on GitHub stays as it is.” (owner's decision, 2026-11-27)
  - buttons: **Delete**, in red, and **Cancel**, the default.
- **On Delete.** The spec, or every spec in that project folder, is removed:
  - The sidebar, the search page and search results no longer show it.
  - Its files are removed from the vault in a new vault commit. Its earlier versions stay in the vault's own git history, because erasing them would mean rewriting that history and risking every other spec's (owner's decision, 2026-11-27). Its lock setting is forgotten (builder's call).
  - A project folder under Deleted disappears when its last spec is deleted.
- **GitHub keeps its copy** (owner's decision, 2026-11-27).
  - Nothing is committed to the library repo for this.
  - The file on GitHub stays exactly as it is, and Spec Vault stops managing it. If someone later edits it on github.com, the edit is kept like any outside file, with no pause.
  - The generated library README stops listing it, since Spec Vault no longer manages it. The file itself stays (builder's call: the README lists what Spec Vault manages).
- **If the original comes back.** If the deleted file reappears in its tool later, Spec Vault finds it again at the same path, so it returns with its earlier versions in Version history (owner's decision, 2026-11-27: a consequence of keeping the history).

**Scenarios: deleted**

- **DEL-01 Deleted group.** Given a spec whose source file is gone, then the sidebar shows it under Deleted (not "No longer in use"), below the note "Previous saved versions still exist", and the viewer says "The original file was deleted. Every saved version is still here. Use Copy to get it back." with no Always local checkbox and no Open on GitHub.
- **DEL-02 Removing a project folder.** Given a folder under Projects, then it shows a trash icon on hover and focus, and right-clicking offers "Remove Folder…". Tool folders have neither. When the user chooses either, then a dialog titled “Remove “<folder>”?” explains what happens, with Cancel as the default. On Remove, Spec Vault stops watching the folder, and its specs appear under Deleted in a folder named after the project, with their versions kept. Nothing on disk changes. While GitHub isn't connected, the dialog leaves out the GitHub sentence.
- **DEL-03 Deleting a spec.** Given a spec under Deleted, then an x shows on hover and focus. When the user clicks it, then a dialog asks “Delete “<name>” from Spec Vault?” with Cancel as the default. On Delete, the spec is gone from the sidebar, the search page and results, and its files leave the vault. The library repo gets no commit, and the spec's file on GitHub is unchanged.
- **DEL-04 Deleting a project.** Given a removed project under Deleted, when the user clicks its x and confirms, then every spec in it is deleted as in DEL-03, and the folder disappears.
- **DEL-05 After the x, GitHub's copy is outside Spec Vault.** Given a spec deleted with the x that was on GitHub, when someone edits that file on github.com, then the next backup keeps the edit and doesn't pause.
- **DEL-06 The original comes back.** Given a spec deleted with the x, when its source file reappears, then the spec shows again in its normal folder with its earlier versions and the new one in Version history.
- **DEL-07 Library folder.** Given a pushed spec whose source file is deleted, when the next backup runs, then its last version moves to `deleted/`. Given an existing library with a `no-longer-in-use/` folder, then the first v4 backup moves it to `deleted/` in one commit.

### Locking keeps GitHub's copy

**What locking means now** (owner's decision, 2026-11-27, reversing v2). Locking a spec means **new edits stay on this Mac**. The copy already on GitHub stays as it is. Locking no longer removes it from the repo. The reason for the reversal: removing the copy surprised the owner, and a lock should only stop future pushes.

- **A spec already on GitHub.** When it is locked, the library keeps its file at the last pushed content, and no commit removes it. Versions recorded while it's locked never enter the library (v2's LOCK-05 still holds for them).
- **A spec never pushed.** It is never pushed, as before.
- **Unlocking.** The spec's latest version goes in the next backup as one commit. Versions recorded while it was locked are not pushed one by one (owner's decision, 2026-11-27).
- **Locking while commits wait.** If the spec has commits waiting (for example while offline), they are still removed before the next push (v2's LOCK-08). GitHub keeps whatever it last received.
- **Edits on GitHub to a locked spec's file** are kept without pausing backups, since the user asked Spec Vault to leave that file alone. On unlock, the Mac's latest version is pushed as a new commit on top, so the GitHub edit stays in the repo's history (builder's call, matching v2's "Use my Mac's version").
- **Locked and then deleted.** If a locked spec's source file is deleted, its file on GitHub stays where it is. It doesn't move to `deleted/` (builder's call: locked means GitHub's copy is left alone).
- **Open on GitHub.** The button stays hidden for locked specs, as in v2 and the mockup.

**Wording** (owner's decision, 2026-11-27).
- **Lock dialog.**
  - title: "Lock to this Mac?"
  - body: "New edits stay on this Mac and aren’t backed up." When the spec has a copy on GitHub, a second line adds "The copy already on GitHub stays as it is." (builder's call: that sentence would be wrong for a spec never pushed).
  - buttons: **Cancel** and **Lock**.
- **Unlock dialog.**
  - title: "Back up to GitHub?"
  - body: "Your latest version goes up in the next backup." While GitHub isn't connected: "Your latest version is backed up once GitHub is connected."
  - buttons: **Cancel** and **Back up**.
  - The mockup's title "Back up again?" was not used (builder's call): "again" is wrong for a spec that was locked before it was ever pushed.
- **Backup view.**
  - The group "Locked to this Mac" is now just **Locked**.
  - A note under the group's specs says "New edits stay on this Mac. GitHub keeps the last backed-up copy."
  - The per-row note "Removing from GitHub on next backup" and v3's "…the current copy is removed on the next backup" are gone, since nothing is removed.
  - "Couldn't back up" stays.
- **Viewer.** Next to a ticked Always local, it says "New edits stay on this Mac. GitHub keeps the last backed-up copy." If the spec was never pushed, it says only "New edits stay on this Mac." (builder's call).
- **Search page.** The tag "Local only" becomes "Locked", matching the group name.

**Scenarios: locking**

- **LOCK-12 Locking keeps GitHub's copy.** Given a pushed spec, when it is locked and then edited, then no backup removes or changes its library file, and none of the new versions enter the library.
- **LOCK-13 Lock and unlock wording.** Given a pushed spec, when the user locks it, then the dialog says "New edits stay on this Mac and aren’t backed up." and "The copy already on GitHub stays as it is.". Given a spec never pushed, then only the first sentence shows. When the user unlocks with GitHub connected, then it says "Your latest version goes up in the next backup.". When they unlock while not connected, then it says "Your latest version is backed up once GitHub is connected."
- **LOCK-14 Locked wording elsewhere.** Given a locked spec that was pushed, then the Backup view's Locked group says "New edits stay on this Mac. GitHub keeps the last backed-up copy." and the viewer says the same next to Always local. Given a locked spec never pushed, then the viewer says "New edits stay on this Mac."
- **LOCK-15 Unlock sends the latest only.** Given a pushed spec edited three times while locked, when it is unlocked and the backup runs, then the library gets one commit, holding the latest version.
- **LOCK-16 Locked, then deleted.** Given a locked spec that is on GitHub, when its source file is deleted, then its library file stays at the same path and content.

### Back up one spec now

(owner's decision, 2026-11-27: "I just made an important edit and want it safe now".)

- **Where it is.** In the Backup view's Needs backing up group, each spec's upload icon backs up **only that spec**, right away.
  - It shows "Back up this spec now" on hover.
  - Screen readers hear "Back up <name> now".
- **Back up all.** The group's own upload icon ("Back up all now") still backs up everything waiting, as in v2.
- **What gets pushed.** All of that spec's waiting versions, as one commit per version with their original times, as usual.
  - The other waiting specs stay in their batch, and the batch's one-minute timer is not reset.
  - The spec's commits come before the others' in the library. Each commit keeps its version's time (builder's call: commit order follows push order).
- **While a push is running.** The chosen spec goes up in a push right after it (builder's call).
- **Same safety rules as Back up all now.** It never skips a check. While syncing is paused (an edit on GitHub, a public repo, a link in the repo) or GitHub can't be reached, it does exactly what Back up all now does in that state (builder's call). Needs backing up isn't shown while GitHub isn't connected, so neither button is.
- **A path already on GitHub.** If the spec's path holds a file Spec Vault no longer manages (for example a spec deleted with the x whose original came back), the spec gets a suffixed path as in v2's LIB-02. Spec Vault never overwrites a file it doesn't manage (builder's call).
- **While it runs.** The spec's icon keeps spinning, the footer says "Backing up…", and the spec shows the check mark when its push succeeds.
- **If it fails.** The spec shows ✗, and the usual retry schedule applies to everything waiting (builder's call).
- **Deleted specs.** A deleted spec that still has versions waiting is listed under Needs backing up and can be backed up the same way. Once backed up, deleted specs aren't listed in the Backup view (builder's call).

**Scenarios: one spec**

- **ONE-01 Back up one spec.** Given specs A and B waiting, when the user clicks A's upload icon, then A's waiting versions are pushed at once, and B stays waiting and is pushed when the original timer ends. A's button is named "Back up A now".
- **ONE-02 Back up all now.** Given specs waiting, when the user clicks the upload icon after "Needs backing up", then everything waiting is pushed at once.
- **ONE-03 During a push.** Given a push is running, when the user backs up one spec that isn't in it, then that spec is pushed right after, on its own.
- **ONE-04 Backup view groups.** Given locked, waiting, failed and backed-up specs, when the Backup view opens, then the groups are Locked, Needs backing up and Backed up · N, in that order, each hidden when empty. Backed up starts collapsed. A deleted spec appears only while it has versions waiting.

### Viewer toolbar and Version history

**Nothing wraps into the title** (owner's decision, 2026-11-27). In a narrow window, the title and its buttons used to wrap onto extra lines. The viewer now follows what Notion, Obsidian and Apple Notes do: the actions live in a slim toolbar above the spec, apart from the title.

- **Toolbar.** One row, 32 px tall, at the top of the viewer.
  - On the left, where the spec lives: tool › type (› project), in muted text, shortened with an ellipsis if space runs out. A deleted spec also shows its "Deleted" tag there.
  - On the right, icon buttons, 32 px square, each with a tooltip and an accessible name:
    - **Copy** ("Copy this version"). After copying, its icon briefly turns into a green check and its tooltip says "Copied".
    - **Open on GitHub** (the GitHub mark), shown under the same rules as before.
    - **Version history** (a clock).
  - The toolbar is the viewer row that lines up with the sidebar's search box (see Top edges line up).
- **Title.** The spec's name is its own line under the toolbar, in the serif heading. A long name wraps as a heading, and no button sits beside it. The old "type · tool" line under the title is gone, because the toolbar says it.
- **Hiding Version history.** The clock button shows or hides the panel on the right.
  - While the panel shows, the button looks pressed, and its tooltip says "Hide version history". Otherwise it says "Show version history".
  - With the panel hidden, the spec's text takes the full width.
  - The choice applies to every spec and is remembered across launches. The panel shows by default, so new users find the history, which is the app's core value (builder's call).
  - If an older version is open when the panel is hidden, the viewer goes back to the current version (builder's call: an older version shown without the panel that picked it would be confusing).
- **Resizable width** (owner's decision, 2026-11-27, like the left sidebar's in v2). Dragging the panel's left edge changes its width.
  - The width is between its minimum and 420 px, with a default of 200 px (owner's decision, 2026-11-27: 270 px was too wide). The minimum is the width at which the "Version history" heading fits on one line with the panel's padding, about 164 px (owner's decision, 2026-11-27). The builder measures it from the heading, not as a fixed number, so it stays right if the font or padding changes (builder's call). Below about 180 px, a label too long for the panel (like “Updated in Claude Code”) ends in an ellipsis and shows in full on hover. The heading, the time and the ✓ always show in full (builder's call).
  - The edge shows a resize cursor and highlights while dragging.
  - Double-clicking the edge resets it to 200 px.
  - It can also be focused and resized with the left and right arrow keys, 16 px per press.
  - The width is remembered across launches.
  - Resizable, remembered panels are standard practice in apps like VS Code, Obsidian and Finder, so this isn't a bad practice. The limits keep either panel from squeezing the spec's text (builder's call).
- **The left sidebar** stays resizable as in v2 (SB-06: 200 to 420 px, default 260 px, remembered across launches).
- **Always a right sidebar** (owner's decision, 2026-11-27). Version history is always a column on the right, beside the text, never over it. A builder's call to open it over the text in narrow windows was reversed, because the owner had agreed on a right sidebar.
  - When the window is short of room, the panel narrows toward its minimum width first, so the spec's text keeps at least 320 px. Dragging either sidebar's edge stops where the text would go under 320 px, so neither sidebar can cover or squeeze the text (owner's decision, 2026-11-27). Its saved width comes back when there is room again (builder's call).
- **Minimum window size** (builder's call). The window can't be made shorter than 440 px, or narrower than the left sidebar plus 320 px of text plus Version history's minimum width when it shows, and never narrower than 760 px. So the sidebar, the text and Version history always fit side by side. The minimum updates as the panels are resized or Version history is hidden.

**Scenarios: viewer toolbar and Version history**

- **VIEW-05 Toolbar.** Given the viewer, then a toolbar above the title shows tool › type on the left and the Copy, Open on GitHub (when pushed) and Version history icon buttons on the right, each with its accessible name. The title has no buttons beside it. When the user clicks Copy, then the shown version is copied and the button briefly shows a check with "Copied".
- **VIEW-06 Hide version history.** Given a wide window, when the user clicks the clock, then the panel hides and the button is no longer pressed. When they click it again, then the panel shows. After a restart, then the panel is as they left it. On first launch, then it shows.
- **VIEW-07 Hiding while an older version is open.** Given an older version is shown, when the user hides the panel, then the viewer shows the current version.
- **VIEW-08 Always a right sidebar.** Given a window where the full panel width would leave the text under 320 px, then Version history is still a column on the right, narrowed (not below its minimum), and the text is at least 320 px wide. Nothing is drawn over the text. When the window widens, then the saved width comes back. This is checked in a real browser (`test/layout/`).
- **VIEW-10 Resizable Version history.** Given the panel, when the user drags its left edge, then it stops where the text would go under 320 px, and otherwise its width changes between the minimum and 420 px, and at the minimum the "Version history" heading is on one line and not cut off, and each entry shows its time in full. Double-clicking the edge resets it to 200 px. With the edge focused, the left and right arrows change it by 16 px. After a restart, then the width is the same.
- **VIEW-09 Nothing wraps into the title.** Given the narrowest window (760 px) and a long spec name, then the toolbar is one row 32 px tall, and its buttons stay on that row. This is checked in a real browser (`test/layout/`).

### Wording: no semicolons

Nothing the user reads uses a semicolon (owner's decision, 2026-11-27: short separate sentences read more easily). Every message in the app, the README and the library README Spec Vault generates on GitHub is split into sentences. Commit messages and error text passed through from git or GitHub are not covered (builder's call). The builder sweeps every existing string, not only the ones v4 adds.

**Scenarios: wording**

- **WORD-01 No semicolons.** Given every screen, dialog, banner, footer state and tooltip the app can show, then none of their visible text or accessible names contains a semicolon.

### Library repo

- The folder for deleted specs is `deleted/` (was `no-longer-in-use/`). An existing library's folder moves there in one commit on the first v4 backup (builder's call, so the repo matches the app). Removed projects' specs move to `deleted/projects/<project>/…`.
- Locked specs' files and files of specs deleted with the x are left exactly as they are (see above).

### Replaced scenarios

These earlier scenarios describe behavior v4 changes. Their tests are rewritten under the new IDs, and nothing tests the old IDs again. Lines below start with the bare ID so `test/specScenarios.test.ts` can read them: it treats a replaced ID as retired, so it needs no test and no test may name it (builder's call).

- SB-09, replaced by DEL-02
- SB-13, replaced by SB-30
- SB-14, replaced by SB-27
- SB-15, replaced by SB-28
- SB-16, replaced by ONE-04
- SB-17, replaced by LOCK-14
- SB-18, replaced by ONE-01 and ONE-02
- SB-19, replaced by SB-35
- SB-21, replaced by SB-33
- LOCK-03, replaced by LOCK-13
- LOCK-06, replaced by LOCK-12
- LOCK-09, replaced by SRCH-04
- LOCK-11, replaced by LOCK-14
- LIB-03, replaced by DEL-07

Other earlier scenarios that name "No longer in use" (SB-01, SB-03, SB-05, SB-24) now read "Deleted". Their tests change only that name.

### Visual design

The approved mockup is [`docs/design/v4/index.html`](../../design/v4/index.html), with its rules in [`docs/design/v4/README.md`](../../design/v4/README.md) (owner's approval, 2026-11-27). Where it and this document differ, this document wins. The differences are the unlock title, and "Reduce motion" stopping the spinner instead of slowing it.

The mockup draws three screens more simply than the app. These are shortcuts, not changes, and the app keeps its current look for them (owner's decision, 2026-11-27):
- **The search page's list** stays one white card with rounded corners (v1/v2 `.rows`). Only the heading, the tags and the matching line are new.
- **The spec's text** stays on the white page with a soft shadow (v1's document-style viewer). Only the toolbar, the title line and the notes above the text are new.
- **Version history entries** stay as v2 built them: grouped under day headings, each showing the time, a ✓ when pushed and "· Current", with the label below, on the white panel.

Look and feel are otherwise v2's (colors, fonts, sizes). SAFE-03 now checks against this mockup.

### README

The README changes with v4, and its screenshots are updated to match the new sidebar:
- "Find any spec" describes the sidebar search box and searching inside specs. The `find-a-spec.gif` is recorded again.
- The locking paragraph says a lock keeps GitHub's copy and only stops new edits.
- It describes Deleted, removing a folder, the x button and "Back up this spec now".
- It has no semicolons.

## Left to the builder

- Fine visual details beyond the mockup.
- How search reads and caches the latest versions, as long as it meets SRCH-02 and SRCH-06.
- How the backup tracks the files it must leave alone.
- How WORD-01 finds every visible string (for example, rendering each screen and state in tests).

## Open items

- Jumping to the matching line when a search result is opened: a possible later step.
- Still open from v2 and v3 (GitHub App registration, tool logos, real installs, releases, the required check): unchanged.
