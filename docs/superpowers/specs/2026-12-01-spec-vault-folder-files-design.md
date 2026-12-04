# Spec Vault: choose which files an added folder brings in

Status: approved by the owner, 2026-12-01, with the mockup in docs/design/folder-files/. Date: 2026-12-01. Builds on the v1 to v4 designs: what they established still holds unless this document changes it.

## Intent and why

The owner keeps a folder of Grok bot routines, each a plain `.md` file. Adding that folder today says "No spec files found directly inside grok-routines", because Spec Vault only recognizes the paths each known tool uses (`.claude/`, `.cursor/rules/` and so on). The owner wants those routines versioned and backed up like any other spec, but not every Markdown file in the folder, since a `README.md` isn't a spec (owner's request, 2026-12-01).

So adding a folder now shows its Markdown files with checkboxes, ticked by default, and only the ticked files go into Spec Vault. This opens Spec Vault to specs from tools it doesn't know yet, which makes it worth adopting for people whose prompts live in plain folders.

## Goals

- Add any folder of Markdown specs in one step, with the right files ticked already.
- Never back up a file the user didn't choose, and never silently miss a new one: Spec Vault asks about each new file (owner's decision, 2026-12-01).
- Change the choice later without removing and re-adding the folder.

## Non-goals

- Picking files for the tool folders in the home folder (`~/.claude` and the like). They stay automatic.
- File types other than Markdown (owner's decision, 2026-12-01: `.md` and `.mdc` only).
- Writing anything into the folder. Spec Vault stays read-only toward it.

## Anti-goals

- A README, changelog or licence ending up on GitHub as a "spec" because the user clicked through.
- A new routine sitting unsaved without the user knowing.
- Specs a known tool already finds in a project changing behaviour, or vanishing because of this list.

## Approaches

Where Spec Vault asks about new files found later (owner's decision, 2026-12-01: A).

- **A. A banner at the top of the window (chosen).** "2 new files in grok-routines." with Review and Skip. It reuses the banner spot that already says "Can't reach <folder>", and it is hard to miss, so a new routine doesn't stay unsaved for long.
- B. A "New files" group inside the project's sidebar folder, with tick and skip icons per row. Easy to miss while working in another folder, and a new kind of row.
- C. A "2 new" badge on the project row. Quietest and easiest to miss, and it breaks the v2 rule that folder rows show no counts.

What happens to new files (owner's decision, 2026-12-01): **ask each time**, chosen over adding them automatically unless unticked, and over ignoring them until ticked.

## Design

### Choose files dialog

**When it shows.** After the user picks a folder with Add folder, Spec Vault scans it as today.

- **Code projects stay as they are** (owner's decision, 2026-12-01). If a known tool's specs are found (for example `CLAUDE.md` at the top, or `.claude/commands/review.md`), the folder is added as today with today's notice, and no list opens. A code project's `docs/` can hold dozens of plans and notes, and listing them all ticked, then asking about every new one, would make Add folder noisy for its main use.
- **Plain folders get the list.** If no known tool's specs are found and the folder holds Markdown files, the dialog opens. If it holds none, the folder is added with today's notice ("No spec files found directly inside <folder>. Choose the project folder itself."). It still gets a file choice with nothing in it, so Markdown files added to it later are asked about (builder's call, matching older plain folders below).
- **Markdown files** are `.md` and `.mdc` files in the folder and its subfolders (owner's decision, 2026-12-01). Folders whose name starts with a dot, `node_modules`, files inside another added folder, and files over 1 MB are skipped (builder's call: dot-folders are where known tools keep their specs, a file belongs to the innermost added folder that holds it, and the 1 MB limit matches skill files).
- **At most 500 files** are listed, the first 500 by path, with "Showing the first 500 files." under the list (builder's call, so adding a huge folder like `~/Documents` by mistake stays usable).

**What it shows.**

- Title: “Choose files from “<folder>””.
- Under the title: "Ticked files are saved and backed up. Spec Vault asks about new files when they appear."
- A **Select all** checkbox, then one row per file with a checkbox and its path inside the folder (for example `daily/news-digest.md`), sorted by path. The list scrolls inside the dialog.
- **Ticked by default:** every file, except README, CHANGELOG, LICENSE, CONTRIBUTING and CODE_OF_CONDUCT files (any case, at any depth), which start unticked (owner's decision, 2026-12-01).
- **Select all** is on when every file is ticked, off when none is, and shows a dash when some are. Clicking it ticks every file, or unticks every file if all were ticked (builder's call: a three-state box, so it never claims all are ticked while a README isn't). With a README in the folder it therefore starts with a dash. This needs the owner's look in the mockup (see Open items).
- Buttons: **Add folder** (default) and **Cancel**. Cancel adds nothing, as if the folder picker had been cancelled (builder's call). Add folder works with nothing ticked: the folder is then watched, and new files are still asked about.

**On Add folder.** The folder is added. Ticked files become specs under Projects › <folder>, with their first version saved. Spec Vault remembers the unticked ones as **skipped**, so it doesn't ask about them again. The notice says "Added <folder>: found N specs." The folder now has a **file choice**.

### New files

- **Which folders ask.** Only folders with a file choice: plain folders added through the dialog, and code projects where the user has saved Choose Files… once (builder's call: choosing files is the sign the user wants that folder's Markdown watched).
- **What counts as new.** A Markdown file in such a folder that is neither ticked nor skipped, and that no known tool finds. Files that existed when the choice was made are never "new", since the dialog already covered them.
- **Banner.** While a folder has new files, the top banner says "<N> new files in <folder>." ("1 new file in <folder>.") with **Review** and **Skip** buttons on its right, like the Remove folder button on the "Can't reach" banner. When several folders have new files, it shows the folder whose file appeared first, and the next one after that is handled (builder's call: one decision at a time).
- **Review** opens the Choose files dialog listing only the new files, ticked by the same rules. Its title is “New files in “<folder>””, and its default button is **Add files**. Ticked files become specs, and unticked ones are skipped. Cancel closes the dialog and leaves the banner as it was.
- **Skip** marks every new file in that folder as skipped, with no dialog. They can be ticked later in Choose files.
- **Until it is handled**, a new file isn't saved or backed up. The banner comes back after a restart (builder's call, the decision is not lost).
- A new file that is deleted before the user decides stops counting as new.
- Renaming or moving a chosen file counts as deleting it and adding a new one: the old name goes to Deleted with its history, and the banner asks about the new name (builder's call, matching how v4 treats renames).

### Choosing files later

- Right-clicking any added folder under Projects offers **Choose Files…** above Remove Folder… (owner's decision, 2026-12-01). Tool folders don't have it.
- It opens the Choose files dialog with every listable Markdown file in the folder, and the button is **Save**.
  - In a folder with a file choice: included files are ticked, skipped files unticked, and new files ticked by the usual rules.
  - In a code project that has no file choice yet, every file starts unticked (builder's call, so opening the list never adds a pile of docs by accident). Under the title it says "<N> specs from Claude Code, Cursor… are added automatically." so the user knows those aren't missing. Saving gives the folder a file choice, even with nothing ticked.
- **Ticking** a skipped file makes it a spec. If it was a spec before, it comes back with its history (a spec's identity is its path, as in v4).
- **Unticking** an included file takes it out of Spec Vault the way a deleted file leaves: it moves to Deleted with every version kept, loose like a file deleted from a project that is still added (builder's call, matching today's Deleted). Its viewer note says "You took this file out of Spec Vault. Every saved version is still here. Use Copy to get it back." Changes to the file on disk are no longer saved. Nothing on GitHub is removed (v4's rule: GitHub keeps what it has).
- The list never includes files a known tool finds, so the automatic specs can't be unticked here (builder's call). Those leave the way they do today, by removing the folder.

### Where these specs show

- **Sidebar.** Under Projects › <folder>, mixed in with the automatic specs and sorted by name like them. The name is the path inside the folder without `.md` or `.mdc`, for example `daily/news-digest` (builder's call, so two `notes.md` files in different subfolders stay apart).
- **Label.** These specs belong to no known tool. Where the app shows a tool and type (the home page and the viewer's toolbar), they show **Markdown** with a plain document icon in the neutral grey (#8a867b), instead of a tool logo (builder's call, shown in the mockup).
- **Everything else** works as for any spec: versions on each change, search inside text, lock, back up now, Deleted when the file is deleted, and back with its history when it returns.
- **Library on GitHub.** `projects/<folder>/markdown/<path inside the folder>`, for example `projects/grok-routines/markdown/daily/news-digest.md` (builder's call, the same shape as `projects/<folder>/claude-code/…`). The library README lists them with the type "Markdown".

### Removing a folder

Removing an added folder works as in v4, and its chosen specs go to Deleted with the rest. Spec Vault forgets that folder's ticked and skipped lists (builder's call). Adding the folder again opens the Choose files dialog fresh, and files that were specs before come back with their history.

### Settings

`settings.json` keeps, for each folder with a file choice, the paths that are included and the paths that are skipped, relative to the folder (builder's call). Folders added before this change have no file choice.

- An older folder where no known tool finds specs (like a Grok folder added before, which said "No spec files found") gets a file choice with empty lists on first start, so the banner asks about each of its Markdown files (builder's call: that's the folder this feature is for, and nothing is saved without asking).
- An older code project stays as it is until the user saves Choose Files….

### Demo

`npm run start:demo` gains a `projects/grok-routines` folder that is not added yet: three routines in two subfolders and a `README.md`. It lets the owner try Add folder on a realistic folder (builder's call).

### Scenarios

- **PICK-01 Listing on add.** Given a folder with `daily/news-digest.md`, `weekly/recap.mdc`, `README.md`, `.notes/x.md`, `node_modules/a/b.md` and a 2 MB `big.md`, when the user adds it, then the Choose files dialog lists `README.md`, `daily/news-digest.md` and `weekly/recap.mdc` only, sorted by path.
- **PICK-02 Default ticks.** Given that dialog, then both routines are ticked, `README.md` is unticked, and Select all shows a dash. The same holds for `changelog.md`, `LICENSE.md`, `CONTRIBUTING.md` and `CODE_OF_CONDUCT.md` in any folder depth or case.
- **PICK-03 Select all.** Given some files ticked, when the user clicks Select all, then every file is ticked and Select all is on. When they click it again, then every file is unticked and Select all is off.
- **PICK-04 Add saves only ticked files.** Given the dialog with the routines ticked and README unticked, when the user clicks Add folder, then both routines appear under Projects › <folder> with one version each, README is not saved, and the notice says "Added <folder>: found 2 specs."
- **PICK-05 Cancel adds nothing.** Given the dialog, when the user clicks Cancel, then the folder isn't added and nothing is saved.
- **PICK-06 Code projects stay as they are.** Given a folder with `CLAUDE.md`, `.claude/commands/review.md` and `docs/plan.md`, when it is added, then no dialog shows, the notice is "Added <folder>: found 2 specs.", and when `docs/next.md` appears later, no banner shows.
- **PICK-07 Nothing to list.** Given a folder with no known tool's specs and no listable Markdown files, when it is added, then no dialog shows and the notice is today's "No spec files found…".
- **PICK-08 New file banner.** Given a folder with a file choice, when `new-routine.md` appears in it, then the banner says "1 new file in <folder>." with Review and Skip, and the file is not saved.
- **PICK-09 Review.** Given that banner, when the user clicks Review, ticks the file and clicks Add files, then it becomes a spec and the banner goes away. If they untick it instead, it is skipped and not asked about again.
- **PICK-10 Skip.** Given that banner, when the user clicks Skip, then the file is skipped, the banner goes away, and the file shows unticked in Choose files.
- **PICK-11 Banner survives a restart.** Given a new file not yet handled, when the app restarts, then the banner shows again.
- **PICK-12 Choose files later.** Given an added folder, when the user right-clicks it, then the menu offers Choose Files… above Remove Folder…, and a tool folder offers neither. Unticking an included spec and clicking Save moves it to Deleted with its versions kept and the note above, and later edits to the file aren't saved. Ticking it again brings it back with its history.
- **PICK-13 Choose files in a code project.** Given the code project from PICK-06, when the user opens Choose Files…, then `docs/plan.md` is listed unticked and the dialog says "2 specs from Claude Code are added automatically." When they tick it and Save, then it becomes a spec, and from then on new Markdown files in that folder raise the banner.
- **PICK-14 Older added folders.** Given a folder added before this change where no known tool finds specs and that holds `routine.md`, when the app starts, then the banner asks about `routine.md`. Given an older code project, then no banner shows.
- **PICK-19 Removing forgets the choice.** Given an added folder with a skipped README, when it is removed and added again, then the dialog opens with the usual default ticks.
- **PICK-20 Nested folders and limits.** Given an added folder `notes` and, inside it, another added folder `notes/grok`, then `notes`' list leaves out every file under `notes/grok`. Given a folder with 600 Markdown files, then the list shows the first 500 by path and says "Showing the first 500 files."
- **PICK-21 Renames.** Given a chosen `a.md`, when it is renamed to `b.md`, then `a` moves to Deleted with its history and the banner asks about `b.md`.
- **PICK-15 Labels.** Given a chosen spec, then the home page and the viewer show "Markdown" with the grey document icon, and its sidebar name is its path without the extension.
- **PICK-16 Library path.** Given a chosen spec `daily/news-digest.md` in `grok-routines`, when it is backed up, then the library holds it at `projects/grok-routines/markdown/daily/news-digest.md`, and the README lists it as Markdown.
- **PICK-17 Read only.** Given any dialog, banner or save, then no file in the added folder is created, changed, moved or deleted.
- **PICK-18 The owner's Grok folder.** Given the owner's real Grok routines folder, when they add it, then the routines are ticked and the README isn't (checked by hand).

## Left to the builder

- The dialog's size, the list's maximum height, and the banner's layout follow the existing dialogs and banner. The mockup sets them.
- How new files are noticed: the existing watcher on added folders, widened to Markdown files.
- The settings field names and shape.

## Open items

- Select all's dash when a README starts unticked: the owner asked for Select all to be on by default. The mockup shows the dash for the owner to confirm or change.
