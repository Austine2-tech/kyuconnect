# KYU CONNECT ("Meet. Connect. Explore.")

A verified, 18+ campus community and admin-assisted introduction platform for **Kirinyaga University** students, built with React, Vite, Tailwind CSS v4, and Supabase.

## Key Features
- **Identity & 18+ Guardrail:** `@kyu.ac.ke` and `@students.kyu.ac.ke` email verification, strict 18+ age validation in both UI and PostgreSQL, and role-based access (`student` vs. `admin`).
- **Student Profiles & Searchable Directory:** School/faculty, course, year of study, interests, bio, and search filtering across verified campus members.
- **Admin-Assisted Umalaya Contact Exchange:** KES 300 Paylor M-Pesa STK Push after both members agree to meet; admin review and saved contact details remain admin-only.
- **Marketplace Escrow:** Automatically collected seller-paid 10% fee, marked paid only after a signed Paylor payment confirmation.
- **Paid Campus Events:** Event entry fees use Paylor STK Push; paid RSVPs are recorded only after the signed payment confirmation.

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

For local OTP and payment API testing, configure `server/.env` from `server/.env.example`, then run the API in a second terminal:

```powershell
npm --prefix server install
npm --prefix server run dev
```

For Paylor, set `PAYLOR_API_KEY` and `PAYLOR_WEBHOOK_SECRET` in `server/.env` and keep the merchant's service-credit balance funded. Configure the settlement destination in your Paylor merchant account; the STK Push prompts the payer's mobile number, while collections first settle to your Paylor merchant wallet. The merchant settlement destination is not a payer phone number or a frontend setting. For local live testing, expose the API on port 4000 through a public HTTPS tunnel and set `PAYLOR_CALLBACK_URL` to that tunnel's `/api/payments/paylor-callback` URL. Never put Paylor credentials in frontend `VITE_` variables or commit them.

Apply `supabase/payments.sql` after `supabase/schema.sql`, `supabase/privacy_social_messaging.sql`, `src/phase5_events.sql`, and `phase6_marketplace.sql`. The migration changes the Umalaya contact-exchange fee to KES 300, changes Marketplace escrow to 10%, and restricts paid RSVPs and fee confirmation to verified Paylor callbacks.

## Vercel Deployment

The root `vercel.json` configures two services: the Vite app (`app`) and the Express API (`server`). Requests under `/api/` go to the server; all other paths go to the app. The frontend calls the API on the same origin, so leave `VITE_OTP_API_URL` unset in production.

Set these variables in Vercel's project environment settings. Keep secrets in Vercel, not in source files:

- Frontend (Vite app): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
- Server: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SMTP_USER`, `SMTP_PASS`, `OTP_SECRET`, `PAYLOR_API_KEY`, `PAYLOR_WEBHOOK_SECRET`, `PAYLOR_CALLBACK_URL`, `CLIENT_ORIGIN`.
- Optional: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_FROM`, `OTP_TTL_MINUTES`.

Set `PAYLOR_CALLBACK_URL` to `https://<your-domain>/api/payments/paylor-callback` and `CLIENT_ORIGIN` to the exact website origin (multiple origins can be comma-separated). Set the Paylor merchant settlement destination, including a Till if applicable, in the Paylor merchant account; the app's phone field is the payer's number used for STK Push. `OTP_SECRET` should be a long, random value. Redeploy after setting or changing variables.

## Netlify Deployment

The Netlify Functions also expose payment and OTP endpoints under `/api/`. Leave `VITE_OTP_API_URL` unset in Netlify so the frontend uses same-origin routes. Add the same frontend and server environment variables above in Netlify's environment settings.

## Supabase campus module repairs

After applying `schema.sql`, `privacy_social_messaging.sql`, and `campus_modules.sql`, run
`supabase/profile_photos_and_module_repairs.sql` in the Supabase SQL Editor. It repairs older
confession column names, restores the authenticated hiring-job grants, and configures private,
owner-only profile photo storage. Re-run it after changing the campus module SQL schema.