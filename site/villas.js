// Open and closed villas (James, 5 December 2026, decision 19). A villa is closed instead of deleted (migration 008:
// houses.closed_at), so past years keep its stays and its income. A closed villa stays in S.houses: every total,
// Accounts, the accountant's file and the names on its old records still use it. It is offered for nothing new: not in
// the villa buttons at the top, not for a new stay, expense or job, not in the chat's pickers or the assistant's list.
export const isClosed = h => !!(h && h.closed_at);
export const openVillas = houses => (houses || []).filter(h => !isClosed(h));
// Before migration 008 the column does not exist on the rows: the site keeps the old "Delete this villa".
export const closingOn = houses => (houses || []).length > 0 && houses.every(h => !!h && 'closed_at' in h);
// The villas a picker offers: the open ones, plus the one a record already has (an old stay of a closed villa keeps it
// when it is edited).
export const pickable = (houses, keepId) => (houses || []).filter(h => !isClosed(h) || (!!keepId && h.id === keepId));
// The stays that keep a villa from being closed: not removed, not cancelled, not money with no stay, and with nights
// still ahead (leaving after today). The same rule as the database guard of migration 008.
export const staysAhead = (bookings, houseId, T) => (bookings || [])
  .filter(b => b.house_id === houseId && !b.deleted_at && b.status !== 'cancelled' && b.source !== 'income' && b.departure > T)
  .sort((a, b) => (a.arrival < b.arrival ? -1 : a.arrival > b.arrival ? 1 : 0));
// The day a villa was closed, as a day in Ibiza (YYYY-MM-DD); null for an open villa.
export const closedDay = h => (isClosed(h) ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(h.closed_at)) : null);
// Is this villa one of the villas of a period that starts on this day (a calendar month, This month, This year)? An open
// villa always. A closed villa for every period that starts on or before the day it was closed: it was open then, so
// its nights, its row and its money belong to that period exactly as before it was closed. In a period that starts
// later it is left out, unless it has something there (hasAny: a stay, or money), so nothing it had is out of sight.
export const villaOfPeriod = (h, from, hasAny) => !isClosed(h) || String(from) <= closedDay(h) || !!hasAny;
// A villa with no history at all: no stay of any kind (cancelled, removed and money with no stay included), no expense
// and no job (removed ones included), and no note. Only such a villa may still be deleted once migration 008 has run;
// one with history is closed instead (decision 19), so nothing it had leaves the records. notes: the notes the site
// has read for this workspace (none before migration 030); the database's own guard has the last word.
export const noHistory = (S, houseId, notes) => !!houseId
  && !(S.bookings || []).some(b => b && b.house_id === houseId) && !(S.expenses || []).some(e => e && e.house_id === houseId)
  && !(S.tasks || []).some(t => t && t.house_id === houseId) && !(notes || []).some(n => n && n.house_id === houseId);
// Would this change give a closed villa a stay with nights ahead that it did not have (a cancelled stay set back, a
// removed one put back, its dates moved on)? The rule of the database guard of migration 008: a closed villa takes no
// stay to come. Edits of past stays, of their payments, and of a stay that already had nights ahead are fine.
const hasNightsAhead = (b, T) => !!b && !b.deleted_at && b.status !== 'cancelled' && b.source !== 'income' && String(b.departure) > T;
export const becomesAhead = (before, after, T) => hasNightsAhead(after, T) && !hasNightsAhead(before, T);
