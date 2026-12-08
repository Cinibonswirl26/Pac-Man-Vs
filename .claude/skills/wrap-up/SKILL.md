---
name: wrap-up
description: Finish a change in this repository - verify it, record what it means for accuracy, keep CLAUDE.md current, then commit and push. Use whenever a piece of work here is done and about to be committed, or when the user says "wrap up", "ship it", "commit this" or "push".
---

# Wrap up a change

Work through these in order. Skip a step only when it plainly does not apply, and say which you skipped.

1. **Verify.**
   - `npm test` must pass. Run the single test file first while iterating (`node test/<name>.test.js`).
   - Touched a disc reader, sound table or anything read from the disc: run the disc tests too if an image is available (`DISC=/path/to/image npm run test:disc`, plus `node test/handheld.test.js <image>` and `node test/sound.test.js <image>` when those areas changed). With no image, say the disc tests were not run.
   - A gameplay change: run `npm run bench` if CPU players could be affected, and compare with the last numbers.
   - A UI change: start the page (`npm start`) and look at it.
2. **Accuracy notes.** If the change affects how closely this matches the original, update `FIDELITY.md`: what is measured (value and how it was checked) versus still a guess. Game facts read from the original's program go in `SPEC.md`.
3. **Keep CLAUDE.md current.** Read `CLAUDE.md` and the matching `.claude/rules/*.md`. Did this session learn something lasting that a future session would otherwise rediscover the hard way: a command, a gotcha, a convention, a correction from the user, a standing preference? Add it in one line in the right place. Remove or fix anything the change made stale. Keep CLAUDE.md under 200 lines: put file-specific notes in `.claude/rules/` (with `paths:`) and procedures in skills. Game facts go in SPEC.md or FIDELITY.md, not CLAUDE.md.
4. **Commit.** The commit guard hook re-checks game data, brand names and tests; if it blocks, fix the cause, never work around it. Write the message as the existing history does: a plain-language summary line, then what changed and why.
5. **Push** to the branch the user works on (for this project, `main` unless told otherwise; no pull request unless asked; never force-push). Retry network failures a few times with backoff.
6. **Report** in a few lines: what changed, what was verified (and what was not), anything left open.
