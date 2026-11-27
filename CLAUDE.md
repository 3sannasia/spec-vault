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
7. **Verify** (`/test-app`): test the app end to end once on the final state, against fixture data. Fix what the change broke, test first; record bugs already on `main` instead. If `/test-app` isn't available, check the touched "(checked by hand)" scenarios in the running app.
8. **Owner tests the app.** Their feedback goes back into the spec first, then the loop repeats.

## Gates

- The app's look and wording change only after the owner approves a mockup.
- Commit without asking when the work is in the spec or was agreed in the chat; ask first for anything else.
- Merging a PR asks for the owner's approval (`.claude/settings.json`), and force-push is blocked. Merge as a merge commit, not a squash, so the spec's history survives.
- **Before a PR:** `npm test`, `npx tsc --noEmit` and Verify pass, no touched "(checked by hand)" scenario is left unchecked, and the PR description follows `.github/pull_request_template.md`. The owner reviews work that already meets the spec.

## Scenarios are the acceptance checklist

- **Scenario first:** update or add the scenario, write a test named `[ID] …`, watch it fail, then write the code. For behavior that already exists, break it briefly to see the test fail.
- `test/specScenarios.test.ts` fails if a scenario has no test, except ones marked "(checked by hand)".
- **A failing test means the code is wrong.** Don't change what a test checks, skip it or loosen it to make it pass; if the scenario itself seems wrong, ask the owner and change the spec first.
