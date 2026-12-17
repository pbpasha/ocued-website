# OcuEd — Sign-in, accounts and the Supabase settings they need

## How it works

- Every visitor starts on the **public homepage** (`#welcomeScreen`). Its first screen has three buttons:
  **Student login**, **Create free account** (registration) and **Admin login**.
- The dashboard (`#appShell`) opens **only with a Supabase session**. Direct links such as `/#profile` or
  `/#admin-production` show the login card instead, then open the requested page after login.
- **Students**: register (name, email, password ≥ 8 characters, confirmed twice), confirm the email, log in,
  reset a forgotten password, see only their own profile and requests (enforced by RLS, not by the page).
- **Administrators** use the same Supabase sign-in. The page then asks the database `is_ocued_admin()`
  (which reads `admin_users`). If it says no, the Admin Login is refused and the session is signed out at once.
  Admin pages, admin data and Thesis Production are protected on the server by RLS, the request guard
  trigger and the production functions; hiding the admin menu in the browser is only cosmetic.
- **Logout** (top bar, or on the homepage) removes the session from the browser and returns to the homepage.
  A session that ends elsewhere (other tab, expiry) does the same.
- **Session restore**: a returning visitor with a saved session goes straight back to the dashboard page in the URL.
- Email links (confirmation, password reset) use fixed deployed origins, not the browser's current hostname:
  production returns to `https://ocued-site.eeyeboizz.workers.dev/`; staging returns to
  `https://ocued-staging.eeyeboizz.workers.dev/`. This prevents local-development and transient preview
  hostnames from becoming email redirect destinations. A reset link opens a "choose a new password" form,
  not the dashboard. An expired link shows an explanation on the homepage.

Code: `index.html`, sections `/* Public landing page */` (CSS), `<section class="landing" id="welcomeScreen">`
(markup), and the script block from `AUTH_REDIRECT` to the start-up block at the end.

## Supabase settings to check (Dashboard, browser only)

None of these change data. Do them before publishing the new page.

| # | Where (Supabase Dashboard → project `lnmkirecnigsybzbcqeg`) | Setting | Why |
|---|---|---|---|
| 1 | Authentication → URL Configuration → **Site URL** | `https://ocued-site.eeyeboizz.workers.dev/` | Fallback address for production email links. |
| 2 | Authentication → URL Configuration → **Redirect URLs** | Add `https://ocued-site.eeyeboizz.workers.dev/**` and `https://ocued-staging.eeyeboizz.workers.dev/**`. | Confirmation and reset links only return to addresses on this list; otherwise Supabase uses the Site URL. |
| 3 | Authentication → Sign In / Providers → **Email** | Enabled. **Confirm email: ON** (recommended). | With it ON, new students must click the email link before logging in (the page explains this and offers "Resend confirmation email"). With it OFF, registration logs in at once. Both work. |
| 4 | Authentication → Sign In / Providers → Email → **Minimum password length** | 8 (or more) | Matches the page's check. The server setting is the one that counts. |
| 5 | Authentication → **Emails** (templates) | Keep the default templates, which use `{{ .ConfirmationURL }}`. | The page reads the tokens Supabase puts in the returned link. Templates rewritten to the `token_hash` style are not handled. |
| 6 | Authentication → Emails → **SMTP settings** | For real use, connect your own email sender. | Supabase's built-in sender is for testing: only a few emails per hour, and only to team addresses on some plans. Many email services have a free tier; a paid plan is a cost decision for you. |
| 7 | Authentication → Rate limits | Defaults are fine. | The page shows a friendly "too many attempts" message. |
| 8 | Table `admin_users` | One row per administrator (`user_id` = the admin's id in Authentication → Users). | This is what `is_ocued_admin()` checks. Existing rows keep working. |

To add another administrator (this **changes data**, do it yourself in the SQL editor):

```sql
insert into public.admin_users(user_id)
select id from auth.users where email = 'new-admin@example.com';
```

## No database migration in this change

The sign-in gate, the homepage and the admin review buttons use existing tables, policies and functions only.
"Request clarification" is a status change to *Under review* plus an admin message; "Reject" is a status change
plus an optional message. The audit panel reads `ocued_audit_log` (migration 002), which only admins can read.

## Tests

`tests/phase2/phase2.test.js` (jsdom, fake Auth): visitor, deep links, registration (with and without email
confirmation), validation, resend, student login, wrong password, Admin Login refusal and success, forgot password,
reset link, expired link, logout, session restore.
`tests/browser/browser_compat.mjs` (Chromium, real supabase-js, real PostgREST + PostgreSQL, Auth stub issuing real
JWTs): the same flows end to end, including the reset link with real tokens and the stored session after logout.
Supabase's real Auth server and real email delivery are **not** tested; check them live (below).

## Live check after publishing (5 minutes, phone browser)

1. Open the site in a private tab: the homepage shows, not the dashboard.
2. Open `/#admin` in a private tab: the Admin Login card shows.
3. Register with a test email → the confirmation email arrives → its link returns to the site, signed in.
4. Logout → homepage. Log in again → dashboard. Reload → still signed in.
5. "Forgot password?" → email arrives → link opens "Choose a new password".
6. Admin Login with the test student → "This account does not have administrator access."
7. Admin Login with your admin account → Command Centre.
