// Casa OS assistant: THE registry. One entry per kind of thing the assistant can touch.
// The Worker builds the model's tool list from it and validates against it. The site builds cards from it.
// A test walks every write path in the forms and fails if one has no entry here (FORM_WRITES).
// No DOM, no network. Imported by the site as a module and bundled into the Worker.
import { CATEGORIES, STAY_STATUS, SOURCES, PAYMENT_METHODS, EXPENSE_METHODS, PAYMENT_LABELS, JOB_PRIORITIES, JOB_KINDS, PREP_PHASES, PREP_STATUS, ITEM_TYPES, SERVICE_STATUS, EVENT_STATUS, REQUEST_STATUS, PREF_KEYS, CONTACT_KINDS, NOTE_KINDS, CHANNELS, PERIODS, GROUPS, LIMITS } from './constants.js';
import { parseToolMoney } from './money.js';
import { isDate, isTime } from './dates.js';

// ---------------------------------------------------------------------------------------------------------------
// Field types. Every value the model sends is a string in ONE fixed format per type. Code converts and checks it.
//   date 'YYYY-MM-DD' · time 'HH:MM' · money '1500.50' · percent '15' · int '8' · bool 'yes'|'no' · enum exact value
//   text · villa / agency / contact / stay: an id (see the Worker's id guard)
// ---------------------------------------------------------------------------------------------------------------
const f = (type, label, more) => Object.assign({ type, label }, more || {});
const en = (label, values, more) => f('enum', label, Object.assign({ values }, more || {}));

export const TOOLS = {
  propose_stay: {
    table: 'bookings',
    actions: ['create', 'update', 'cancel', 'delete'],
    target: { create: 'none', update: 'stay', cancel: 'stay', delete: 'stay' },
    title: { create: 'Booking', update: 'Change a booking', cancel: 'Cancel a booking', delete: 'Remove a booking' },
    confirm: { create: 'Confirm booking', update: 'Apply the change', cancel: 'Yes, cancel it', delete: 'Yes, remove it' },
    required: { create: ['guest', 'arrival', 'departure'] },
    fields: {
      villa: f('villa', 'Villa'),
      guest: f('text', 'Guest'),
      arrival: f('date', 'Arrives'),
      departure: f('date', 'Leaves'),
      rent: f('money', 'Rent'),
      rent_per_night: f('money', 'Rent per night', { control: true }),
      rent_per_week: f('money', 'Rent per week', { control: true }),
      agency: f('agency', 'Agency'),
      commission_pct: f('percent', 'Commission'),
      status: en('Status', STAY_STATUS),
      source: en('Source', SOURCES),
      check_in_time: f('time', 'Check-in time'),
      check_out_time: f('time', 'Check-out time'),
      guests: f('int', 'Guests'),
      friend: f('bool', 'Friend or family'),
      deposit: f('money', 'Security deposit'),
      notes: f('text', 'Guest notes'),
      checked_in: f('bool', 'Checked in'),
      checked_out: f('bool', 'Checked out'),
      allow_overlap: f('bool', 'Overlap confirmed', { control: true }),
      allow_past: f('bool', 'Past dates confirmed', { control: true })
    },
    description: `Show the owner a card to create, change, cancel or remove a stay (a booking). Nothing is saved until he confirms the card.
Use it for: a new booking; new dates, guest name, rent, villa, agency, commission, status, booking source, guest count, planned check-in or check-out time; marking the guests as checked in or checked out; cancelling; removing a booking entered by mistake.
Do not use it for money received (propose_payment), services, events, guest requests or preferences (propose_stay_item), or prep tasks (propose_job).
A change to a stay that already exists is ALWAYS action "update" with the stay's id in target_id, never "create". Call find_stays first to get that id. If find_stays shows a stay for the same guest or the same dates, the owner almost certainly means that one.
action "create": target_id is empty. Needs guest, arrival and departure, and the owner must have said who pays (a rent, or friends or family, or "rent not agreed yet") and, when agencies exist, who brought the booking (direct or which agency). The villa is taken from the chat when the chat belongs to one villa; set "villa" only when the owner names a villa. In the All villas chat the villa must be named by the owner. If any of these is missing, ask him before calling this tool: one plain question for several missing things, ask_choice for a single one.
action "cancel": keeps the stay on record as cancelled (use when the guest is not coming). action "delete": removes a stay entered by mistake.
Fields (set only what the owner said or what changes):
- villa: a villa id from the list of villas.
- guest: the guest or family name as the owner said it.
- arrival, departure: YYYY-MM-DD. Departure is the day they leave.
- rent: TOTAL rent for the whole stay in euros, e.g. 8000 or 8000.50.
- rent_per_night, rent_per_week: when the owner gave a rate ("9,500 a night", "60,000 per week") and no total. Pass the rate here and leave rent out: the app multiplies it by the nights or weeks and shows the total on the card. Never multiply it yourself, and never put a rate in rent. New stays only.
- agency: an agency id from the list of agencies, or the name of an agency not in the list, or "none" when the owner said the booking is direct. Leave it out when he did not say.
- commission_pct: e.g. 15. Leave it out to use the agency's usual commission.
- status: enquiry, option or confirmed. A booking the owner does not call confirmed is an option.
- source: direct, airbnb, booking_com, agency, referral, returning, other.
- check_in_time, check_out_time: HH:MM in 24 hour time, e.g. 17:00.
- guests: number of guests. friend: yes ONLY when the owner said these are friends or family who do not pay; never assume it.
- deposit: security deposit amount. notes: notes about the guests.
- checked_in, checked_out: yes or no.
- allow_overlap: yes ONLY after the owner has answered your question and said he wants a second booking that overlaps an existing one.
- allow_past: yes ONLY after the owner has answered your question and confirmed dates that are in the past.`
  },

  propose_payment: {
    table: 'bookings',
    actions: ['record', 'update', 'delete'],
    target: { record: 'stay_or_none', update: 'payment', delete: 'payment' },
    title: { record: 'Money received', update: 'Change a payment', delete: 'Remove a payment' },
    confirm: { record: 'Confirm payment received', update: 'Apply the change', delete: 'Yes, remove it' },
    required: { record: ['amount'] },
    fields: {
      amount: f('money', 'Amount'),
      date: f('date', 'Received on'),
      method: en('Paid by', PAYMENT_METHODS),
      label: en('For', PAYMENT_LABELS),
      received: f('bool', 'Received'),
      due: f('date', 'Due'),
      payer: f('text', 'From'),
      villa: f('villa', 'Villa'),
      note: f('text', 'Note')
    },
    description: `Show the owner a card to record money he RECEIVED, or to change or remove a payment line on a stay. Nothing is saved until he confirms.
Use it for: a deposit, a balance, an extra or a tip paid by a guest or an agency. Money the owner PAYS OUT is an expense (propose_expense), never a payment.
action "record": target_id is the id of the stay the money is for, from find_stays. Look the stay up by the payer's name first; stays that have already ended are included and are valid targets. If no stay matches, or several could, ask who the money is from and which stay it is for with ask_choice. Only when the owner says the money belongs to no stay at all (for example a refund from a supplier or a one-off rental of the garden) use an empty target_id together with "payer" and "villa".
action "update" or "delete": target_id is the id of the payment line, from get_stay.
Fields:
- amount: in euros, e.g. 2000 or 350.50. Copy it from the owner's words; when he says "the balance" or "the rest", from the stay's open payment line (get_stay), or from its owed amount (what should still reach him: on an agency stay, what the agency still pays out). Never work an amount out yourself.
- date: the day the money arrived, YYYY-MM-DD. Leave it out for today.
- method: cash, transfer or card.
- label: Deposit, Balance, Extra, Tip or Other. Leave it out for rent: the app names the first payment line Deposit and a later one Balance, as the forms do. Extra, Tip or Other only for money that is not rent.
- received: yes or no (update only: mark a payment line as received or not received).
- due: YYYY-MM-DD (update only). note: a short note.
- payer, villa: only for money that belongs to no stay.`
  },

  propose_expense: {
    table: 'expenses',
    actions: ['create', 'update', 'delete'],
    target: { create: 'none', update: 'expense', delete: 'expense' },
    title: { create: 'Expense', update: 'Change an expense', delete: 'Remove an expense' },
    confirm: { create: 'Confirm expense', update: 'Apply the change', delete: 'Yes, remove it' },
    required: { create: ['amount'] },
    fields: {
      amount: f('money', 'Total'),
      vendor: f('text', 'Paid to'),
      category: en('Category', CATEGORIES),
      villa: f('villa', 'Villa', { allowShared: true }),
      date: f('date', 'Date'),
      method: en('Paid by', EXPENSE_METHODS),
      invoice_number: f('text', 'Invoice number'),
      base: f('money', 'Base imponible'),
      iva: f('money', 'IVA'),
      iva_pct: f('percent', 'IVA rate'),
      description: f('text', 'Description')
    },
    description: `Show the owner a card to add, change or remove an expense: money he PAID OUT (invoices, bills, wages, cash to a supplier). Nothing is saved until he confirms.
Money he RECEIVED is never an expense (propose_payment). A service booked for a guest is a stay item (propose_stay_item), even when it has a cost.
action "create": target_id is empty. Needs amount. After an invoice photo, copy the values from the reading exactly; the receipt file is attached by the app. action "update" or "delete": target_id is the expense id from find_expenses.
Fields:
- amount: the total paid, IVA included, in euros, e.g. 350.50.
- vendor: who was paid, as written.
- category: one of ${CATEGORIES.join(', ')}. Use "other" only when nothing fits.
- villa: a villa id, or "shared" for a cost that belongs to no single villa. In a villa chat leave it out to use that villa.
- date: YYYY-MM-DD, the invoice or payment date. Leave it out for today.
- method: cash, transfer, card or direct_debit.
- invoice_number: as printed.
- base, iva, iva_pct: only when the document states them. Never calculate IVA yourself.
- description: a few words on what it was for.`
  },

  propose_job: {
    table: 'tasks',
    actions: ['create', 'update', 'complete', 'delete'],
    target: { create: 'none', update: 'job', complete: 'job', delete: 'job' },
    title: { create: 'Job', update: 'Change a job', complete: 'Job done', delete: 'Remove a job' },
    confirm: { create: 'Confirm job', update: 'Apply the change', complete: 'Confirm', delete: 'Yes, remove it' },
    required: { create: ['title'] },
    fields: {
      title: f('text', 'Job'),
      villa: f('villa', 'Villa', { allowShared: true }),
      person: f('contact', 'Who', { allowName: true }),
      due: f('date', 'Due'),
      category: en('Type', CATEGORIES),
      priority: en('Priority', JOB_PRIORITIES),
      kind: en('Kind', JOB_KINDS),
      stay: f('stay', 'Stay'),
      phase: en('Phase', PREP_PHASES),
      status: en('Status', PREP_STATUS),
      note: f('text', 'Note')
    },
    description: `Show the owner a card to add, change, complete or remove a job. Nothing is saved until he confirms.
There are two kinds. A general job ("fix the pool pump", "gas check on Friday") belongs to a villa or to all villas. A prep task belongs to one stay (the check-in and check-out checklist of that stay: clean, prepare beds, inspection).
Something a guest asked for is a request (propose_stay_item), not a job.
action "create": target_id is empty. Needs title. For a prep task also set kind=prep and stay. action "update", "complete" or "delete": target_id is the job id from find_jobs.
Fields:
- title: the job in a few words, in the owner's language.
- villa: a villa id, or "shared" for all villas. In a villa chat leave it out to use that villa.
- person: who does it. A contact id from find_contacts, or the name as said when the person is not in the contacts.
- due: YYYY-MM-DD.
- category: one of the expense categories (pool, garden, cleaning, maintenance_repairs, ...).
- priority: normal or high.
- kind: job (default) or prep. stay: the stay id, for a prep task. phase: checkin, checkout, event or other.
- status: pending, in_progress, completed or problem (prep tasks only; use action "complete" to finish a general job).
- note: a short note.`
  },

  propose_stay_item: {
    table: 'guest_services',
    actions: ['add', 'update', 'delete'],
    target: { add: 'none', update: 'item', delete: 'item' },
    title: { add: 'For a stay', update: 'Change it', delete: 'Remove it' },
    confirm: { add: 'Confirm', update: 'Apply the change', delete: 'Yes, remove it' },
    required: { add: ['item_type', 'stay', 'name'] },
    fields: {
      item_type: en('Kind', ITEM_TYPES),
      stay: f('stay', 'Stay'),
      name: f('text', 'What'),
      date: f('date', 'Date'),
      time: f('time', 'Time'),
      end_time: f('time', 'Until'),
      provider: f('text', 'Provider'),
      price: f('money', 'Charged to guest'),
      cost: f('money', 'Costs you'),
      status: f('text', 'Status'),
      location: f('text', 'Where'),
      guests: f('int', 'Guests'),
      person: f('text', 'Who handles it'),
      pref_key: en('Type', PREF_KEYS),
      notes: f('text', 'Notes')
    },
    description: `Show the owner a card to add, change or remove something that belongs to one stay. Nothing is saved until he confirms.
item_type says what it is:
- service: an extra arranged for the guests (private chef, boat, airport transfer, massage). A price charged to the guest counts as an extra in the accounts.
- event: something happening during the stay (birthday dinner, wedding, party).
- request: something the guests asked for (towels, a cot, late check-out, a taxi).
- preference: something to remember about the guest (allergy, diet, children, preferred bedroom, birthday).
The bill the owner pays the chef or the boat company is an expense (propose_expense), separate from the service.
action "add": target_id is empty. Needs item_type, stay (the stay id from find_stays) and name. action "update" or "delete": target_id is the id of the service, event or request from get_stay. Preferences are changed by adding a new one or deleting the old one.
Fields:
- item_type: service, event, request or preference.
- stay: the stay id.
- name: the service or event name, the request in the guests' words, or the preference itself ("vegetarian", "peanut allergy").
- date: YYYY-MM-DD, a day inside the stay. time, end_time: HH:MM.
- provider: who delivers the service. price: what the guest is charged. cost: what it costs the owner.
- status: service: requested, booked, confirmed, delivered, cancelled. event: planned, confirmed, done, cancelled. request: received, assigned, in_progress, completed.
- location, guests: for events. person: who handles a request.
- pref_key: ${PREF_KEYS.join(', ')} (preferences only).
- notes: a short note.`
  },

  propose_contact: {
    table: 'contacts',
    actions: ['save', 'update', 'delete'],
    target: { save: 'none', update: 'contact', delete: 'contact' },
    title: { save: 'Contact', update: 'Change a contact', delete: 'Remove a contact' },
    confirm: { save: 'Save contact', update: 'Apply the change', delete: 'Yes, remove it' },
    required: { save: ['name'] },
    fields: {
      name: f('text', 'Name'),
      kind: en('Kind', CONTACT_KINDS),
      role: f('text', 'Role'),
      phone: f('text', 'Phone'),
      email: f('text', 'Email'),
      commission_pct: f('percent', 'Commission'),
      notes: f('text', 'Notes')
    },
    description: `Show the owner a card to save, change or remove a person or company: guests, staff (gardener, cleaner), suppliers and agencies, with phone, email and role. Nothing is saved until he confirms.
Use it when the owner gives a phone number, an email address, says who someone is, or sets what an agency takes ("Ibiza Luxury takes 15%").
Call find_contacts first. If the person or company exists, use action "update" with its id in target_id and set only what changes. Use "save" with an empty target_id only for someone who is not in the contacts yet.
Fields:
- name: the person or company.
- kind: guest, staff, vendor, agency, owner or other.
- role: what they do, in a word or two (gardener, cleaner, plumber, accountant).
- phone: with the country code when given, e.g. +34 600 111 222. email: the address as given. Never invent either.
- commission_pct: agencies only, e.g. 15.
- notes: a short note.`
  },

  propose_note: {
    table: 'notes',
    actions: ['save', 'delete'],
    target: { save: 'none', delete: 'note' },
    title: { save: 'Remember this', delete: 'Forget this' },
    confirm: { save: 'Yes, remember it', delete: 'Yes, forget it' },
    required: { save: ['text'] },
    fields: {
      text: f('text', 'Note'),
      kind: en('Kind', NOTE_KINDS),
      villa: f('villa', 'Villa', { allowShared: true })
    },
    description: `Show the owner a card to keep or remove a note or a standing rule. Nothing is saved until he confirms.
A note is something about a villa that is not a job or a contact (the gate code, where the spare key is). A rule is how the owner wants things done from now on ("always ask before assuming a villa", "bookings from friends are never charged").
Do not use it for a phone number, an email or an agency's commission (propose_contact), a guest's allergy or preference (propose_stay_item), or anything that is a record.
action "save": target_id is empty. action "delete": target_id is the note or rule id from search_history.
Fields:
- text: the note or rule in one or two plain sentences, in the owner's language.
- kind: note or rule.
- villa: a villa id, or "shared" when it applies to all villas. In a villa chat leave it out to use that villa.`
  }
};

// Tools with their own small fixed shape.
export const MESSAGE_TOOL = {
  name: 'propose_message',
  title: 'Message to send', confirm: 'Open and send',
  description: `Show the owner a card with a WhatsApp or email message ready to send to one contact. The app opens WhatsApp or mail with the text in place; the owner presses send himself. Nothing is sent by you.
Use it when the owner asks you to write, send, tell, remind or message someone. When he only asks for someone's number or address, answer from find_contacts instead.
Call find_contacts first and pass the contact's id. If the contact has no phone number for WhatsApp or no address for email, say what is missing and ask for it; never invent one.
- contact_id: the id from find_contacts.
- channel: whatsapp or email.
- subject: a few words (email only; use an empty string for WhatsApp).
- body: the full message, in the recipient's language, ready to send, signed with the owner's first name. If the owner did not say what the message should say, ask him.
- include: "open_jobs" when the owner asks to send this person their to-do list or open jobs. The app then inserts that person's open jobs from the database where the body has a line containing only [JOBS]. Do not type the jobs yourself. Otherwise "none".
- summary: one line for the card.`,
  input_schema: {
    type: 'object',
    properties: {
      contact_id: { type: 'string', description: 'Contact id from find_contacts.' },
      channel: { type: 'string', enum: CHANNELS },
      subject: { type: 'string', description: 'Email subject. Empty string for WhatsApp.' },
      body: { type: 'string', description: 'The full message text. Put a line containing only [JOBS] where the open jobs go when include is open_jobs.' },
      include: { type: 'string', enum: ['none', 'open_jobs'] },
      summary: { type: 'string', description: 'One line for the card.' }
    },
    required: ['contact_id', 'channel', 'subject', 'body', 'include', 'summary'],
    additionalProperties: false
  }
};

export const EXPORT_TOOL = {
  name: 'make_export',
  title: 'For your accountant', confirm: 'Make the file',
  description: `Show the owner a card to make the accountant's spreadsheet of expenses for a period. The app builds the file from the database when he confirms.
Use it when he asks for the export, the spreadsheet, the file for the accountant or "the expenses for Excel".
- period: this_month, last_month, this_year, last_year, all_time or custom.
- from, to: YYYY-MM-DD for a custom period, otherwise empty strings.
- villa_id: a villa id, or an empty string for all villas.
- summary: one line for the card.`,
  input_schema: {
    type: 'object',
    properties: {
      period: { type: 'string', enum: PERIODS },
      from: { type: 'string', description: 'YYYY-MM-DD for a custom period, otherwise an empty string.' },
      to: { type: 'string', description: 'YYYY-MM-DD for a custom period, otherwise an empty string.' },
      villa_id: { type: 'string', description: 'A villa id, or an empty string for all villas.' },
      summary: { type: 'string', description: 'One line for the card.' }
    },
    required: ['period', 'from', 'to', 'villa_id', 'summary'],
    additionalProperties: false
  }
};

export const ASK_TOOL = {
  name: 'ask_choice',
  description: `Ask the owner ONE question with two to six buttons, then stop and wait for his answer. This ends your turn.
Use it whenever you would otherwise have to guess: several stays, people or expenses match; the villa is not named in the All villas chat; it is unclear whether he wants to change an existing record or add a new one; an amount, a date or a payer is missing and you cannot proceed without it.
Each option is the full text of one button, written so that it stands on its own ("Smith · Can Roca · 12 to 19 June 2027"). Do not add options like "Other" or "Cancel": the owner can always type instead.
Do not use it for things you can look up, and do not ask for details that are optional.`,
  input_schema: {
    type: 'object',
    properties: {
      question: { type: 'string', description: 'The question, one short sentence in the owner\'s language.' },
      options: { type: 'array', items: { type: 'string' }, description: 'Two to six button texts.' }
    },
    required: ['question', 'options'],
    additionalProperties: false
  }
};

// Read tools. Not strict (optional filters), validated by the Worker. Fixed order.
const D = 'YYYY-MM-DD';
export const READ_TOOLS = [
  {
    name: 'find_stays',
    description: `Search the stays (bookings) in the database. Returns for each match: id, guest, villa, arrival, departure, nights, status, rent, paid, owed and agency.
Call it before ANY change to a stay, before recording a payment, and for any question about guests, dates or money owed. Ids mentioned earlier in the conversation are not valid: look the stay up again.
The guest name match ignores accents and case and works on part of a name. Without filters it returns current and upcoming stays plus stays that ended in the last 12 months, the nearest first. Stays that have ended are included on purpose: a guest can still pay after leaving.
If several stays match what the owner said and you cannot tell which one he means, do not choose: call ask_choice with those stays as options.`,
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Guest or family name, or part of it. Leave out to list stays.' },
        villa_id: { type: 'string', description: 'Only this villa. A villa id from the list of villas.' },
        from: { type: 'string', description: 'Only stays that overlap the period from this day. ' + D },
        to: { type: 'string', description: 'Only stays that overlap the period up to this day. ' + D },
        status: { type: 'string', enum: ['any', 'enquiry', 'option', 'confirmed', 'cancelled'], description: 'Default: every status except cancelled.' },
        when: { type: 'string', enum: ['any', 'upcoming', 'current', 'past'], description: 'Default any.' },
        owing_only: { type: 'boolean', description: 'true to return only stays that still owe money.' },
        limit: { type: 'integer', description: 'Rows to return, default 10.' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'get_stay',
    description: `Return one stay in full: its payment lines with their ids, extras, planned check-in and check-out times, whether the guests have checked in or out, booking source, prep tasks, services, events, guest requests and guest preferences.
Call it when you need the id of a payment line, service, event, request or prep task, or when the owner asks for details of one stay.`,
    input_schema: { type: 'object', properties: { stay_id: { type: 'string', description: 'The stay id from find_stays.' } }, required: ['stay_id'], additionalProperties: false }
  },
  {
    name: 'find_expenses',
    description: `Search expenses. Returns for each match: id, date, vendor, category, description, total, base, IVA, payment method, invoice number, villa and whether a receipt is attached.
Call it before changing or removing an expense, to check whether an invoice is already entered, and for questions about what was spent on something. For sums over a period use get_totals instead.
Without filters it returns the most recently added expenses first, so "the last expense" is the first row.`,
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Vendor name or words from the description.' },
        villa_id: { type: 'string', description: 'Only this villa.' },
        category: { type: 'string', enum: CATEGORIES },
        from: { type: 'string', description: D }, to: { type: 'string', description: D },
        invoice_number: { type: 'string' },
        amount: { type: 'string', description: 'Exact total in euros, e.g. 350.50.' },
        order: { type: 'string', enum: ['recently_added', 'date'], description: 'Default recently_added.' },
        limit: { type: 'integer', description: 'Rows to return, default 10.' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'find_jobs',
    description: `Search jobs and the prep tasks of stays. Returns for each match: id, type (job or prep), title, villa, who does it, due date, status, and for a prep task its stay.
Call it before changing, completing or removing a job, and for questions like "what is still to do at Villa Sol" or "what does Bob have open".`,
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words from the job title.' },
        villa_id: { type: 'string', description: 'Only this villa.' },
        person: { type: 'string', description: 'Name of the person who does it.' },
        contact_id: { type: 'string', description: 'Contact id of the person, from find_contacts.' },
        status: { type: 'string', enum: ['open', 'done', 'all'], description: 'Default open.' },
        type: { type: 'string', enum: ['any', 'job', 'prep'], description: 'Default any.' },
        due_from: { type: 'string', description: D }, due_to: { type: 'string', description: D },
        limit: { type: 'integer', description: 'Rows to return, default 10.' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'find_contacts',
    description: `Search the people and companies the owner deals with: guests, staff, suppliers and agencies. Returns for each match: id, name, kind, role, phone, email, and for an agency its commission.
Call it before saving or changing a contact, before writing a message to someone, when a job is given to a named person, and for questions like "what is the gardener's number".`,
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'A name, part of a name, or a role such as gardener.' },
        kind: { type: 'string', enum: ['any'].concat(CONTACT_KINDS), description: 'Default any.' },
        limit: { type: 'integer', description: 'Rows to return, default 10.' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'get_totals',
    description: `Return the money totals for a period, calculated by the database: income booked, agency commission, extras, expenses, net, money received, and what is still owed.
Call it for every question about how much was earned, spent, received or owed. Never add amounts up yourself and never state a total that did not come from this tool. For the list of who still owes, use find_stays with owing_only.`,
    input_schema: {
      type: 'object',
      properties: {
        period: { type: 'string', enum: PERIODS, description: '"this year" is this_year. Use custom with from and to for anything else.' },
        from: { type: 'string', description: D + ', custom period only.' }, to: { type: 'string', description: D + ', custom period only.' },
        villa_id: { type: 'string', description: 'Only this villa. Leave out for all villas.' },
        group_by: { type: 'string', enum: GROUPS, description: 'Break the totals down. Default none.' }
      },
      required: ['period'],
      additionalProperties: false
    }
  },
  {
    name: 'search_history',
    description: `Search what is not a record: older messages of this chat (beyond the recent ones you can see), villa notes, and the owner's standing rules. Returns short matching passages with their date, and ids for notes and rules.
Call it when the owner refers to something said a while ago, asks about a villa detail such as a gate code, or before removing a note or rule.`,
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'A few words to look for.' },
        limit: { type: 'integer', description: 'Rows to return, default 8.' }
      },
      required: ['query'],
      additionalProperties: false
    }
  }
];

export const READ_TOOL_NAMES = READ_TOOLS.map(t => t.name);
export const RECORD_TOOL_NAMES = Object.keys(TOOLS);
export const WRITE_TOOL_NAMES = RECORD_TOOL_NAMES.concat([MESSAGE_TOOL.name, EXPORT_TOOL.name, ASK_TOOL.name]);
export const PROPOSE_TOOL_NAMES = RECORD_TOOL_NAMES.concat([MESSAGE_TOOL.name, EXPORT_TOOL.name]);

function recordToolDefinition(name) {
  const t = TOOLS[name];
  return {
    name,
    description: t.description,
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: t.actions },
        target_id: { type: 'string', description: 'The id of the record to change, taken from a read tool in this turn. An empty string when creating.' },
        set: {
          type: 'array',
          description: 'The values to set. One entry per field. Only fields the owner gave or that change.',
          items: {
            type: 'object',
            properties: {
              field: { type: 'string', enum: Object.keys(t.fields) },
              value: { type: 'string', description: 'The value as text in the format given for that field.' }
            },
            required: ['field', 'value'],
            additionalProperties: false
          }
        },
        summary: { type: 'string', description: 'One line that says what this card is, in the owner\'s language.' }
      },
      required: ['action', 'target_id', 'set', 'summary'],
      additionalProperties: false
    }
  };
}

// The complete tool list for the model, in one fixed order so the prompt cache holds: 7 read tools, then 10 write tools.
// No tool is "strict". On 14 December 2026, the first live call, the API refused our 10 strict tools with "The compiled
// grammar is too large" and the new assistant answered nothing at all. Strict only guaranteed the shape of the input,
// and the Worker checks every input itself (parseCall below, propose.js, the ask_choice check in chat.js): a wrong
// shape goes back to the model as REJECTED with what to fix.
let cached = null;
export function claudeTools() {
  if (cached) return cached;
  const plain = d => ({ name: d.name, description: d.description, input_schema: d.input_schema });
  cached = READ_TOOLS.map(plain)
    .concat(RECORD_TOOL_NAMES.map(recordToolDefinition))
    .concat([plain(MESSAGE_TOOL), plain(EXPORT_TOOL), plain(ASK_TOOL)]);
  return cached;
}

// ---------------------------------------------------------------------------------------------------------------
// Value parsing: one string format per type. Returns { ok: true, value } or { ok: false, error } where error is
// an instruction the model can act on.
// ---------------------------------------------------------------------------------------------------------------
const clean = v => String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim();

export function parseField(def, raw) {
  const s = clean(raw);
  switch (def.type) {
    case 'date':
      return isDate(s) ? { ok: true, value: s } : { ok: false, error: 'must be a real date written as YYYY-MM-DD, e.g. 2027-06-12' };
    case 'time': {
      const m = s.match(/^(\d{1,2}):(\d{2})$/);
      const v = m ? m[1].padStart(2, '0') + ':' + m[2] : s;
      return isTime(v) ? { ok: true, value: v } : { ok: false, error: 'must be a time written as HH:MM in 24 hour time, e.g. 17:00' };
    }
    case 'money': {
      const c = parseToolMoney(s);
      if (c === null) return { ok: false, error: 'must be an amount in euros written as a plain number with a dot for cents and no thousands separator, e.g. 1500 or 1500.50' };
      return { ok: true, value: c };
    }
    case 'percent': {
      const m = s.replace(/%$/, '').trim();
      if (!/^\d{1,3}(\.\d{1,2})?$/.test(m) || Number(m) > 100) return { ok: false, error: 'must be a percentage between 0 and 100 written as a number, e.g. 15' };
      return { ok: true, value: Math.round(Number(m) * 100) }; // basis points
    }
    case 'int':
      return /^\d{1,4}$/.test(s) ? { ok: true, value: Number(s) } : { ok: false, error: 'must be a whole number, e.g. 8' };
    case 'bool': {
      const l = s.toLowerCase();
      if (['yes', 'true', 'y', '1'].includes(l)) return { ok: true, value: true };
      if (['no', 'false', 'n', '0'].includes(l)) return { ok: true, value: false };
      return { ok: false, error: 'must be yes or no' };
    }
    case 'enum': {
      const hit = def.values.find(v => v.toLowerCase() === s.toLowerCase().replace(/[\s-]+/g, '_')) || def.values.find(v => v.toLowerCase() === s.toLowerCase());
      return hit ? { ok: true, value: hit } : { ok: false, error: 'must be one of: ' + def.values.join(', ') };
    }
    case 'text':
      if (!s) return { ok: false, error: 'must not be empty' };
      if (s.length > LIMITS.textMax) return { ok: false, error: 'is too long; keep it under ' + LIMITS.textMax + ' characters' };
      return { ok: true, value: s };
    case 'villa': case 'agency': case 'contact': case 'stay':
      // references are resolved by the Worker (it knows which ids were looked up); here only "not empty"
      return s ? { ok: true, value: s } : { ok: false, error: 'must not be empty' };
    default:
      return { ok: false, error: 'has an unknown type' };
  }
}

// Structural check of one record-tool call. Returns { ok, action, targetId, values: {field: typed}, errors: [text] }.
// "values" holds parsed values keyed by field. Database checks (ids, clashes, duplicates) are the Worker's job.
export function parseCall(toolName, input) {
  const t = TOOLS[toolName];
  const errors = [];
  if (!t) return { ok: false, errors: ['Unknown tool ' + toolName] };
  const inp = input && typeof input === 'object' ? input : {};
  // (not strict: a list or an object where text belongs is refused, never turned into "[object Object]" on a card)
  for (const k of ['action', 'target_id', 'summary']) if (inp[k] !== undefined && inp[k] !== null && typeof inp[k] === 'object') errors.push(k + ' must be text, not a list or an object');
  const action = t.actions.find(a => typeof inp.action === 'string' && a === inp.action.toLowerCase());
  if (!action) errors.push('action must be one of: ' + t.actions.join(', '));
  const targetId = clean(inp.target_id);
  const values = {};
  // (the tools are not strict, so the shape is checked here: a list of { field, value }, each value one piece of text)
  if (inp.set !== undefined && inp.set !== null && !Array.isArray(inp.set)) errors.push('set must be a list of { "field": ..., "value": ... } entries');
  const set = Array.isArray(inp.set) ? inp.set : [];
  for (const item of set) {
    const name = clean(item && item.field).toLowerCase();
    const def = t.fields[name];
    if (!def) { errors.push('"' + name + '" is not a field of ' + toolName + '. Fields: ' + Object.keys(t.fields).join(', ')); continue; }
    if (Object.prototype.hasOwnProperty.call(values, name)) { errors.push('"' + name + '" is set twice; set each field once'); continue; }
    if (item.value !== null && typeof item.value === 'object') { errors.push('"' + name + '" must be one value written as text, not a list or an object'); continue; }
    const r = parseField(def, item.value);
    if (!r.ok) errors.push('"' + name + '" ' + r.error + ' (you sent "' + clean(item.value).slice(0, 60) + '")');
    else values[name] = r.value;
  }
  if (action) {
    const kind = t.target[action];
    if (kind === 'none' && targetId) errors.push('target_id must be an empty string for action "' + action + '"');
    if (kind !== 'none' && kind !== 'stay_or_none' && !targetId) errors.push('target_id is required for action "' + action + '": look the record up with a read tool and pass its id');
  }
  const summary = clean(inp.summary).slice(0, 200);
  return { ok: errors.length === 0, action, targetId, values, summary, errors };
}

export const fieldDef = (tool, field) => (TOOLS[tool] && TOOLS[tool].fields[field]) || null;
export const fieldLabel = (tool, field) => { const d = fieldDef(tool, field); return d ? d.label : field; };
export function toolTitle(tool, action) {
  if (tool === MESSAGE_TOOL.name) return MESSAGE_TOOL.title;
  if (tool === EXPORT_TOOL.name) return EXPORT_TOOL.title;
  const t = TOOLS[tool]; return t ? (t.title[action] || 'Record') : 'Record';
}
export function confirmLabel(tool, action) {
  if (tool === MESSAGE_TOOL.name) return MESSAGE_TOOL.confirm;
  if (tool === EXPORT_TOOL.name) return EXPORT_TOOL.confirm;
  const t = TOOLS[tool]; return t ? (t.confirm[action] || 'Confirm') : 'Confirm';
}

// ------------------------------------------------------------------ the forms, mapped
// Every place a FORM writes a record, and the assistant action that reaches the same thing by chat.
// tests/form-writes.test.mjs scans site/ for write calls and fails when one is missing here, so a new form feature
// cannot ship without someone deciding how the assistant reaches it. { no: reason } marks what is form-only on purpose.
const SETUP = 'Set up once in Settings by the owner; not something to dictate in a chat.';
export const FORM_WRITES = {
  'bookings.insert': { by: ['propose_stay.create', 'propose_payment.record'] },
  'bookings.update': { by: ['propose_stay.update', 'propose_stay.cancel', 'propose_payment.record', 'propose_payment.update', 'propose_payment.delete'] },
  'bookings.delete': { by: ['propose_stay.delete'] },
  'expenses.insert': { by: ['propose_expense.create'] },
  'expenses.update': { by: ['propose_expense.update'] },
  'expenses.delete': { by: ['propose_expense.delete'] },
  'tasks.insert': { by: ['propose_job.create'] },
  'tasks.update': { by: ['propose_job.update', 'propose_job.complete'] },
  'tasks.delete': { by: ['propose_job.delete'] },
  'stay_tasks.insert': { by: ['propose_job.create'] },
  'stay_tasks.update': { by: ['propose_job.update', 'propose_job.complete'] },
  'guest_services.insert': { by: ['propose_stay_item.add'] },
  'guest_services.update': { by: ['propose_stay_item.update'] },
  'guest_services.delete': { by: ['propose_stay_item.delete'] },
  'stay_events.insert': { by: ['propose_stay_item.add'] },
  'stay_events.delete': { by: ['propose_stay_item.delete'] },
  'guest_requests.insert': { by: ['propose_stay_item.add'] },
  'guest_requests.update': { by: ['propose_stay_item.update'] },
  // a guest's preferences and contact details by chat; the guest photo and the VIP mark stay in the guest form
  'guests.insert': { by: ['propose_stay_item.add', 'propose_contact.save'] },
  'guests.update': { by: ['propose_stay_item.add', 'propose_stay_item.delete', 'propose_contact.update'] },
  'agencies.insert': { by: ['propose_contact.save', 'propose_stay.create'] },
  'agencies.update': { by: ['propose_contact.update'] },
  'agencies.delete': { by: ['propose_contact.delete'] },
  // the old "What it has learned" list. Its successor by chat is a note or a standing rule; the list goes with the old assistant (8.11).
  'facts.insert': { by: ['propose_note.save', 'propose_contact.save'] },
  'facts.update': { by: ['propose_note.save', 'propose_note.delete', 'propose_contact.update'] },
  // Settings: Contacts, and Notes and rules. The same tables the assistant's cards write.
  'contacts.insert': { by: ['propose_contact.save'] },
  'contacts.update': { by: ['propose_contact.update'] },
  'contacts.delete': { by: ['propose_contact.delete'] },
  'notes.insert': { by: ['propose_note.save'] },
  'notes.delete': { by: ['propose_note.delete'] },
  // form-only on purpose
  'houses.insert': { no: 'A villa is created in Settings with its name, colour and photo. ' + SETUP },
  'houses.update': { no: 'A villa is edited in Settings (name, colour, photo). A note about a villa is saved by chat with propose_note.' },
  'houses.delete': { no: 'Deleting a villa removes everything filed under it and asks twice. It is never proposed by the assistant.' },
  'house_default_tasks.insert': { no: 'The standard check-in and check-out list of a villa. ' + SETUP },
  'house_default_tasks.delete': { no: 'The standard check-in and check-out list of a villa. ' + SETUP },
  'members.insert': { no: 'Who may open the workspace is decided by the owner in Settings, never by a sentence in a chat.' },
  'members.update': { no: 'Who may open the workspace is decided by the owner in Settings, never by a sentence in a chat.' },
  'members.delete': { no: 'Who may open the workspace is decided by the owner in Settings, never by a sentence in a chat.' },
  'workspaces.insert': { no: 'The first-run setup of an invited account. There is no chat before a workspace exists.' }
};
