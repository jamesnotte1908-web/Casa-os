# Review work kept for the next session

LIVE since 4 December (commit 8e4f4d7, Worker v64): the deposit fixes and the live-chat photo fixes, merged. The older patches in this folder are history; do not apply them again.

Still open, from the check of the merged change (`round5-checks.json`, key merged_check): 4 blocking items, all where deposits and photos meet. Proof scripts: `proof-scripts-round5.tgz` (fix8/check-merged). Earlier proof scripts: `proof-scripts.tgz`, `proof-scripts-round4.tgz`.

Not live, parked: the new assistant's photo reading (`documents-2.patch`, `documents-3-partial.patch`, checks in `round2-checks.json`).

- `last4.patch` (against bafff66): fixes for the 4 blocking items of the merged check, all tests pass; its independent check was cut off by a container restart and is being run again.
- `last4-again.patch` and `round6-checks.json`: the second try at the last four items. Its check found 8 new blocking cases, all in telling a rent payment from a security deposit. Next step: a simpler rule. When his own words do not settle it and anything says deposit, or the figure equals the agreed deposit, ask Rent / Security deposit with two buttons. Proof scripts: `proof-scripts-round6.tgz`.
- `ask-first.patch` (against f8278b3, includes last4-again): the ask-first rule for rent or security deposit, finished; all 2002 tests pass. Its independent check (`round7-checks.json`, scripts in `proof-scripts-round7.tgz`, run with ROOT=<tree>) found 5 blocking items: a typed answer to Rent / Security deposit ends as rent; Skip files it as rent; some deposit words on a slip (garantie, Mietsicherheit, bond, SEC DEP) are not seen; two cases of new-booking money landing on an older stay. A targeted fix on top of this patch is next.
- `ask-first-r8.patch` (against c11dffd; ask-first plus the fix of its 5 blocking items; 2104 tests pass). Its check (`round8-checks.json`, scripts `proof-scripts-round8.tgz`) found 2 blocking regressions with one cause: typed money beside a new booking trusts the model's booking_id of an existing stay (another family's, or the family's older stay). Next: round 9 fixes that (r9a) and, as a separate patch on top, cases that are equally wrong on live (r9b).
