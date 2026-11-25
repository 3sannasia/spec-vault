# Spec Vault

Spec Vault is a Mac app that keeps a copy of the specs, workflows and instructions you write for AI coding tools (Claude Code, Cursor and Codex), with every version saved. It watches the tools' folders in the background, and each time a spec changes it saves a new version into a folder you own. You can browse or search every spec, see its history, highlight what changed between versions, and copy any version out. Your work stays with you even if you cancel a subscription, switch tools or delete the original file.

Spec Vault only reads. It never changes, moves or deletes anything in a tool's folders.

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

You can also add project folders with the **Add folder** button. Spec Vault then looks for the same files inside that project (for example `my-project/.claude/commands/`), plus `CLAUDE.md` and `AGENTS.md` at the top of the project. It does not scan the rest of the project.

Notes:

- A skill is a folder with a `SKILL.md` file inside (for example `~/.claude/skills/release-notes/SKILL.md`). Other files in a skills folder are not picked up.
- From `settings.json`, only the `hooks` section is saved. Everything else in that file is ignored.
- The Cursor commands folder (`.cursor/commands`) comes from a secondary source and has not yet been checked against a real Cursor install.
- macOS may ask for permission to read a folder when you click **Add folder**. Spec Vault never asks during background scanning.
- macOS may ask once for access when you add a folder inside Desktop, Documents or Downloads. If it asks again after a relaunch or an update (possible for an unsigned app), approve it in **System Settings → Privacy & Security → Files and Folders**.
- After you add a folder, Spec Vault says how many specs it found there. Choose the project folder itself (the one that holds `.claude`, `CLAUDE.md` or `AGENTS.md`), not a folder of projects.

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

Spec Vault does not update itself. To check for a new version, choose **Spec Vault → Check for Updates…** in the menu bar. If one is available, the app opens its Releases page; download the new `.dmg` and replace the app in Applications. The update check is the only time Spec Vault uses the network. Nothing about you or your specs is sent anywhere.

Closing the window keeps Spec Vault running and saving versions. Quit it with **Spec Vault → Quit Spec Vault** (Cmd+Q). To start it automatically, turn on **Spec Vault → Open at Login**.

## For developers

Requires Node.js 26 or newer (see `.nvmrc`).

```sh
npm install   # install dependencies
npm start     # run the app in development
npm test      # run the tests
```

The Vite and Vitest configs live in `config/`; `forge.config.mts` at the root points to them.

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
