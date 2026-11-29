-- Read-only. Run this BEFORE sql/migrations/020_status.sql and look at the result.
-- It lists every booking whose status will change, and how the income total moves.
-- Nothing here changes any data.

-- 1. Bookings whose status changes
select b.id, b.guest_name, b.arrival, b.departure, b.rent_cents / 100.0 as rent_eur,
       b.status as status_now, b.ops_status as label_in_operations,
       case b.ops_status
         when 'cancelled' then 'cancelled'
         when 'inquiry' then 'enquiry'
         when 'tentative' then 'option'
         else case when b.status in ('confirmed', 'in_stay', 'completed') then b.status else 'confirmed' end
       end as status_after
from bookings b
where b.deleted_at is null and b.ops_status is not null
  and ( (b.ops_status = 'cancelled' and b.status <> 'cancelled')
     or (b.ops_status = 'inquiry'   and b.status <> 'enquiry')
     or (b.ops_status = 'tentative' and b.status <> 'option')
     or (b.ops_status in ('confirmed', 'deposit_paid', 'preparing', 'checked_in', 'checked_out', 'completed')
         and b.status not in ('confirmed', 'in_stay', 'completed')) )
order by b.arrival;

-- 2. Income booked per workspace, before and after (all time, paying guests only)
select b.workspace_id,
       sum(b.rent_cents) filter (where b.status in ('confirmed', 'in_stay', 'completed')) / 100.0 as booked_before_eur,
       sum(b.rent_cents) filter (where
         case b.ops_status
           when 'cancelled' then false
           when 'inquiry' then false
           when 'tentative' then false
           when 'confirmed' then true when 'deposit_paid' then true when 'preparing' then true
           when 'checked_in' then true when 'checked_out' then true when 'completed' then true
           else b.status in ('confirmed', 'in_stay', 'completed')
         end) / 100.0 as booked_after_eur
from bookings b
where b.deleted_at is null and not coalesce(b.friend, false)
group by b.workspace_id;
