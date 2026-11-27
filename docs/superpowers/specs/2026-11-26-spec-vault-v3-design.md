# Spec Vault v3: fixes from the v2 end-to-end test

Status: draft for approval. Date: 2026-11-26. Builds on the v1 and v2 designs; everything in them still holds unless this document changes it.

## Intent and why

The first end-to-end test of `main` (2026-11-26, at `8f0e6aa`) passed all 442 unit tests. The running app still had a layout bug that no unit test could catch, because jsdom has no layout. The test also found a state the sidebar can't get out of. v3 fixes both, and makes the hand checks before a pull request specific enough to catch this kind of bug.

There is no automated end-to-end suite (owner's decision, 2026-11-26). The unit tests already cover the main process, including real pushes to a local git server, and every screen's behavior, so a Playwright suite would mostly repeat them. What only the running app shows is a short list: real layout, motion, and the packaged app launching. That list is cheaper to check by hand when a change touches it than to automate and maintain.

The v2 spec's Future goals (backing up a single spec, searching the text inside specs, a CI check for spec drift) are also planned for v3 and will move here when they are designed.

## Fixes

Each fix adds or tightens a scenario, so the same bug fails a check next time.

- **Sidebar footer pushed off-screen (restores SB-07).** When the folder tree is taller than the window, the tree doesn't scroll. The whole sidebar grows instead, and the backup footer and Add folder fall below the bottom of the window.
  - Cause: `.app` (`src/renderer/styles.css:122`) is a grid with no row size, so its row grows to the sidebar's content and `.side` is never held to the window height.
  - Fix: give the grid a single `minmax(0, 1fr)` row (builder's call).
  - Why it got through: the automated SB-07 tests only check which elements sit inside the scroll area. The layout itself is SB-07's "(checked by hand)" part, and that check wasn't done with a full or short window. "Checking the running app" below says exactly what to try.
- **A project folder that is neither watched nor removable.** On the test Mac, the sidebar listed "Spec Vault Test" under Projects with three normal specs.
  - The folder no longer existed and wasn't in the added folders (`settings.json`). There was no "Can't reach" banner, and the specs weren't under No longer in use.
  - Its trash icon and Remove Folder… did nothing: `removeFolder` rejects it as "Not an added folder" (`src/main/ipc.ts:137`), and the sidebar swallows the error (`src/renderer/components/Sidebar.tsx:154`, `:168`).
  - How it got there is unknown. Most likely another build or copy rewrote `settings.json`.

  v3 behavior:
  - On every startup scan, a spec whose project folder isn't among the added folders moves to No longer in use, with its versions kept. The sidebar then only ever shows Projects folders Spec Vault is watching (builder's call).
  - The trash icon and Remove Folder… appear only on folders that are in the added folders.
  - If removing a folder fails, the top banner says so instead of failing silently (builder's call).
- **Lint is clean and part of the PR check.** `npm run lint` fails on `main`: `oxfmt --check` reports 98 of 118 files, and oxlint warns about an unused `sha256` (`src/main/vault/vault.ts:22`).
  - Reformat once with `npm run lint:fix`, in its own commit with nothing else in it, so the diff is reviewable.
  - After that, `npm run lint` joins `npm test` and the typecheck in the PR check (builder's call).

**Scenarios: fixes**

- **SB-14 Only watched project folders.** Given stored specs whose project folder is not among the added folders, when the app starts, then those specs are under No longer in use with their versions kept, and no Projects folder is shown for that folder.
- **SB-15 Remove only what can be removed.** Given a Projects folder row, then it shows the trash icon and Remove Folder… only if the folder is an added folder; when removing fails, then the banner says it couldn't be removed.

## Checking the running app

Before a pull request, the "(checked by hand)" scenarios the change touches are checked in the running app, as CLAUDE.md requires. Each check below says exactly what to try, so it catches what unit tests can't (builder's call).

- **Sidebar layout (SB-07):** make the window about 440 px tall, or add folders until the tree is taller than the window. The tree scrolls, and the backup footer and Add folder stay fully in view.
- **Splash (BRAND-01 to BRAND-04):** quit and reopen the app.
  - The page drops into the folder while the name fades in (about 0.6 s), then about 0.3 s of crossfade into the main page.
  - A click or key press during the drop skips the rest of it.
  - With Reduce motion on, the splash is replaced without a fade.
- **Packaged app:** after `npm run package`, the packaged app opens to the main page and shows the Spec Vault icon in the Dock.
- **Status icons (LOCK-01):** when a change touches sync or locking, check how each icon looks: check, loading, ✗, lock and outline lock.

## Open items

- **Owner:** the README's Download for Mac link goes to a Releases page with no releases yet, and the repo is private. Publish a release before the repo goes public.
- `npm ci` warns that `fs-xattr`, `fsevents` and `macos-alias` have install scripts not covered by `allowScripts`, and `npm audit` reports issues. Review both when the build tooling is next touched.
- The first `npm start` of a fresh clone once showed a blank window: Vite's dependency hashes didn't match, and a reload fixed it. It didn't happen again with the cache cleared. Watch for it.
- `test/specScenarios.test.ts` reads only the v2 spec, so SB-14 and SB-15 aren't enforced yet. Make it read this spec too when building v3.
