# KYU CONNECT ("Meet. Connect. Explore.")

A campus community, social discovery, and admin-assisted introduction platform for **Kirinyaga University** students, built with React, Vite, Tailwind CSS v4, Netlify Functions, Nodemailer, Paylor, and Supabase.

## Key Features

- **Email OTP Authentication:** Members can sign up with a valid email address and verify it using a six-digit code sent through Nodemailer and SMTP. Accounts support `student` and `admin` roles.
- **Campus Modules:** Lost & Found with admin-coordinated collection and item photos, anonymous confessions, an admin-reviewed hiring board, and trending movie uploads.
- **Student Profiles & Searchable Directory:** School/faculty, course, year of study, interests, bio, searchable campus members, member-visible profile photos, and follow controls.
- **Campus Announcements:** Administrators can publish updates for all members in the notification center.
- **Admin-Assisted Introductions:** Paylor STK Push checkout for the KES 300 introduction fee, followed by admin-assisted coordination and contact reveal after approval.
- **Marketplace Escrow:** A seller-paid 10% fee, marked paid only after a verified Paylor payment confirmation.
- **Paid Campus Events:** Paid RSVPs are recorded only after a verified Paylor payment confirmation.
- **Campus Safety:** Students can submit safety reports through the in-app reporting flow.

## Local Development

Install dependencies and start the frontend:

```powershell
npm install
npm run dev
```

Create `.env.local` from `.env.example` and set your Supabase project URL and public anon key. For local OTP and payment API testing, create `server/.env` from `server/.env.example`, then run the API in a second terminal:

```powershell
npm --prefix server install
npm --prefix server run dev
```

Keep server credentials out of frontend `VITE_` variables and source control. For Paylor, set `PAYLOR_API_KEY` and `PAYLOR_WEBHOOK_SECRET` in `server/.env` and keep the merchant's service-credit balance funded. Configure the settlement destination in your Paylor merchant account; the STK Push prompts the payer's mobile number, while collections first settle to your Paylor merchant wallet. For local live testing, expose the API on port 4000 through a public HTTPS tunnel and set `PAYLOR_CALLBACK_URL` to that tunnel's `/api/payments/paylor-callback` URL.

Apply `supabase/payments.sql` after `supabase/schema.sql`, `supabase/privacy_social_messaging.sql`, `src/phase5_events.sql`, and `phase6_marketplace.sql`. This migration configures the KES 300 introduction fee and 10% Marketplace fee, and restricts paid RSVP and fee confirmation to verified Paylor callbacks.

After applying `supabase/schema.sql`, `supabase/privacy_social_messaging.sql`, and `supabase/campus_modules.sql`, run `supabase/profile_photos_and_module_repairs.sql` in the Supabase SQL Editor. It repairs older confession column names, restores authenticated hiring-job grants, and configures private profile photo storage.

Then run `supabase/member_features_repair.sql` after `supabase/payments.sql`. It enables member-visible profile photos and Marketplace/Lost & Found image storage, repairs confession author attribution while exposing only a separate anonymous code, restores least-privilege Marketplace and Hiring access, and creates the admin-only campus announcement center.

## Vercel Deployment

The root `vercel.json` configures two services: the Vite app (`app`) and the Express API (`server`). Requests under `/api/` go to the server; all other paths go to the app. The frontend calls the API on the same origin, so leave `VITE_OTP_API_URL` unset in production.

Set these variables in the Vercel project environment settings:

- Frontend: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
- Server: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SMTP_USER`, `SMTP_PASS`, `OTP_SECRET`, `PAYLOR_API_KEY`, `PAYLOR_WEBHOOK_SECRET`, `PAYLOR_CALLBACK_URL`, `CLIENT_ORIGIN`.
- Optional server settings: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_FROM`, `OTP_TTL_MINUTES`.

Set `PAYLOR_CALLBACK_URL` to `https://<your-domain>/api/payments/paylor-callback` and `CLIENT_ORIGIN` to the exact website origin (multiple origins can be comma-separated). Set the Paylor merchant settlement destination in the Paylor merchant account; the app's phone field is the payer's number used for STK Push. Use a long, random `OTP_SECRET`, keep server secrets out of source control, and redeploy after changing environment variables.

## Netlify Deployment

Netlify Functions expose payment and OTP endpoints under `/api/`. Leave `VITE_OTP_API_URL` unset so the frontend uses same-origin routes. Configure the frontend and server environment variables in Netlify's project settings.

## Android APK

The Android app is packaged with Capacitor. Pushes to `main` build an installable debug-signed APK and publish it as a GitHub Release; the workflow artifact is also retained for 90 days. Download the APK from the repository's Releases page and allow installation from the browser or file manager when Android prompts. This sideloadable APK is not Play Store-signed.

The Android build uses the production API at `https://kyuconnect.vercel.app`. Ensure the GitHub repository has Actions secrets named `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`; the APK build fails clearly if either is missing. The Express API permits Capacitor's local HTTPS origin for mobile API requests.
