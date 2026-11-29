-- Read-only. Run this BEFORE sql/migrations/020_status.sql. Nothing here changes any data.
-- ONE query with ONE result (the Supabase SQL editor shows only the last result of a file with several queries):
-- a short list of lines to read. For each workspace: how the income total moves, then every booking whose status
-- changes, removed bookings included (marked "removed": they change too, and count again only if put back).
-- A cancelled stay is never brought back by an old label, so it is not listed.
with b as (
  select bk.*,
         case
           when bk.ops_status = 'cancelled' then 'cancelled'
           when bk.status = 'cancelled' then 'cancelled'
           when bk.ops_status = 'inquiry' then 'enquiry'
           when bk.ops_status = 'tentative' then 'option'
           when bk.ops_status in ('confirmed', 'deposit_paid', 'preparing', 'checked_in', 'checked_out', 'completed')
                then case when bk.status in ('confirmed', 'in_stay', 'completed') then bk.status else 'confirmed' end
           else bk.status
         end as status_after
  from bookings bk
),
totals as (
  select b.workspace_id,
         coalesce(sum(b.rent_cents) filter (where b.deleted_at is null and not coalesce(b.friend, false) and b.status in ('confirmed', 'in_stay', 'completed')), 0) as before_cents,
         coalesce(sum(b.rent_cents) filter (where b.deleted_at is null and not coalesce(b.friend, false) and b.status_after in ('confirmed', 'in_stay', 'completed')), 0) as after_cents,
         count(*) filter (where b.status_after is distinct from b.status) as changes
  from b group by b.workspace_id
),
lines as (
  select t.workspace_id, 0 as part, null::date as arrival, null::uuid as id,
         w.name || ': income booked ' || to_char(t.before_cents / 100.0, 'FM999G999G990D00') || ' -> ' || to_char(t.after_cents / 100.0, 'FM999G999G990D00')
           || ' EUR. ' || case t.changes when 0 then 'No booking changes.' when 1 then '1 booking changes:' else t.changes || ' bookings change:' end as line
  from totals t join workspaces w on w.id = t.workspace_id
  union all
  select b.workspace_id, 1, b.arrival, b.id,
         '   ' || coalesce(b.guest_name, '(no name)') || ' | ' || coalesce((select h.name from houses h where h.id = b.house_id), 'no villa')
           || ' | ' || to_char(b.arrival, 'DD Mon YYYY') || ' to ' || to_char(b.departure, 'DD Mon YYYY')
           || ' | rent ' || to_char(coalesce(b.rent_cents, 0) / 100.0, 'FM999G999G990D00')
           || ' | ' || b.status || ' -> ' || b.status_after || ' (label in Operations: ' || b.ops_status || ')'
           || case when b.deleted_at is not null then ' | removed' else '' end
           || case when coalesce(b.friend, false) then ' | friends or family, no income' else '' end
  from b where b.status_after is distinct from b.status
)
select line as "what migration 020 will change" from lines order by workspace_id, part, arrival, id;
