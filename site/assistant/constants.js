// Casa OS assistant: closed value sets shared by the site, the Worker and the tests.
// No imports, no DOM, no network. Files in site/assistant/ are imported WITHOUT a ?v stamp.

// Expense and job categories. The keys of CATS in lib.js must equal this list (a test checks it).
export const CATEGORIES = ['garden', 'pool', 'gas', 'electricity', 'water', 'internet_tv', 'cleaning', 'laundry_linen', 'maintenance_repairs', 'appliances', 'pest_control', 'security_alarm', 'staff_wages', 'staff_social_security', 'chef_catering', 'concierge_services', 'transport_fuel', 'supplies_consumables', 'furniture_decor', 'insurance', 'property_tax_ibi', 'community_fees', 'licences_permits', 'professional_fees', 'agency_commission', 'bank_fees', 'marketing_photography', 'guest_refund', 'other'];

// The one stored booking status. 'in_stay' and 'completed' are legacy values that count as confirmed.
export const STAY_STATUS = ['enquiry', 'option', 'confirmed'];
export const STAY_STATUS_STORED = ['enquiry', 'option', 'confirmed', 'in_stay', 'completed', 'cancelled'];
export const INCOME_STATUS = ['confirmed', 'in_stay', 'completed'];
// The derived label shown on screen (see stage.js).
export const STAY_STAGES = ['inquiry', 'tentative', 'confirmed', 'deposit_paid', 'preparing', 'checked_in', 'checked_out', 'completed', 'cancelled'];

export const SOURCES = ['direct', 'airbnb', 'booking_com', 'agency', 'referral', 'returning', 'other'];
export const PAYMENT_METHODS = ['cash', 'transfer', 'card'];
export const EXPENSE_METHODS = ['cash', 'transfer', 'card', 'direct_debit'];
export const PAYMENT_LABELS = ['Deposit', 'Balance', 'Extra', 'Tip', 'Other'];

export const JOB_PRIORITIES = ['normal', 'high'];
export const JOB_KINDS = ['job', 'prep'];
export const PREP_PHASES = ['checkin', 'checkout', 'event', 'other'];
export const PREP_STATUS = ['pending', 'in_progress', 'completed', 'problem'];

export const ITEM_TYPES = ['service', 'event', 'request', 'preference'];
export const SERVICE_STATUS = ['requested', 'booked', 'confirmed', 'delivered', 'cancelled'];
export const EVENT_STATUS = ['planned', 'confirmed', 'done', 'cancelled'];
export const REQUEST_STATUS = ['received', 'assigned', 'in_progress', 'completed'];
export const PREF_KEYS = ['allergy', 'diet', 'children', 'mobility', 'bedroom', 'drinks', 'temperature', 'privacy', 'birthday', 'anniversary', 'vip', 'other'];

export const CONTACT_KINDS = ['guest', 'staff', 'vendor', 'agency', 'owner', 'other'];
export const NOTE_KINDS = ['note', 'rule'];
export const CHANNELS = ['whatsapp', 'email'];
export const PERIODS = ['this_month', 'last_month', 'this_year', 'last_year', 'all_time', 'custom'];
export const GROUPS = ['none', 'villa', 'month', 'category', 'agency'];

// Proposal lifecycle (assistant_proposals.status).
export const PROPOSAL_STATUS = ['pending', 'applied', 'dismissed', 'expired', 'undone', 'failed'];

// Limits enforced in code (the model's schema cannot enforce numbers or lengths).
export const LIMITS = {
  maxRounds: 5,              // model calls per owner message
  readRows: 10,              // rows returned by a read tool unless a smaller limit is asked
  readRowsMax: 25,
  askOptionsMin: 2,
  askOptionsMax: 6,
  textMax: 500,              // free text fields
  messageBodyMax: 4000,
  maxImageBytes: 6 * 1024 * 1024,
  maxPdfBytes: 8 * 1024 * 1024,
  maxAudioBytes: 10 * 1024 * 1024,
  maxTextChars: 4000,        // one owner message
  historyTurns: 12,          // earlier turns replayed word for word
  summaryEvery: 12,          // refresh the running summary after this many new turns
  maxRentCents: 1000000000,  // 10,000,000.00: a whole season in a large villa passes one million
  maxExpenseCents: 500000000, // 5,000,000.00: a renovation invoice passes 200,000
  maxRemovalsPerMessage: 3,  // cards that remove or cancel a record, per owner message
  maxNights: 365
};
