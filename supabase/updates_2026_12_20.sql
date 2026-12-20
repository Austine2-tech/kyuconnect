-- Applied to project rlwdzsbzqapapifgloib on 2026-12-20 (recorded here so the repo matches the database).

-- 1. Umalaya contact exchange fee: KES 300 -> KES 100.
alter table public.introduction_requests alter column amount_kes set default 100;
update public.introduction_requests set amount_kes = 100 where status = 'pending_payment';
-- request_member_introduction() now inserts amount_kes = 100 (see migration contact_exchange_fee_100).

-- 2. Videos up to 100 MB (the project-wide Storage upload limit must also allow it).
update storage.buckets set file_size_limit = 104857600 where id = 'feed-media';

-- 3. Photos/videos in normal private chats (never Umalaya): private bucket dm-media,
--    send_direct_media_message(recipient_user_code, media_path) and get_my_direct_messages()
--    returning media_path for the 'direct' context only. See migration
--    direct_message_media_and_bigger_videos for the full definitions.

-- 4. Feed photo/video posts: posts_reject_user_media removed; validate_feed_media_path() accepts only
--    paths inside the poster's own folder (migrations allow_feed_media_on_posts / fix_feed_media_trigger_author_column).
