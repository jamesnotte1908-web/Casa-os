-- Casa OS: payments, as they are stored today. READ-ONLY: this changes nothing.
--
-- Payments live inside each booking, as a list in the column bookings.payments.
-- MASTER-PROMPT Phase 2 recommends moving them to their own table "with a check that the sum before equals the
-- sum after. Show James the script and the two sums first." That move is NOT written and NOT applied. What is in place:
--   * the new assistant changes a payment inside the database, in one transaction (apply_proposal), so a double tap or
--     two devices cannot lose or double a payment made through a card;
--   * every reader goes through the view v_payments (migration 010), so a later move changes one view, not every screen.
-- What is still open: the FORMS still save the whole list from the browser. Two people editing the same booking's
-- payments in a form at the same moment can still overwrite each other. Moving payments to a table ends that too.
--
-- Run this to see the figures such a move would have to reproduce exactly. Send the result with your decision.

-- 1. How many payment lines there are, and what they add up to, per workspace.
select w.name                                                   as workspace,
       count(*)                                                  as payment_lines,
       count(*) filter (where p.received is not null)            as received_lines,
       coalesce(sum(p.amount_cents) filter (where p.received is not null), 0) / 100.0 as received_eur,
       coalesce(sum(p.amount_cents) filter (where p.received is null), 0) / 100.0     as not_received_eur
from v_payments p
join workspaces w on w.id = p.workspace_id
group by w.name
order by w.name;

-- 2. Lines that would need a look before any move: no amount, an amount that is not a whole number of cents,
--    or a received date that is not a date.
select b.id as booking_id, b.guest_name, b.arrival, line.value as payment_line
from bookings b
cross join lateral jsonb_array_elements(case when jsonb_typeof(b.payments) = 'array' then b.payments else '[]'::jsonb end) as line(value)
where b.deleted_at is null
  and (   line.value ->> 'amount' is null
       or line.value ->> 'amount' !~ '^-?\d+$'
       or (coalesce(line.value ->> 'received', '') <> '' and line.value ->> 'received' !~ '^\d{4}-\d{2}-\d{2}'))
order by b.arrival;
