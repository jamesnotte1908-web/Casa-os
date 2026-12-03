# Work not merged yet (3 December 2026)

These patches are not live. They are kept here so a fresh session can carry on.

- `deposits-2.patch` (against ab02ad5): deposit fixes, round 2. Its check found 6 blocking problems (`round2-checks.json`, key deposits). Needs round 3 before merging.
- `documents-2.patch` (against ab02ad5): new assistant, photo reading, round 2. Its check found 11 problems (`round2-checks.json`, key documents). Needs round 3.
- `live-photos-stage1.patch` and `live-photos-stage2.patch`: photos in the live chat, fixes for 23 of the 36 problems in `evals/results/live-photo-review-2026-12-03.json`. Each is cumulative against 40d632c with `deposits-1.patch` applied first. Stage 3 (the other 13 problems) and its review have not run.
- `proof-scripts.tgz`: the reviewers' scripts that prove each problem. These are the acceptance checks.
- `deposits-3-partial.patch` and `documents-3-partial.patch` (against ab02ad5): the round-3 work that the usage limit stopped halfway. Untested, kept for reference only.

In progress (3 December, evening): workflow "casa-finish-deposits-and-live-photos" runs deposits round 3 and live-photo stage 3, then checks. Each agent saves `fix7/<key>.partial.patch` and `fix7/<key>.progress.txt` in the session scratchpad after every item. Copy them here when a run stops.
