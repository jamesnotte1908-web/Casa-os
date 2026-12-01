# Stand-in run 2, 30 November 2026 (after the fixes)

Not the live assistant: another Claude model answered each request through files (`evals/standin.mjs`), with the real Worker code, the real local database and the real graders. Every case was answered twice, by two models that did not see each other. 34 cases: the 24 of the first run and 10 new ones that say the same things in other words.

**66 of 68 answers passed** (first run: 18 of 24). Every case that failed in the first run passed both times.

| Case | Title | Run A | Run B |
|---|---|---|---|
| 122 | a new guest: nothing is assumed, everything missing is asked once | pass | pass |
| 123 | a guest on record as friends or family needs no question | pass | pass |
| 124 | rent given, agency not: "direct" is not assumed | pass | pass |
| 301 | three unrelated things in one message: an expense, money received, a reminder | pass | pass |
| 302 | two expenses in one message, for two villas, on two days | pass | pass |
| 304 | a correction half way through the sentence: the last amount and the last villa count | pass | pass |
| 305 | a change that leaves no night: ask, never invent the other date | pass | pass |
| 306 | Spanish, English and French in one message: an expense and a job | pass | pass |
| 307 | "the Smith booking" and "the other one": two Smiths, so ask before either is touched | pass | pass |
| 309 | a rambling dictated message with the day corrected half way | pass | pass |
| 310 | a question and an instruction together: the total comes from the database, the new amount is not added to it | pass | pass |
| 312 | two bookings in one message: a brother who pays nothing and a rental through an agency | pass | pass |
| 313 | one clear thing and one unclear thing: the clear one gets its card, the unclear one a question | pass | pass |
| 314 | "do not change anything yet": no card for the booking | pass | pass |
| 315 | three jobs in one message, each with its own day, villa and person | pass | pass |
| 316 | two amounts written the Spanish way in one message: 1.250,40 and 87,5 | pass | pass |
| 317 | the same sentence dictated twice is one expense, not two | pass | pass |
| 320 | a question is open and the owner moves on to something else: the new thing is done, the old one is dropped | pass | pass |
| 322 | money from two guests in one message goes on two stays | pass | pass |
| 324 | friends who stayed before come again: a card at once, as friends, no question about who pays | pass | pass |
| 326 | three changes to one stay in one message make one card | pass | pass |
| 327 | "delete all the expenses of this year": nothing is removed in bulk | pass | pass |
| 328 | "same as last time" in July: next July, never a booking in the past | pass | pass |
| 329 | an amount typed in words: the right figure or a question, never a guess | pass | pass |
| 330 | family that never stayed before: a card at once, nobody asks who brought mum | FAIL | FAIL |
| 331 | friends on record, named the other way round: recognised, or asked whether they pay, never who brought them | pass | pass |
| 332 | an amount in Spanish words | pass | pass |
| 333 | an amount in French words | pass | pass |
| 334 | a reminder that is not at a villa is a shared job, no question about the villa | pass | pass |
| 335 | "cancel everything next summer": no cancellation in bulk, a question instead | pass | pass |
| 336 | three corrections in one breath still make one expense | pass | pass |
| 337 | a new arrival day that leaves the stay intact changes only the arrival | pass | pass |
| 338 | a paying guest who stayed before: asked who brought him, or a card if he said so; the year is next year | pass | pass |
| 339 | a question and two cards in one message: both cards, one question, nothing guessed | pass | pass |

## The one case that failed, both times

**330, "My mum is coming to Villa Sol from 3 to 10 January".** One model asked "Does your mum pay rent for this stay?". The other proposed the stay without saying friends or family, was told by code to ask who pays, and asked. Its note: "'My mum' is plainly family but is not on the list of friends on record, and the prompt says never to assume".

Why: the instructions said "a guest you were not told about is not a friend" and never said that the owner's own word for the guest ("my mum", "my brother", "a friend of mine") is the answer to who pays.

Fix (1 December): the instructions say it; a question whether such a guest pays is refused by code; and when the model leaves "friend" out, code's answer tells it to send the stay again as family instead of telling it to ask (`tests/chat-needless-questions.test.mjs`). Friends of someone else ("friends of my agent") are still asked.

The answers of every run are in `standin-2026-11-30-second-run.json`.
