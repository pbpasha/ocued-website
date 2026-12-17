-- Security hardening (migration 037): client roles must never hold TRUNCATE, REFERENCES or TRIGGER on any table.
-- TRUNCATE bypasses row-level security, so a grant to anon/authenticated would let anyone with the public key
-- empty a table. university_guidelines had inherited these from default privileges; this removes them everywhere
-- and stops future tables from inheriting them.
begin;
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke truncate, references, trigger on tables from anon, authenticated;
commit;
