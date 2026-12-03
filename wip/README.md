# Work not merged yet (3 December 2026)

These patches are not live. They are kept here so a fresh session can carry on.

- `deposits-2.patch` (against ab02ad5): deposit fixes, round 2. Its check found 6 blocking problems (`round2-checks.json`, key deposits). Needs round 3 before merging.
- `documents-2.patch` (against ab02ad5): new assistant, photo reading, round 2. Its check found 11 problems (`round2-checks.json`, key documents). Needs round 3.
- `live-photos-stage1.patch` and `live-photos-stage2.patch`: photos in the live chat, fixes for 23 of the 36 problems in `evals/results/live-photo-review-2026-12-03.json`. Each is cumulative against 40d632c with `deposits-1.patch` applied first. Stage 3 (the other 13 problems) and its review have not run.
- `proof-scripts.tgz`: the reviewers' scripts that prove each problem. These are the acceptance checks.
