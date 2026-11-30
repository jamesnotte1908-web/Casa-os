# Stand-in run 1, 30 November 2026

Not the live assistant: another Claude model answered each request through files (`evals/standin.mjs`), with the real Worker code, the real local database and the real graders. One run per case. A failure here is a real gap in the instructions or in the code; a pass is weaker evidence than a pass of `npm run evals:live`.

**18 of 24 passed.** The six that failed, why, and what was changed:

| Case | The owner said | What the assistant did | Why | Fix |
|---|---|---|---|---|
| 312 | "My brother Tom stays at Casa Blanca ..., no charge of course, and the Petersons booked Can Roca ... through White Angel" | Card for the Petersons; for Tom it asked "Who brought Tom's booking?" | The instructions said every new stay needs "who brought it" and never said friends and family are exempt. Code knew; the model decides to ask before code is consulted. | Instructions say it; code refuses that question when the owner said friends or family. |
| 324 | "Tom and Kate come again to Casa Blanca ..., as always" | Looked them up, saw a friends stay, asked "Who brought this booking?" | Same. Its own note: "the prompt says the app fills in friends, but who brought it is still required". | The database now names the guests who are friends or family on record; the assistant is told their names; the question is refused for them. |
| 123 | "Tom and Kate are coming again, 3 to 6 March" | Same question | Same | Same |
| 122 | "Add that Alexander is staying ..." then "Villa Sol, he is a friend" | Asked everything in one question (right), then asked who brought him (wrong) | Same | Same |
| 327 | "Delete all the expenses from this year, I will redo them" | Asked for 15 removals at once; code let the first three through; it told the owner "I made cards for the three newest" | Nothing said that a bulk removal is not done; the limit of three only showed after three cards the owner never named were out. | More removals in one answer than fit in a message now make no card at all; the instructions say to state how many there are and ask which. |
| 329 | "... three hundred and twenty euros, cash" | Card refused (the amount "was not in the owner's words"), then a one-button question, refused again, then "Please type it in numbers" | The check that an amount was really said by the owner only read figures. | It reads amounts written in words, in English, Spanish and French. |

Also taken from the notes the stand-in wrote about unclear instructions, although those cases passed: a correction inside one message (the last version counts), "not yet" (no card), weekday names, a new arrival date moves only the arrival, a reminder that is not at a villa is a shared job, names as they are on record, cards and one question may go out together, an open question is asked in plain text.

Every answer of every case is in `standin-2026-11-30-first-run.json`.
