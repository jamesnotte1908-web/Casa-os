// The name the app and the assistant call the person signed in: the one they typed (at first start, or in Settings),
// kept with their login as display_name in Supabase's user_metadata, so no table is needed. Never guessed from the
// Google name or the email (James, 14 December 2026: his showed "Ibiza"). One source for the site and the Worker.
export const cleanName = s => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).trim();
export const typedName = user => cleanName(user && user.user_metadata && user.user_metadata.display_name);
