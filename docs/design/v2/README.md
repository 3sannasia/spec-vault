# Spec Vault v2 mockup

The agreed UI mockup for v2, exported from the design canvas on 2026-11-25. The design it shows is described in [the v2 spec](../../superpowers/specs/2026-11-25-spec-vault-v2-design.md) (see Sidebar grouping and Visual design).

## Rules for anyone building from these files

1. **Visual reference only.** These files show how the screens look and behave. They are not code to copy into the app.
2. **The spec wins.** Where a mockup and the v2 spec differ, follow the spec. For example, the mockup starts with some folders closed, but the spec says folders open or close as the user last left them.
3. **Don't copy the format or the sample data.** The canvas's own tags and helpers (`<x-dc>`, `sc-for`, `sc-if`, `renderVals`, `support.js`) are not part of the design, and neither is the made-up content: spec names such as `deploy-checklist`, "42s", "you/spec-library", "WDJB-MJHT", and the CC, Cx, Cu and Dv badges, which stand in for each tool's real logo. Build with the app's own React components and real data.

## The files

These files only render inside the design canvas. Opened on their own, they are plain markup, still readable for exact colors, sizes, spacing and wording.

| File               | Screen                                                                                                                                                               |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Main.dc.html`     | Home, synced                                                                                                                                                         |
| `Batch.dc.html`    | The Backup view in the sidebar while changes are backing up (opened with the Backup tile); click a status icon to see the lock / unlock confirmation                 |
| `Viewer.dc.html`   | Spec viewer with Copy, Open on GitHub, Always local and skill files                                                                                                  |
| `Connect.dc.html`  | Connect GitHub dialog                                                                                                                                                |
| `Continue.dc.html` | "Continue this library on this Mac?" dialog                                                                                                                          |
| `Conflict.dc.html` | Sync paused after an edit on GitHub                                                                                                                                  |
| `Sidebar.dc.html`  | The shared sidebar: the Recent / Folders / Backup tiles, tool folders, colors, indentation, status icons, the Backup view, the lock confirmation and the sync footer |
| `canvas.json`      | How the screens are laid out on the canvas                                                                                                                           |
