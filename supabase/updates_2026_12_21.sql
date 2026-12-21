-- Applied to project rlwdzsbzqapapifgloib on 2026-12-20/21 (recorded so the repo matches the database).
-- Full definitions live in the migrations of the same names.

-- show_member_names_in_feed_directory_messages
grant select (full_name) on public.profiles to authenticated;

-- umalaya_anonymous_ids_blocks_read_receipts
--  * profiles.umalaya_id (random "UML-XXXXXXXX", not readable by members)
--  * umalaya_listings.anon_id; members can no longer read user_id; listings via get_umalaya_listings(),
--    saves via save_umalaya_listing()
--  * introduction_requests only readable through get_my_introduction_requests() (anonymous labels);
--    new requests via request_umalaya_introduction(umalaya_id, note)
--  * Umalaya chats use the Umalaya ID (send_direct_message / get_my_direct_messages)
--  * user_blocks + block_member / unblock_member / get_my_blocks
--  * direct_messages.read_at + mark_messages_read / get_unread_message_counts

-- post_reports_umalaya_reports_realtime_announcements
--  * safety_reports.post_id, report_umalaya_member(), campus_announcements added to realtime

-- Applied via migrations (live): contact_sharing_only_restricted_in_umalaya_confessions,
-- chat_delete_marketplace_hiring_approval_and_contact
-- (delete_direct_message, marketplace_items.is_approved, hiring_jobs.is_approved,
--  admin_set_marketplace_approval, admin_set_hiring_job_approval, admin_list_pending_hiring_jobs,
--  get_marketplace_seller_code, get_hiring_employer_code).

-- Applied (live): manual_payment_proofs
-- table payment_proofs; rpc submit_payment_proof, admin_list_payment_proofs, admin_review_payment_proof

-- Applied (live): umalaya_view_once_photos -> send_umalaya_photo_from_server (service role only)
