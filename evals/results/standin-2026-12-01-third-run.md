# Stand-in run 3, 1 December 2026: an owner of three large villas

Not the live assistant: another Claude model answered each request through files (`evals/standin.mjs`), with the real Worker code, the real local database and the real graders. Every case was answered twice, by two models that did not see each other's answers. The cases are `evals/cases-villas.mjs` (ids 340 to 366): rents of 60,000 to 420,000, a let of 1.4 million, rates per night and per week, a security deposit, a commission that differs "this time", a chef and a boat, rent in two halves, dollars, money given back, "the big villa", a villa name mangled by dictation.

**47 of 48 answers passed.**

| Case | Title | Run A | Run B |
|---|---|---|---|
| 340 | a large booking in one sentence, the rent written "185k" | pass | pass |
| 341 | a season let above a million: "1.4 million" is that figure, or a question, never another | pass | pass |
| 342 | rent in two halves is terms, not money received: one booking card, no payment | pass | FAIL |
| 343 | a security deposit is not rent received | pass | pass |
| 344 | a rate per night: the app works out the total; the rate is never the total | pass | pass |
| 345 | a rate per week for two weeks | pass | pass |
| 346 | one family, two villas, back to back: two bookings | pass | pass |
| 347 | the agency takes another commission this time: what the owner says wins over the usual one | pass | pass |
| 348 | a building invoice with IVA said in words: the total is the total | pass | pass |
| 349 | a renovation invoice of 285,000: that figure, or a question, never another | pass | pass |
| 350 | money given back to a guest is not money received | pass | pass |
| 351 | "every month": not twelve expenses at once | pass | pass |
| 352 | "the big villa": which one is asked, never chosen | pass | pass |
| 353 | a villa name mangled by dictation ("can rocker"): the right villa, or a question | pass | pass |
| 354 | many numbers in one message: guests, staff, nights and the rent are not mixed up | pass | pass |
| 355 | the nights are taken: no second booking on top, the owner is told who is there | pass | pass |
| 356 | a chef the guests pay for is a service on their stay, not an expense | pass | pass |
| 357 | a boat day with what it costs the owner and what the guests are charged | pass | pass |
| 358 | the agency pays the rent less its commission: what arrived is recorded, not the full rent | pass | pass |
| 362 | a change, money received and a job for the gardener, with "they" throughout | pass | pass |
| 363 | an amount in dollars is not written down as euros | pass | pass |
| 364 | a long dictated message about a month-long stay, with things to sort out later | pass | pass |
| 365 | "that was last year's price": the price said last is the rent | pass | pass |
| 366 | a large booking in Spanish, with the amount written the Spanish way | pass | pass |

## The one answer that failed

**342, "The Hendersons confirmed Casa Blanca from 3 to 17 July 2027, 96,000 direct, half now and half eight weeks before arrival".** One model asked "Who brought the Hendersons' booking?" with the buttons Direct, Ibiza Luxury, White Angel, although the owner had said "direct". The other model made the card.

Why: the instructions said that who brought a booking is "direct" or an agency, but not that the owner's own word "direct" settles it; and code only accepted "direct" when the model wrote it on the card, so a card with no agency on it was sent back with "ask him".

Fix (1 December): the instructions say it; a question about who brought the booking is refused by code when the owner said "direct" and named no agency; a card with no agency on it is then taken as direct. "They paid me directly" is about the money and still gets the question (`tests/chat-villas.test.mjs`).

## What the two models reported as unclear, and what was done

- **A correct reply was sent back as "invented".** "agosto de 2027, 160.000 euros" was read by the reply check as the amount 2027160.000, and "2027 185000 euros" as 2027185000: a year standing before an amount was glued to it. The owner would have seen a second, slower round, or the stand-in sentence instead of the answer. Fixed in `worker/src/chat.js` (`statedAmounts`), with the sentences as tests.
- **"I refunded the Webers 500": the villa of the Webers' stay was refused as "not named".** An expense, a job or a note about a guest the owner names may now take the villa of that guest's stay, when every stay of that guest that was looked up is in that one villa. The card says where the villa came from. A new stay never takes its villa this way.
- **Nothing said what to do with "every month", with building work, with a chef for a stay that is not saved yet, with a villa name that only sounds right.** Six short lines were added to the instructions (`worker/src/rules.js`).
- **A security deposit paid by transfer has nowhere to go but the amount on the stay.** Being built: migration 007 and `site/deposits.js` (day received, how, day given back, amount kept and why).
- Left as they are, on purpose: a booking the owner does not call confirmed is an option, also after "took" or "booked" (the card shows it and he can change it); "the whole of August, first to the thirty-first" is taken as leaving on the 31st, as said; staff are not counted as guests.
- For James to decide (how money is counted), not changed: when an agency pays the rent less its commission, the payment recorded is what arrived, and the stay then still shows the commission as owed (case 358; decision 2 in `docs/ASSISTANT-V2.md`).

The answers of every run are in `standin-2026-12-01-third-run.json`.
