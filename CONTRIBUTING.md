# Contributing to Spec Vault

Thanks for helping. Spec Vault is in open beta and has one maintainer, so this guide is short and is meant to save your time as much as theirs. If something here is unclear, open an issue and ask.

> **Short version:** bugs and ideas → [open an issue](https://github.com/3sannasia/spec-vault/issues/new). Small fixes → send a pull request. Anything bigger → open an issue first and wait for a yes. Code changes start in the spec with a test; the details are below.

## Ways to help

- **Report a bug.** [Open an issue](https://github.com/3sannasia/spec-vault/issues/new) with what you did, what you expected, what happened instead, and your macOS and Spec Vault versions (**Spec Vault → About Spec Vault**). Search the [existing issues](https://github.com/3sannasia/spec-vault/issues?q=is%3Aissue) first, including closed ones.
- **Tell us where your tools keep their specs.** Spec Vault reads the folders listed under [What it reads](README.md#what-it-reads). If you use a tool it doesn't read yet, or one of those paths is wrong on your Mac, open an issue with the exact paths. Checking the Cursor commands folder (`~/.cursor/commands/`) against a real Cursor install would help right away.
- **Improve the docs.** Fixes to the README or this guide are welcome as a pull request without an issue first.
- **Write code.** Read the rest of this guide first.

## Before you write code

- **Small fixes** (a typo, or a bug with a clear cause that you can cover with a test) can go straight to a pull request.
- **Anything bigger** (a new feature, or a change to how the app looks, reads or behaves) starts as an issue. Describe the problem and what you'd like to happen, and wait for a yes before you build it. Changes to the app's look and wording are agreed on a mockup first.
- A pull request for a change nobody agreed to may be closed, even if the code is good. It isn't personal: every merged change has to be maintained, and Spec Vault aims to stay small and easy to use.

## How a change is made

The spec is the source of truth for what Spec Vault does. Each version has its own spec in [`docs/superpowers/specs/`](docs/superpowers/specs/), and together they describe the whole app. Each section ends with scenarios: short given/when/then checks with IDs such as `LOCK-03`. They are the app's acceptance checklist.

1. **Update the spec.** Write how the app should behave in the section it belongs to (not as a change log), with a short reason. Add or change the scenario that covers it. Fixes that restore behavior the spec already describes don't need a spec change.
2. **Write the test first.** Name it after the scenario, for example `it('[LOCK-03] …')`, and watch it fail. `test/specScenarios.test.ts` fails if a scenario has no test, except ones marked "(checked by hand)".
3. **Write the code** until the test passes.
4. **Never loosen a test to make it pass.** A failing test means the code is wrong. If you think a scenario itself is wrong, say so in the issue, and the spec changes first.
5. **Try it in the app on sample data, never your own specs:** `npm run start:demo`, or point the app at scratch folders as described under [For developers](README.md#for-developers). Check any "(checked by hand)" scenarios your change touches.

Before you open a pull request, these must pass (CI runs them too):

```sh
npm test
npx tsc --noEmit
npm run lint
```

## Pull requests

- **One change per pull request.** Keep refactoring and unrelated fixes for another one.
- **The title says in plain words what changes for the user**, for example "Search finds words inside skill folders", not "refactor indexer".
- **Fill in the template:** what and why, steps the reviewer should check by hand, and anything you couldn't check.
- **Check the README.** If your change is something a user can see, update the README text and screenshots, or say why nothing needed to change.
- **For changes to the screen,** attach a screenshot or a short recording.
- Pull requests are merged as a single squashed commit, so the title becomes the commit message.

## Using AI tools

Spec Vault is built for people who work with AI coding tools, and it is built with them too, so using them is welcome. If you use Claude Code, the repo's [`CLAUDE.md`](CLAUDE.md) gives it this same process.

What matters is that a person stands behind every contribution:

- **Understand every change you send.** You should be able to explain what it does and why without asking the AI.
- **Run it yourself** before opening the pull request.
- **Write issues, pull request descriptions and replies in your own words.** Short and plain is better than long and generated.
- Pull requests opened by an AI agent with no person behind them will be closed.

## Be kind

Assume good intent, be patient with questions, and keep feedback about the work, not the person.

## License

Spec Vault is under the [MIT license](LICENSE). By contributing, you agree that your contribution is released under that license too. The Spec Vault name and logo are not covered by it.
