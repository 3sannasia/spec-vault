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
6. **Build** (`superpowers:subagent-driven-development`, `superpowers:test-driven-development`), then review (`superpowers:requesting-code-review`).
7. **Owner tests the app.** Their feedback goes back into the spec first, then the loop repeats.

## Gates

- The app's look and wording change only after the owner approves a mockup.
- Commit without asking when the work is in the spec or was agreed in the chat; ask first for anything else.
- Merging a PR asks for the owner's approval (`.claude/settings.json`), and force-push is blocked. Merge as a merge commit, not a squash, so the spec's history survives.
- **Before a PR:** `npm test` and `npx tsc --noEmit` pass, touched "(checked by hand)" scenarios are checked in the running app, and the PR description lists them. The owner reviews work that already meets the spec.

## Scenarios are the acceptance checklist

- **Scenario first:** update or add the scenario, write a test named `[ID] …`, watch it fail, then write the code. For behavior that already exists, break it briefly to see the test fail.
- `test/specScenarios.test.ts` fails if a scenario has no test, except ones marked "(checked by hand)".
