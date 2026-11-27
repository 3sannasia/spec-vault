<p align="center">
  <img src="assets/icon/icon.png" width="128" alt="Spec Vault icon: a coral folder with a page dropping into it">
</p>

<h1 align="center">Spec Vault</h1>

<p align="center">Every version of your AI specs, saved in a vault <b>you</b> own.</p>

<p align="center"><a href="https://github.com/3sannasia/spec-vault/releases"><b>Download for Mac</b></a></p>

Spec Vault is a Mac app that keeps a copy of the specs, workflows and instructions you write for AI coding tools (Claude Code, Cursor, Codex and Devin), with every version saved. It watches the tools' folders in the background, and each time a spec changes it saves a new version into a folder you own. You can browse or search every spec, see its history, highlight what changed between versions, and copy any version out. Your work stays with you even if you cancel a subscription, switch tools or delete the original file.

Spec Vault only reads. It never changes, moves or deletes anything in a tool's folders. You can also back your library up to a private GitHub repo you own (see [Back up to GitHub](#back-up-to-github)).

<table>
  <tr>
    <td width="33%"><a href="docs/screenshots/home-search.webp"><img src="docs/screenshots/home-search.webp" alt="The home page, filtered by a search for claude"></a></td>
    <td width="33%"><a href="docs/screenshots/viewer.webp"><img src="docs/screenshots/viewer.webp" alt="A spec open in the viewer, with its version history on the right"></a></td>
    <td width="33%"><a href="docs/screenshots/history-highlight.webp"><img src="docs/screenshots/history-highlight.webp" alt="An earlier version with removed lines in red and added lines in green"></a></td>
  </tr>
  <tr>
    <td align="center">Find any spec</td>
    <td align="center">Every version, by day</td>
    <td align="center">See exactly what changed</td>
  </tr>
</table>

## What it reads

Out of the box, Spec Vault looks in these folders in your home folder:

- **Claude Code**: `~/.claude/skills/`, `~/.claude/commands/`, `~/.claude/agents/`, `~/.claude/CLAUDE.md`, and the `hooks` section of `~/.claude/settings.json`
- **Cursor**: `~/.cursor/skills/`, `~/.cursor/commands/`, `~/.cursor/agents/`, `~/.cursor/rules/`, `~/.cursor/hooks.json`
- **Codex**: `~/.agents/skills/`, `~/.codex/agents/`, `~/.codex/AGENTS.md`, `~/.codex/hooks.json`
- **Devin** (formerly Windsurf): `~/.config/devin/skills/`, `~/.devin/global_rules.md`, `~/.devin/rules/`, `~/.codeium/windsurf/global_workflows/`, and the `hooks` section of `~/.config/devin/config.json`

Some files are read by more than one tool (for example `~/.agents/skills/`, `CLAUDE.md` and `AGENTS.md`). Each one shows up once, with an "Also used by Devin" label.

You can also add project folders with the **Add folder** button. Spec Vault then looks for the same files inside that project (for example `my-project/.claude/commands/`), plus `CLAUDE.md` and `AGENTS.md` at the top of the project. For Devin it also reads `.devin/` (skills, rules, workflows, hooks) and the older `.windsurf/` folder and `.windsurfrules` file. It does not scan the rest of the project.

Notes:

- A skill is a folder with a `SKILL.md` file inside (for example `~/.claude/skills/release-notes/SKILL.md`). Spec Vault keeps the whole skill folder: the scripts, templates and checklists next to `SKILL.md` are saved too, and a new version is recorded when any of them changes. Files over 1 MB and binary files (images, archives and similar) are skipped. The viewer lists what was skipped, so nothing goes missing without you knowing.
- From `settings.json`, only the `hooks` section is saved. Everything else in that file is ignored.
- The Cursor commands folder (`.cursor/commands`) comes from a secondary source and has not yet been checked against a real Cursor install.
- macOS may ask for permission to read a folder when you click **Add folder**. Spec Vault never asks during background scanning.
- macOS may ask once for access when you add a folder inside Desktop, Documents or Downloads. If it asks again after a relaunch or an update (possible for an unsigned app), approve it in **System Settings → Privacy & Security → Files and Folders**.
- After you add a folder, Spec Vault says how many specs it found there. Choose the project folder itself (the one that holds `.claude`, `CLAUDE.md` or `AGENTS.md`), not a folder of projects.

## Back up to GitHub

Spec Vault can keep a copy of your library in a private GitHub repo that you own. It survives a new laptop, a cancelled subscription or a deleted folder. This is optional; without it, everything stays on your Mac.

**Connect**

1. On github.com, create a new, empty, **private** repo.
2. In Spec Vault, click **Connect GitHub** in the sidebar.
3. Sign in. Spec Vault shows a short code and opens github.com for you to enter it. If you prefer, choose **Use a token instead** and paste a fine-grained personal access token limited to that one repo, with Contents read and write.
4. Give Spec Vault access to the repo when GitHub asks, then pick it.

**What gets pushed**

- Your whole history, not only the latest version: every saved version of every spec becomes its own commit, with its original date. Spec Vault then pushes new changes automatically, in a batch about a minute after you change something.
- The repo is laid out so a person can browse it, and so you can point Claude or Codex straight at it: folders for each tool, then skills, commands, agents and so on, plus a generated `README.md` listing every spec.
- Skill folders are pushed whole (see the 1 MB and binary-file rule above).
- Files are pushed exactly as written, so keep secrets out of your specs (see [Secrets](#secrets)).

**Lock what stays on your Mac.** Each spec has a status icon in the sidebar: a spinner while it waits to be pushed, a check mark once it is on GitHub, a cross if it couldn't be pushed, or a lock. Click the icon to lock a spec ("Always local") or unlock it. A locked spec is never pushed, and clicking while a batch is counting down takes that spec out of the batch. Locked specs are still searchable. If you lock a spec that is already on GitHub, it is removed from the repo, but its earlier versions stay in the repo's history.

**Open on GitHub.** When a spec has been pushed, the viewer shows an **Open on GitHub** button that opens the file in your repo.

**A new Mac.** Install Spec Vault, connect to the same repo, and Spec Vault asks "Continue this library on this Mac?". Say yes and it downloads your library and carries on from there. One Mac backs up to a repo at a time, so the old Mac stops pushing.

**Safety rules**

- **Public repos are refused.** Spec Vault checks before every push. If the repo is made public, syncing pauses until it is private again or you connect another repo.
- Spec Vault never overwrites your work on GitHub. If you add a file on github.com, it is kept. If you edit a file Spec Vault manages, syncing pauses and shows both versions; **Use my Mac's version** adds a new commit on top, so nothing on GitHub is lost.
- If GitHub can't be reached, the sidebar says so, and your changes are pushed once it can. If your sign-in has expired, click **Sign in again** in the sidebar.
- **Disconnect GitHub** stops pushing and forgets the sign-in. Your local versions stay.

Connecting is the only reason Spec Vault talks to GitHub, apart from the update check.

## Where your versions live

Versions are saved in `~/SpecVault`, a normal folder you can open in Finder. It is a git repository, so you can also look at it with any git tool or back it up however you like. Spec Vault keeps its own small settings (added folders, which specs you have read) in `~/Library/Application Support/Spec Vault`, outside the vault.

If `~/SpecVault` already exists and is not a Spec Vault, the app leaves it alone and tells you, instead of overwriting it.

## Secrets

Spec Vault stores spec files exactly as they are written. It does not hide or remove secrets. If a spec or hook contains an API token, key or password, that value is saved in the vault, and it stays in the vault's git history even after you remove it from the original file.

Keep secrets out of spec files: use environment variables (for example `$GITHUB_TOKEN`) instead of pasting the value. For `settings.json`, only the `hooks` section is stored, not `env` or other settings.

## Install

Spec Vault runs on Macs with Apple Silicon or Intel chips.

1. Download the `.dmg` file from the [Releases page](https://github.com/3sannasia/spec-vault/releases).
2. Open it and drag **Spec Vault** into **Applications**.
3. Open Spec Vault from Applications. macOS will say it can't check the app and won't open it. Click **Done** (or **OK**).
4. Open **System Settings → Privacy & Security**. Scroll down to the Security section. You'll see a line saying Spec Vault was blocked. Click **Open Anyway**.
5. Confirm with your password or Touch ID, then click **Open Anyway** again in the dialog that appears.

You only need to do this once.

<!-- TODO: screenshots -->

**Why this is needed:** Apple only lets an app open without these steps if the developer has paid for an Apple Developer membership and had the app checked by Apple. Spec Vault doesn't have that membership yet, so macOS asks you to approve it yourself. The app is still the same code that is in this repository.

## Updates

Spec Vault does not update itself. To check for a new version, choose **Spec Vault → Check for Updates…** in the menu bar. If one is available, the app opens its Releases page; download the new `.dmg` and replace the app in Applications. Apart from the update check, Spec Vault only uses the network if you connect GitHub, and then only to sign in and to push to your own repo. Nothing about you or your specs is sent anywhere else.

Closing the window keeps Spec Vault running and saving versions. Quit it with **Spec Vault → Quit Spec Vault** (Cmd+Q). To start it automatically, turn on **Spec Vault → Open at Login**.

## For developers

Requires Node.js 26 or newer (see `.nvmrc`).

```sh
npm install   # install dependencies
npm start     # run the app in development
npm test      # run the tests
```

The Vite and Vitest configs live in `config/`; `forge.config.mts` at the root points to them.

The specs and plans live in `docs/superpowers/` (start with the [v1 spec](docs/superpowers/specs/2026-11-24-spec-vault-v1-design.md), then the [v2 spec](docs/superpowers/specs/2026-11-25-spec-vault-v2-design.md)). The design mockups they were built from are in `docs/design/`: `v1/index.html`, the screens in `v2/` (read its [README](docs/design/v2/README.md) first), and the icon placements in `logo/`. GitHub shows HTML files as source, so open them in a browser to see them rendered, for example `open docs/design/v1/index.html`. The mockups are a visual reference only: where they and the spec differ, the spec wins.

To build the universal (Apple Silicon + Intel) unsigned DMG:

```sh
npm run make -- --arch=universal --platform=darwin
```

The DMG is written to `out/make/`.

During development you can point the app at scratch folders instead of your real ones:

- `SPEC_VAULT_DIR`: the vault folder (default `~/SpecVault`)
- `SPEC_VAULT_HOME`: the folder treated as your home when looking for `.claude`, `.cursor`, `.codex` and `.agents` (default your home folder)

```sh
SPEC_VAULT_DIR=/tmp/test-vault SPEC_VAULT_HOME=/tmp/test-home npm start
```

Pushing a tag such as `v1.0.0` runs the release workflow, which builds the DMG on GitHub Actions and attaches it to a draft release.

## License

MIT. See [LICENSE](LICENSE).

The Spec Vault name and logo are not covered by the MIT license and may not be used to promote other products without permission.
