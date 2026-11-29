// Casa OS: the ONE place that turns a booking's stored facts into the label people see.
// Stored: status (enquiry | option | confirmed | cancelled; in_stay and completed are legacy and count as confirmed),
// checked_in_at, checked_out_at, the dates, and the payment lines. Everything else is derived here.
// The SQL function casa_stay_stage() must give the same answer (a test compares them on a grid of cases).
// No imports beyond dates, no DOM, no network.
import { diffDays } from './dates.js';

export const STAGE_LABEL = {
  inquiry: 'Inquiry', tentative: 'Tentative', confirmed: 'Confirmed', deposit_paid: 'Deposit paid', preparing: 'Preparing',
  checked_in: 'Checked in', checked_out: 'Checked out', completed: 'Completed', cancelled: 'Cancelled'
};

export function stayStage(b, today) {
  if (!b) return 'confirmed';
  if (b.status === 'cancelled') return 'cancelled';
  if (b.status === 'enquiry') return 'inquiry';
  if (b.status === 'option') return 'tentative';
  if (b.departure && b.departure < today) return 'completed';
  if (b.checked_out_at) return 'checked_out';
  if (b.checked_in_at || (b.arrival && b.arrival <= today)) return 'checked_in';
  if (b.arrival && diffDays(today, b.arrival) <= 2) return 'preparing';
  if ((b.payments || []).some(p => p && p.received)) return 'deposit_paid';
  return 'confirmed';
}

// What the Operations status picker may set, and what each choice writes. Stages that follow from dates or
// payments (preparing, deposit paid, completed) are shown but cannot be chosen: record the payment or wait for the day.
export const SETTABLE_STAGES = ['inquiry', 'tentative', 'confirmed', 'checked_in', 'checked_out', 'cancelled'];
export function stagePatch(stage, nowIso) {
  switch (stage) {
    case 'inquiry': return { status: 'enquiry', checked_in_at: null, checked_out_at: null };
    case 'tentative': return { status: 'option', checked_in_at: null, checked_out_at: null };
    case 'confirmed': return { status: 'confirmed', checked_in_at: null, checked_out_at: null };
    case 'checked_in': return { status: 'confirmed', checked_in_at: nowIso, checked_out_at: null };
    case 'checked_out': return { status: 'confirmed', checked_out_at: nowIso };
    case 'cancelled': return { status: 'cancelled' };
    default: return null;
  }
}
