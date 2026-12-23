# KYU CONNECT ("Meet. Connect. Explore.")

A campus community, social discovery, and trading platform for **Kirinyaga University** students, built with React, Vite, Tailwind CSS v4, Express on Vercel, Nodemailer, Paylor, and Supabase.

## Key Features

- **Email OTP Authentication:** Members can sign up with a valid email address and verify it using a six-digit code sent through Nodemailer and SMTP. Accounts support `student` and `admin` roles.
- **Campus Modules:** Lost & Found with admin-coordinated collection and item photos, anonymous confessions, and paid job posts.
- **Student Profiles & Searchable Directory:** School/faculty, course, year of study, interests, bio, searchable campus members, member-visible profile photos, and follow controls.
- **Campus Announcements:** Administrators can publish updates for all members in the notification center.
- **Contact Exchange:** Two Umalaya partners can pay KES 100 for the admin to swap their numbers.
- **Marketplace:** Sellers pay a 10% listing fee. Buyers message the seller, or pay the price plus 10% into admin escrow.
- **Events & Tickets:** Entry fees are paid at the venue. Ticket sellers pay a 5% listing fee; buyers can use escrow for a 5% fee.
- **Hiring:** Employers pay 10% of the pay amount; the job is posted as soon as the payment is verified.
- **Payments:** M-Pesa prompt through Paylor, or a pasted M-Pesa code matched against money the admin records.
- **Campus Safety:** Students can submit safety reports through the in-app reporting flow.

## Local Development

Install dependencies and start the frontend:

```powershell
npm install
npm run dev
```

Create `.env.local` from `.env.example` and set your Supabase project URL and public anon key. For local OTP and payment API testing, create `server/.env` from `server/.env.example`, then run the API in a second terminal:

```powershell
npm run server
```

Keep server credentials out of frontend `VITE_` variables and source control. For Paylor, set `PAYLOR_API_KEY` and `PAYLOR_WEBHOOK_SECRET` in `server/.env` and keep the merchant's service-credit balance funded. Configure the settlement destination in your Paylor merchant account; the STK Push prompts the payer's mobile number, while collections first settle to your Paylor merchant wallet. For local live testing, expose the API on port 4000 through a public HTTPS tunnel and set `PAYLOR_CALLBACK_URL` to that tunnel's `/api/payments/paylor-callback` URL.

Apply `supabase/payments.sql` after `supabase/schema.sql`, `supabase/privacy_social_messaging.sql`, `src/phase5_events.sql`, and `phase6_marketplace.sql`. This migration configures the KES 100 introduction fee and 10% Marketplace fee, and restricts paid RSVP and fee confirmation to verified Paylor callbacks.

After applying `supabase/schema.sql`, `supabase/privacy_social_messaging.sql`, and `supabase/campus_modules.sql`, run `supabase/profile_photos_and_module_repairs.sql` in the Supabase SQL Editor. It repairs older confession column names, restores authenticated hiring-job grants, and configures private profile photo storage.

Then run `supabase/member_features_repair.sql` after `supabase/payments.sql`. It enables member-visible profile photos and Marketplace/Lost & Found image storage, repairs confession author attribution while exposing only a separate anonymous code, restores least-privilege Marketplace and Hiring access, and creates the admin-only campus announcement center.

Finally, run these in order: `supabase/updates_2026_12_22_contact_rules.sql`, `supabase/updates_2026_12_23_payment_confirmation_fix.sql`, then `supabase/updates_2026_12_23_orders_and_payments.sql`.

## Vercel Deployment

The root `vercel.json` configures two services: the Vite app (`app`) and the Express API (`server`). Requests under `/api/` go to the server; all other paths go to the app. The frontend calls the API on the same origin, so leave `VITE_OTP_API_URL` unset in production.

Set these variables in the Vercel project environment settings:

- Frontend: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
- Server: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SMTP_USER`, `SMTP_PASS`, `OTP_SECRET`, `PAYLOR_API_KEY`, `PAYLOR_WEBHOOK_SECRET`, `PAYLOR_CALLBACK_URL`, `CLIENT_ORIGIN`.
- Optional server settings: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_FROM`, `OTP_TTL_MINUTES`.

Set `PAYLOR_CALLBACK_URL` to `https://<your-domain>/api/payments/paylor-callback` and `CLIENT_ORIGIN` to the exact website origin (multiple origins can be comma-separated). Set the Paylor merchant settlement destination in the Paylor merchant account; the app's phone field is the payer's number used for STK Push. Use a long, random `OTP_SECRET`, keep server secrets out of source control, and redeploy after changing environment variables.

## Android APK

The Android app is packaged with Capacitor and loads the hosted site at `https://kyuconnect.vercel.app`, so an internet connection is required. Pushes to `main` build an installable debug-signed APK and publish it as a GitHub Release; the workflow artifact is also retained for 90 days. Download the APK from the repository's Releases page and allow installation from the browser or file manager when Android prompts. This sideloadable APK is not Play Store-signed.

The APK uses the same production Supabase and API configuration as the hosted site; no Supabase credentials are copied into GitHub Actions or the APK build.
