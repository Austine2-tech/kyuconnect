# KYU CONNECT ("Meet. Connect. Explore.")

A verified, 18+ campus community and admin-assisted introduction platform for **Kirinyaga University** students, built with React, Vite, Tailwind CSS v4, and Supabase.

## Key Features
- **Identity & 18+ Guardrail:** `@kyu.ac.ke` and `@students.kyu.ac.ke` email verification, strict 18+ age validation in both UI and PostgreSQL, and role-based access (`student` vs. `admin`).
- **Student Profiles & Searchable Directory:** School/faculty, course, year of study, interests, bio, and search filtering across verified campus members.
- **Admin-Assisted Introductions & Manual M-Pesa Verification:** KES 50 manual M-Pesa payment workflow (default receiver: **Austine Otieno** / `0717578720`) with multi-admin payment channel support and an admin review queue.
- **Campus Safety & Approved Contact Reveal:** Safety reporting modal for students and contact reveal once an introduction request is approved.

## Local Development

Install dependencies and start the dev server:

npm install
npm run dev

Configure `.env.local` with your Supabase project values:

VITE_SUPABASE_URL=https://rlwdzsbzqapapifgloib.supabase.co
VITE_SUPABASE_ANON_KEY=sb_publishable_MKd1WyihO9xtL51GaGH7ew_gzOmBjVU