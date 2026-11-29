-- What Supabase changed on existing projects on 30 October 2026 (changelog 45329,
-- https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically):
-- a table or sequence created in "public" from then on is NOT granted to the API roles any more. Without an explicit
-- GRANT in the migration, a signed-in person gets "permission denied for table ..." (42501), whatever the row rules say.
-- The test database applies this after the live layout and before the migrations, so every migration has to bring its
-- own grants, exactly as it must on live. (Stricter than Supabase on purpose: every table privilege is taken away, not
-- only select, insert, update and delete.)
alter default privileges in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges in schema public revoke all on sequences from anon, authenticated, service_role;
