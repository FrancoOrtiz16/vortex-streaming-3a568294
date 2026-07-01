## Plan: Fix registration flow (email confirmation + required display name)

### Issue 1 — Email confirmation not arriving

Findings from the code:
- `AuthPage.tsx` already passes `emailRedirectTo: window.location.origin` in `signUp` — correct.
- No custom SMTP / no `auth-email-hook` in the project (`supabase/functions/` only has `admin-reset-password` and `notify-expiration`). Emails rely on the default Lovable Cloud auth email service.
- The most common root cause in this setup is that **"Confirm email" is disabled** in auth config (so no confirmation code is ever sent), OR auto-confirm is on. We'll verify and correct via `supabase--configure_auth`:
  - `auto_confirm_email: false` (so a confirmation email IS required and sent)
  - `disable_signup: false`
  - `external_anonymous_users_enabled: false`
  - `password_hibp_enabled: true` (leaked password protection best practice)
- Also fix a subtle bug in the current sign-up path: after `signUp`, the code does a client-side `insert` into `profiles`. There is already a `handle_new_user` DB trigger that inserts the profile automatically. The manual insert:
  1. Runs while the user is not yet confirmed / not authenticated, so RLS blocks it → the profile ends up created only by the trigger with `display_name = split_part(email,'@',1)` (this is exactly Issue 2's symptom).
  2. Can throw noisy errors.
  
  We'll remove the manual insert and instead rely on the trigger + a post-confirmation update. To make the trigger pick up the user-entered name, we already pass `display_name` in `options.data`, and `handle_new_user` already reads `raw_user_meta_data->>'display_name'` with a fallback to the email prefix. So passing the name in metadata is sufficient — no trigger change needed. The email-prefix fallback stays only as a safety net when metadata is missing (e.g. Google OAuth), which is allowed.

No third-party email provider will be introduced. No `auth-email-hook` scaffolding — the user did not request custom templates; default Lovable auth emails will deliver the confirmation code once auth is configured correctly.

### Issue 2 — Ask user for "Nombre completo" and persist it

Edit only `src/pages/AuthPage.tsx`:

1. Show the "Nombre completo" input as the FIRST field in register mode (it's already rendered but currently after nothing / optional). Move it above email and make it required.
2. Add client-side validation in `handleSubmit` for register mode:
   - Trim value
   - Non-empty
   - `length >= 2`
   - Regex `/^[\p{L} ]+$/u` (letters + spaces only, unicode-aware, includes accents like á, ñ)
   - On failure: `toast.error(...)` in Spanish, do not submit.
   - Also disable the submit button when invalid in register mode.
3. Sign-up call keeps `options.data.display_name: name.trim()` (already present) and `emailRedirectTo: window.location.origin`.
4. **Remove** the manual `supabase.from('profiles').insert(...)` block. Rely on the existing `handle_new_user` trigger, which stores `raw_user_meta_data->>'display_name'` — i.e. exactly the value the user typed. This removes the email-prefix derivation from the client flow.
5. Update the success toast copy to mention checking email for the confirmation link/code.
6. Clear `name` state on mode switch to avoid stale values.

### Scope guardrails
- Do NOT modify Google OAuth handler (`handleGoogleSignIn`).
- Do NOT modify login branch (`signInWithPassword`).
- Do NOT touch subscriptions, payments, profiles table schema, or any other file.
- Do NOT edit `handle_new_user` (email-prefix stays only as fallback for accounts without metadata, e.g. OAuth first sign-in).

### Technical summary
- Files changed: `src/pages/AuthPage.tsx` (only).
- Backend change: one `configure_auth` call to ensure email confirmations are enabled and not auto-confirmed.
- No migration, no new edge function, no new dependency.

### Verification
- Register with a fresh email → expect a confirmation email in inbox (check spam), and profile row created with the typed display name (not the email prefix).
- Try submitting with empty / 1-char / "John123" names → blocked with Spanish error toast.
- Login flow and Google OAuth unchanged.
