# Spec Vault

Builds on the superpowers skills. **Customer experience and adoption drive decisions:** pick what makes the app easiest to start and keep using, and give that as the why.

## Commands

- `npm test`: all tests, including the scenario checker
- `npx tsc --noEmit`: typecheck
- `npm start`: run the app

## Feature loop

Repeat until the owner says the app matches their vision.

1. **Brainstorm** (`superpowers:brainstorming`): what the owner wants and why.
2. **Spec:** write it into the spec. The rules are in `.claude/rules/spec.md`.
3. **Mockup** anything the user will see, built from the spec.
4. **Align:** revise spec and mockup with the owner until both agree. Don't plan before that.
5. **Plan** (`superpowers:writing-plans`) in `docs/superpowers/plans/`.
6. **Build** from the plan and the spec for the version being built; read an earlier spec only when something seems wrong (`superpowers:subagent-driven-development`, `superpowers:test-driven-development`), then review (`superpowers:requesting-code-review`).
7. **Verify:** smoke-test the app end to end on the final state, never on the owner's real files. Make a temporary home with a few specs (for example `.claude/CLAUDE.md` and `.claude/commands/review.md`), then run `SPEC_VAULT_HOME=<tmp>/home SPEC_VAULT_DIR=<tmp>/vault SPEC_VAULT_USER_DATA=<tmp>/data npm start`. Smoke checks: the app launches, the specs are listed, and opening, searching and locking a spec and adding and removing a folder work. Then check the touched "(checked by hand)" scenarios. Fix what the change broke, test first; record bugs already on `main` instead. Any check you can't see for yourself goes under "For you to check" in the PR.
8. **Owner tests the app.** Their feedback goes back into the spec first, then the loop repeats.

## Gates

- The app's look and wording change only after the owner approves a mockup.
- Commit without asking when the work is in the spec or was agreed in the chat; ask first for anything else.
- Merging a PR asks for the owner's approval (`.claude/settings.json`), and force-push is blocked. Merge as a squash, the only merge method the repo allows.
- **Before a PR:** `npm test` and `npx tsc --noEmit` pass and Verify (step 7) is done, so no touched "(checked by hand)" scenario is left unchecked, and the PR description follows `.github/pull_request_template.md`. The owner reviews work that already meets the spec.
- **PR title and README:** the title is a plain-language summary of what changes for the user, with no internal jargon. Before every push to a PR and before merging, re-read the title and description against the final diff and update both. Check the README's text and screenshots, and say in the description what changed or why nothing did.

## Scenarios are the acceptance checklist

- **Scenario first:** update or add the scenario, write a test named `[ID] …`, watch it fail, then write the code. For behavior that already exists, break it briefly to see the test fail.
- `test/specScenarios.test.ts` fails if a scenario has no test, except ones marked "(checked by hand)".
- **A failing test means the code is wrong.** Don't change what a test checks, skip it or loosen it to make it pass; if the scenario itself seems wrong, ask the owner and change the spec first.
