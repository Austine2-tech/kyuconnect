# Moderation and E2E checks

Status as of 2026-12-23.

## Migrations live

Migrations 17–20 are live in the linked Supabase project, including the
`20261224` file (#20). See `MIGRATIONS.md` for the full ordered list,
the exact filenames, and the re-apply rules.

| # | File | Live |
|---|---|---|
| 17 | `20261218_realtime_confessions_messages.sql` | yes |
| 18 | `20261219_suspended_login_block.sql` | yes |
| 19 | `20261220_admin_notifications_fix.sql` | yes |
| 20 | `20261224_notification_targets.sql` | yes |

Note: #17 and #18 are not idempotent — never re-run them (`MIGRATIONS.md`).

## Moderation gaps

The database side is in place, but these moderation surfaces are still
missing in the app and need to be built:

1. **Confessions report** — no way for a student to report a confession
   from the confessions feed, and no admin queue entry for a reported
   confession.
2. **DM report** — no way for a student to report a direct message (or
   the sender) from a chat thread.
3. **Suspend UI** — migration #18 blocks suspended accounts at login,
   but there is no admin UI to suspend or unsuspend a user.

Until these ship, moderation of confessions and DMs, and suspending an
account, can only be done directly in Supabase.

## E2E checks

Run these against the live site after each deploy; tick and date them.

### Migrations 17–20

- [ ] Confessions feed updates in realtime without a refresh (#17).
- [ ] New DM appears in an open thread without a refresh (#17).
- [ ] A suspended test account cannot log in (#18).
- [ ] Admin notifications arrive for new signups/reports (#19).
- [ ] Tapping a notification opens the right target (post, confession,
      or thread) (#20).

### Moderation (once the gaps above ship)

- [ ] Report a confession; it appears in the admin queue.
- [ ] Report a DM; it appears in the admin queue with thread context.
- [ ] Suspend a test user from the admin UI; their login is blocked.
- [ ] Unsuspend the test user; they can log in again.
- [ ] A non-admin cannot reach any moderation action.

### Regression smoke test

- [ ] Sign up, verify, and log in with a test account.
- [ ] Post a confession and comment on it.
- [ ] Send and receive a DM.
- [ ] Log out and back in.
