# MIGRATIONS.md — KYU CONNECT migration runbook

Run these SQL files in the Supabase SQL editor **in this exact order** (1–22). Do not skip ahead: later files depend on tables, policies, storage buckets, and functions created by earlier ones. Run one file at a time and confirm it completes without errors before running the next.

## Migration order

1. `supabase/schema.sql` — core schema
2. `supabase/privacy_social_messaging.sql` — privacy, social, and messaging
3. `supabase/campus_modules.sql` — campus modules
4. `supabase/supabase/phase3_storage_and_feed.sql` — Phase 3 storage and feed
5. `src/phase5_events.sql` — Phase 5 events
6. `phase6_marketplace.sql` — Phase 6 marketplace
7. `phase6_storage.sql` — Phase 6 storage
8. `phase7_support.sql` — Phase 7 support
9. `supabase/payments.sql` — payments
10. `supabase/profile_photos_and_module_repairs.sql` — profile photos and module repairs
11. `supabase/member_features_repair.sql` — member features repair
12. `supabase/feed_engagement.sql` — feed engagement
13. `supabase/otp_profile_repair.sql` — OTP/profile repair
14. `supabase/feed_media_and_hiring_fix.sql` — feed media and hiring fix
15. `supabase/updates_2026_12_20.sql` — 2026-12-20 updates
16. `supabase/updates_2026_12_21.sql` — 2026-12-21 updates
17. `supabase/updates_2026_12_22_contact_rules.sql` — 2026-12-22 contact rules
18. `supabase/updates_2026_12_23_payment_confirmation_fix.sql` — 2026-12-23 payment confirmation fix
19. `supabase/updates_2026_12_23_orders_and_payments.sql` — 2026-12-23 orders and payments
20. `supabase/updates_2026_12_24_events_exchange_admin.sql` — 2026-12-24 events, exchange, and admin
21. `supabase/updates_2026_12_25_admin_controls.sql` — admin fee settings, member suspension and delete controls
22. `supabase/updates_2026_12_26_exchange_delivery.sql` — sends exchanged numbers in Messages, requires a phone for Umalaya, cleans the payment queue

## Verify checklist

After running the migrations, confirm each of the following:

- [ ] Migrations **17–22** (2026-12-22 contact rules through the admin controls) applied successfully, with no errors in the SQL editor.
- [ ] **Health:** the app loads and Supabase health checks pass (auth, database, and storage reachable).
- [ ] **E2E:** end-to-end flows work — sign-up/OTP, profile, feed, messaging, marketplace/orders, payments, and events.
- [ ] **Moderation:** moderation/reporting flows work for admins.
- [ ] **AdSense:** AdSense integration renders correctly and does not break layout or policy requirements.
- [ ] **APK:** the Android APK builds and installs, and the installed app connects to the migrated backend.

If any step fails, stop, note the exact error and the file/line that caused it, and fix that migration before continuing — do not run later files on a partially applied migration.
