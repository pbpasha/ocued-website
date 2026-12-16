# OcuEd — Secure Second Administrator Account Handover

Version: 1.0  
Related: `docs/AUTHENTICATION.md`, `docs/SECURITY.md`, `PROJECT_STATE.md`

## Current application model

OcuEd uses Supabase Auth email/password identities. Admin status is determined by the server-side `public.is_ocued_admin()` check against `public.admin_users`. A browser menu or Gmail address alone does not confer admin privileges.

The current documented model is a binary administrator allowlist, not a granular role/permission system. Adding a user to `admin_users` grants the same broad administrator capability as existing admins, subject to the current RLS policies and application functions. Only grant this to a fully trusted person who is permitted to access all administrative and student-request information.

## Safe onboarding sequence

1. Confirm the exact Gmail address with the intended second administrator through a trusted channel. Do not infer or guess it.
2. The second person creates their own OcuEd account through the site's normal registration flow, or an existing Auth user is identified. They must control that mailbox and complete email confirmation if enabled.
3. An existing authorised administrator verifies the exact address and corresponding Supabase Auth user ID in Dashboard → Authentication → Users.
4. Before granting access, review current `admin_users` schema, RLS, grants, `is_ocued_admin()` definition and audit behaviour. The live function definition is not fully represented in the repository; inspect the actual project rather than assuming it.
5. Only after explicit owner confirmation, add the verified user ID to `public.admin_users` using the approved admin workflow/SQL editor. Do not use a browser-side insert or expose a service-role key.
6. Ask the new administrator to sign out and back in (or refresh their session) so fresh authorization claims/session state are used.
7. Verify with a negative test (ordinary student cannot access admin pages/data) and a positive test (the new admin can access the intended Command Centre). Record the access change in the audit trail/change log without storing unnecessary personal data.
8. Confirm the new administrator has MFA enabled and understands student-data confidentiality and production approval gates.

## SQL pattern — not to run until the identity is verified and owner approves

The existing authentication guide documents this pattern. Replace the example with the exact confirmed email, inspect the returned row first, and only then perform the insert. This is a privileged production data change; it is deliberately not executed by this documentation PR.

```sql
-- Read-only identity lookup first:
select id, email, email_confirmed_at
from auth.users
where lower(email) = lower('CONFIRMED_SECOND_ADMIN_EMAIL');

-- After independently verifying the exact single user ID and obtaining approval:
insert into public.admin_users (user_id)
select id
from auth.users
where lower(email) = lower('CONFIRMED_SECOND_ADMIN_EMAIL')
  and email_confirmed_at is not null
on conflict (user_id) do nothing;
```

Do not run the insert if the lookup returns zero or multiple rows, the mailbox is unconfirmed, the schema/constraint differs, or the owner has not approved the grant. Do not paste the user's ID, tokens or credentials into public documentation.

## Other systems need separate access grants

Supabase admin status does not automatically grant GitHub or Cloudflare access, and ChatGPT account access does not grant OcuEd admin status.

- **GitHub:** invite the person's own GitHub account to the repository/organisation with the minimum role required. Avoid sharing the owner's GitHub login or personal access token.
- **Supabase Dashboard:** invite their own account to the project/organisation with a role appropriate to their duties. Dashboard project membership and application-level `admin_users` are separate permissions.
- **Cloudflare:** invite their own account and assign least-privilege roles for the relevant zone/Worker. Do not share the account owner's credentials or API tokens.
- **ChatGPT:** the new account must connect its own GitHub/Supabase/Cloudflare integrations and authorise them independently. No connector tokens transfer from another ChatGPT account.
- **Email/notifications:** configure any sender or Telegram integration independently; never copy secrets into Git.

## Removal and recovery

When access is no longer needed, remove the named user's application admin row and separately revoke GitHub, Supabase Dashboard, Cloudflare and ChatGPT connector access. For sensitive access, also revoke sessions/tokens through the relevant provider; deleting an Auth user alone does not necessarily invalidate already-issued access tokens immediately. Follow the current provider guidance and verify access is denied.

## Not yet automated

This document does not create a second admin, send an invitation, change Supabase Auth, modify `admin_users`, or change GitHub/Cloudflare permissions. Those actions require the actual second Gmail address, confirmation of the person, and explicit approval for the production admin grant. No email address or credentials should be guessed.
