# KYU CONNECT ("Meet. Connect. Explore.")

A verified, 18+ campus community and admin-assisted introduction platform for **Kirinyaga University** students, built with React, Vite, Tailwind CSS v4, and Supabase.

## Key Features
- **Identity & 18+ Guardrail:** `@kyu.ac.ke` and `@students.kyu.ac.ke` email verification, strict 18+ age validation in both UI and PostgreSQL, and role-based access (`student` vs. `admin`).
- **Student Profiles & Searchable Directory:** School/faculty, course, year of study, interests, bio, and search filtering across verified campus members.
- **Admin-Assisted Introductions & Manual M-Pesa Verification:** KES 50 manual M-Pesa payment workflow (default receiver: **Austine Otieno** / `0717578720`) with multi-admin payment channel support and an admin review queue.
- **Campus Safety & Approved Contact Reveal:** Safety reporting modal for students and contact reveal once an introduction request is approved.

## Local Development

Install dependencies and start the frontend:

```powershell
npm install
npm run dev
```

Configure `.env.local` with your Supabase project values:

```env
VITE_SUPABASE_URL=https://rlwdzsbzqapapifgloib.supabase.co
VITE_SUPABASE_ANON_KEY=sb_publishable_MKd1WyihO9xtL51GaGH7ew_gzOmBjVU
```

For local OTP email testing, configure `server/.env` from `server/.env.example`, then run the API in a second terminal:

```powershell
cd server
npm install
npm start
```

## Netlify OTP Setup

The Netlify Functions expose `/api/send-otp` and `/api/verify-otp` on the same origin as the website. Leave `VITE_OTP_API_URL` unset in Netlify so the frontend uses these routes.

Add these variables in the Netlify site environment settings. Keep secrets in Netlify, not in source files or `netlify.toml`:

- Required: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SMTP_USER`, `SMTP_PASS`, `OTP_SECRET`.
- Optional: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_FROM`, `OTP_TTL_MINUTES`.

Use the **Functions** environment scope where available. `OTP_SECRET` should be a long, random value. Redeploy after setting or changing these variables so the function runtime receives them.

## Supabase campus module repairs

After applying `schema.sql`, `privacy_social_messaging.sql`, and `campus_modules.sql`, run
`supabase/profile_photos_and_module_repairs.sql` in the Supabase SQL Editor. It repairs older
confession column names, restores the authenticated hiring-job grants, and configures private,
owner-only profile photo storage. Re-run it after changing the campus module SQL schema.