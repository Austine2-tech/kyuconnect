# KYU Premium Pass — Confession / DM Report Summary

Date: 2026-12-23
Site: https://kyuconnect.vercel.app/
Repo: Austine2-tech/kyuconnect (main)

## What was committed in this pass

- `index.html` — SEO title/description/keywords, robots meta, canonical,
  Open Graph + Twitter cards, theme-color, WebSite JSON-LD, and a link to
  `/mobile-light.css`. The existing AdSense block was preserved. The icon
  now points to the existing `/vite.svg` (there was no `favicon.svg` in
  `public/`).
- `public/robots.txt` — allows crawling, disallows `/api/`, points to the
  sitemap.
- `public/sitemap.xml` — homepage only. KYU CONNECT is a login-gated SPA,
  so member routes (feed, directory, messages, confessions) are not listed
  for indexing.
- `public/mobile-light.css` — small-screen (max-width 640px) rendering
  trim: no backdrop blur / text shadow, no horizontal overflow, fluid
  media; plus `prefers-reduced-motion` support. No layout or colour change.
- This report.

## Premium / paid features found in the existing app (README)

No standalone "premium pass" product, price, or entitlement table is

documented in the README yet. The paid features that already exist are:

- Contact exchange: two Umalaya partners pay KES 100 for the admin to swap
  their numbers.
- Marketplace: 10% seller listing fee; buyer escrow at price + 10%.
- Events/tickets: 5% listing fee; 5% escrow fee.
- Hiring: 10% employer fee, posted after payment verification.
- Payments via M-Pesa prompt through Paylor, or a pasted M-Pesa code
  matched against admin-recorded money.

Recommendation before selling a premium pass: define its price, duration,
and exactly which of the above it unlocks or discounts, add an entitlement
check server-side (not only in the UI), and record pass purchases alongside
the existing Paylor payment confirmation flow.

## Confessions

- Anonymous confessions are a campus module (with Lost & Found and paid
  job posts).
- Confession author attribution is repaired in
  `supabase/member_features_repair.sql` while exposing only a separate
  anonymous code — keep that separation in any premium/DM feature so paying
  never reveals a confession author.
- Moderation/reporting exists in-app (safety reports, report post); see
  `MODERATION_AND_E2E_CHECKS.md`.

## DMs / messages

- Member messaging and marketplace buyer-to-seller messaging exist;
  names appear in feed/directory/messages while Umalaya IDs stay anonymous.
- Any premium DM perk (e.g. priority intro requests) should preserve the
  admin-assisted introduction model and the KES 100 contact-exchange rule
  unless that rule is deliberately changed and documented.

## Verification

After Vercel redeploys `main`, check:

- https://kyuconnect.vercel.app/ loads and shows the new title/meta.
- https://kyuconnect.vercel.app/robots.txt
- https://kyuconnect.vercel.app/sitemap.xml
- https://kyuconnect.vercel.app/mobile-light.css
