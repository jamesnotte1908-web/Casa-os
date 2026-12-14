// The name the app and the assistant call the person signed in: the one they typed (at first start, or in Settings),
// kept with their login as display_name in Supabase's user_metadata, so no table is needed. Never guessed from the
// Google name or the email (James, 14 December 2026: his showed "Ibiza"). One source for the site and the Worker.
export const cleanName = s => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).trim();
export const typedName = user => cleanName(user && user.user_metadata && user.user_metadata.display_name);
// What the name box holds when it is first asked: the first name on the Google account (given_name, else the first word
// of its full name), for him to keep or change (James, 14 December 2026: "auto fills it out, and after you can always
// change it if it's wrong"). Never the email: that is where "Ibiza" came from.
export const googleFirstName = user => {
  const m = (user && user.user_metadata) || {};
  return cleanName(m.given_name) || cleanName(m.full_name || m.name).split(' ')[0] || '';
};
