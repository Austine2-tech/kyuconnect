# KYU CONNECT ("Meet. Connect. Explore.")

A campus community, social discovery, and admin-assisted introduction platform built for **Kirinyaga University** students using React, Vite, Tailwind CSS v4, Netlify Functions, Nodemailer, Paylor, and Supabase.

## Key Features
- **Open Email OTP Authentication (Nodemailer + Gmail SMTP):** Any valid email address can register and sign in using a 6-digit OTP sent via **Nodemailer** over Gmail SMTP (`server/otpService.js` and `netlify/functions/otp.mjs`). The legacy `@kyu.ac.ke` / `@students.kyu.ac.ke` email domain restriction and `date_of_birth` / 18+ age validation during signup have been removed. Supports role-based access (`student` vs. `admin`).
- **Campus Modules:**
  - **Lost & Found:** Dedicated Lost and Found sectors with Admin-coordinated item collection.
  - **Anonymous Confessions:** Strictly anonymous confession wall with zero sender identity exposed.
  - **Hiring Board:** Job postings gated behind Admin clearance before applicants can apply.
  - **Trending Movies:** Image-based movie poster and title uploads.
- **Student Profiles & Searchable Directory:** School/faculty, course, year of study, interests, bio, private owner-only profile photo storage, and search filtering across campus members.
- **Admin-Assisted Introductions & Automated Paylor Payments:** Automated **KES 300** introduction fee checkout powered by **Paylor** (replacing the previous manual M-Pesa payment review workflow), followed by admin-assisted introduction coordination.
- **Campus Safety & Approved Contact Reveal:** Safety reporting modal for students and contact reveal once an introduction request is approved.

## Local Development

Install dependencies and start the frontend:

```powershell
npm install
npm run dev
