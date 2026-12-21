import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Ban, Check, CheckCheck, ImagePlus, MessageCircle, Send, ShieldAlert, UserRound } from 'lucide-react';
import { ikImage } from '../lib/imagekit';
import { supabase } from '../lib/supabase';
import { CONTACT_SHARING_NOTICE } from '../lib/contactSafety';

const configuredApiUrl = String(import.meta.env.VITE_OTP_API_URL || '').trim();
const OTP_API_URL = import.meta.env.DEV
  ? (configuredApiUrl || 'http://localhost:4000').replace(/\/+$/, '')
  : '';
// Photos and videos in normal private chats go straight to private storage (never through the API,
// which has a small request-size limit). Umalaya chats do not allow photos or videos.
const DM_MEDIA_BUCKET = 'dm-media';
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const MEDIA_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
};

function isVideoPath(path) {
  return /\.(mp4|webm|mov)$/i.test(path || '');
}

function PartnerAvatar({ path, name, size = 'h-8 w-8' }) {
  const [source, setSource] = useState('');

  useEffect(() => {
    let active = true;
    if (!path) return undefined;
    if (/^https?:\/\//i.test(path)) {
      Promise.resolve().then(() => active && setSource(ikImage(path, 120)));
    } else {
      supabase.storage
        .from('profile-photos')
        .createSignedUrl(path, 3600)
        .then(({ data }) => {
          if (active) setSource(data?.signedUrl || '');
        });
    }
    return () => {
      active = false;
    };
  }, [path]);

  return (
    <span className={`${size} flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-purple-500/40 bg-[#0d1126]`}>
      {source && path ? (
        <img src={source} alt={name ? `${name} profile` : 'Member profile'} className="h-full w-full object-cover" />
      ) : (
        <UserRound className="h-4 w-4 text-slate-500" aria-hidden="true" />
      )}
    </span>
  );
}

function DirectMessageMedia({ path }) {
  const [source, setSource] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    supabase.storage
      .from(DM_MEDIA_BUCKET)
      .createSignedUrl(path, 3600)
      .then(({ data, error: signError }) => {
        if (!active) return;
        if (signError || !data?.signedUrl) setError('This attachment could not be loaded.');
        else setSource(data.signedUrl);
      });
    return () => {
      active = false;
    };
  }, [path]);

  if (error) return <p role="alert" className="mt-2 text-xs text-rose-200">{error}</p>;
  if (!source) return <p className="mt-2 text-xs text-slate-400">Loading attachment...</p>;
  return isVideoPath(path) ? (
    <video src={source} controls preload="metadata" playsInline className="mt-2 max-h-72 max-w-full rounded-lg" />
  ) : (
    <img src={source} alt="Chat attachment" className="mt-2 max-h-72 max-w-full rounded-lg object-contain" loading="lazy" />
  );
}

function PrivateChatImage({ messageId }) {
  const [source, setSource] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    let objectUrl = '';

    async function loadImage() {
      if (!supabase) throw new Error('Photo access is unavailable because Supabase is not configured.');
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const token = data.session?.access_token;
      if (!token) throw new Error('Sign in again to view this photo.');

      const response = await fetch(
        `${OTP_API_URL}/api/umalaya/images/${encodeURIComponent(messageId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || 'The photo could not be loaded.');
      }

      objectUrl = URL.createObjectURL(await response.blob());
      if (active) setSource(objectUrl);
      else URL.revokeObjectURL(objectUrl);
    }

    loadImage().catch((loadError) => {
      if (active) setError(loadError.message || 'The photo could not be loaded.');
    });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [messageId]);

  if (error) {
    return <p role="alert" className="mt-2 text-xs text-rose-200">{error}</p>;
  }
  if (!source) {
    return <p className="mt-2 text-xs text-slate-400">Loading private photo...</p>;
  }
  return (
    <img
      src={source}
      alt="Private Umalaya chat photo"
      className="mt-2 max-h-72 max-w-full rounded-lg object-contain"
      loading="lazy"
    />
  );
}

export default function DirectMessagesHub({
  initialPartnerCode = '',
  initialDraft = '',
  context = 'direct',
  hideIdentity = false,
}) {
  const [messages, setMessages] = useState([]);
  const [partnerCode, setPartnerCode] = useState(initialPartnerCode);
  const [partnerInput, setPartnerInput] = useState(initialPartnerCode);
  const [draft, setDraft] = useState(initialDraft);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [error, setError] = useState('');
  const [blocks, setBlocks] = useState([]);

  const fetchMessages = useCallback(async () => {
    if (!supabase) throw new Error('Messaging is unavailable because Supabase is not configured.');
    const { data, error: loadError } = await supabase.rpc('get_my_direct_messages', {
      p_context: context,
    });
    if (loadError) throw loadError;
    return data || [];
  }, [context]);

  const loadMessages = useCallback(async () => {
    try {
      const data = await fetchMessages();
      setMessages(data);
      setError('');
    } catch (loadError) {
      setError(loadError.message || 'Could not load messages.');
      setMessages([]);
    } finally {
      setLoading(false);
    }
  }, [fetchMessages]);

  useEffect(() => {
    let active = true;
    fetchMessages()
      .then((data) => {
        if (active) {
          setMessages(data);
          setError('');
        }
      })
      .catch((loadError) => {
        if (active) {
          setError(loadError.message || 'Could not load messages.');
          setMessages([]);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchMessages]);

  const conversations = useMemo(() => {
    const latestByPartner = new Map();
    for (const message of messages) {
      const entry = latestByPartner.get(message.partner_user_code);
      if (!entry) {
        latestByPartner.set(message.partner_user_code, {
          ...message,
          unread: !message.is_mine && !message.read_at ? 1 : 0,
        });
      } else if (!message.is_mine && !message.read_at) {
        entry.unread += 1;
      }
    }
    return Array.from(latestByPartner.values());
  }, [messages]);

  const partnerInfo = useMemo(
    () => messages.find((message) => message.partner_user_code === partnerCode) || null,
    [messages, partnerCode]
  );
  const partnerLabel = partnerInfo?.partner_full_name || partnerCode;
  const isBlocked = blocks.some((block) => block.partner_code === partnerCode);

  const activeThread = useMemo(
    () => messages.filter((message) => message.partner_user_code === partnerCode).slice().reverse(),
    [messages, partnerCode]
  );

  const loadBlocks = useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase.rpc('get_my_blocks', { p_context: context });
    setBlocks(data || []);
  }, [context]);

  useEffect(() => {
    Promise.resolve().then(loadBlocks);
  }, [loadBlocks]);

  // Opening a conversation marks the other person's messages as read (they see "Seen").
  const unreadInOpenThread = messages.some(
    (message) => message.partner_user_code === partnerCode && !message.is_mine && !message.read_at
  );
  useEffect(() => {
    if (!supabase || !partnerCode || !unreadInOpenThread) return;
    supabase
      .rpc('mark_messages_read', { p_partner_code: partnerCode, p_context: context })
      .then(() => loadMessages());
  }, [partnerCode, unreadInOpenThread, context, loadMessages]);

  // Pick up new messages and "Seen" updates without a refresh.
  useEffect(() => {
    const timer = window.setInterval(() => loadMessages(), 15000);
    return () => window.clearInterval(timer);
  }, [loadMessages]);

  async function handleToggleBlock() {
    if (!supabase || !partnerCode) return;
    const action = isBlocked ? 'unblock_member' : 'block_member';
    if (!isBlocked && !window.confirm('Block this member? You will not see or receive each other\'s messages.')) {
      return;
    }
    const { error: blockError } = await supabase.rpc(action, {
      p_partner_code: partnerCode,
      p_context: context,
    });
    if (blockError) {
      setError(blockError.message || 'Could not update the block.');
      return;
    }
    await Promise.all([loadBlocks(), loadMessages()]);
  }

  async function handleDeleteMessage(message, forEveryone) {
    if (!supabase) return;
    const ok = window.confirm(
      forEveryone
        ? 'Delete this message for everyone? This cannot be undone.'
        : 'Delete this message for you only? The other person will still see it.',
    );
    if (!ok) return;
    setError('');
    try {
      const { data, error: deleteError } = await supabase.rpc('delete_direct_message', {
        p_message_id: message.message_id,
        p_for_everyone: forEveryone,
      });
      if (deleteError) throw deleteError;
      if (forEveryone && typeof data === 'string' && data) {
        await supabase.storage.from('dm-media').remove([data]);
      }
      await loadMessages();
    } catch (deleteError) {
      setError(deleteError.message || 'Could not delete this message.');
    }
  }

  async function handleSendMessage(event) {
    event.preventDefault();
    if (!supabase || sending) return;

    const recipientCode = partnerCode.trim().toUpperCase();
    const body = draft.trim();
    if (!recipientCode || !body) return;

    setSending(true);
    setError('');
    try {
      const { data, error: sendError } = await supabase.rpc('send_direct_message', {
        p_recipient_user_code: recipientCode,
        p_body: body,
        p_context: context,
      });
      if (sendError) throw sendError;
      const result = Array.isArray(data) ? data[0] : data;
      if (!result?.sent) {
        setError(context === 'umalaya' ? CONTACT_SHARING_NOTICE : 'This message could not be sent. You may have been blocked.');
        return;
      }
      setDraft('');
      await loadMessages();
    } catch (sendError) {
      setError(sendError.message || 'Could not send this message.');
    } finally {
      setSending(false);
    }
  }

  async function handleSendMedia(file) {
    if (!supabase || uploadingImage || sending || context !== 'direct') return;
    const extension = MEDIA_TYPES[file.type];
    if (!extension) {
      setError('Choose a JPG, PNG, WebP or GIF photo, or an MP4, WebM or MOV video.');
      return;
    }
    const isVideo = file.type.startsWith('video/');
    if (file.size > (isVideo ? MAX_VIDEO_BYTES : MAX_PHOTO_BYTES)) {
      setError(isVideo ? 'Videos must be 100 MB or smaller.' : 'Photos must be 15 MB or smaller.');
      return;
    }

    setUploadingImage(true);
    setError('');
    let uploadedPath = '';
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData?.user) throw new Error('Sign in again before sending media.');
      uploadedPath = `${userData.user.id}/${crypto.randomUUID()}.${extension}`;
      const { error: uploadError } = await supabase.storage
        .from(DM_MEDIA_BUCKET)
        .upload(uploadedPath, file, { contentType: file.type, cacheControl: '3600', upsert: false });
      if (uploadError) {
        uploadedPath = '';
        throw new Error(
          /exceeded|too large|413/i.test(uploadError.message || '')
            ? 'This file is larger than the storage limit allows. Try a smaller one.'
            : uploadError.message || 'The file could not be uploaded.'
        );
      }
      const { error: sendError } = await supabase.rpc('send_direct_media_message', {
        p_recipient_user_code: partnerCode.trim().toUpperCase(),
        p_media_path: uploadedPath,
      });
      if (sendError) throw sendError;
      uploadedPath = '';
      await loadMessages();
    } catch (uploadError) {
      if (uploadedPath) await supabase.storage.from(DM_MEDIA_BUCKET).remove([uploadedPath]);
      setError(uploadError.message || 'The attachment could not be sent.');
    } finally {
      setUploadingImage(false);
    }
  }

  return (
    <section className="mx-auto max-w-3xl space-y-4 rounded-2xl border border-slate-800 bg-[#070a18] p-4 sm:p-5">
      <header>
        <div className="flex items-center gap-2">
          <MessageCircle className="h-5 w-5 text-purple-300" />
          <h1 className="text-lg font-bold text-white">
            {hideIdentity ? 'Anonymous Umalaya Chat' : 'Private Messages'}
          </h1>
        </div>
        <p className="mt-1 text-xs text-slate-400">
          {hideIdentity
            ? 'Continue the conversation without displaying member names or IDs. Admins cannot read messages.'
            : 'Send text, photos and videos. Admins cannot read direct messages.'}
        </p>
      </header>

      <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-xs text-amber-100">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
        <p>
          {context === 'umalaya'
            ? `${CONTACT_SHARING_NOTICE} Photos and videos are not allowed in Umalaya chats.`
            : 'Private messages: you can share phone numbers, social handles, photos and videos. Only share with people you trust.'}
        </p>
      </div>

      {error && (
        <p role="alert" className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-[minmax(12rem,0.8fr)_minmax(0,1.4fr)]">
        <aside className="space-y-2">
          {!hideIdentity && (
            <>
              <label htmlFor="message-partner-code" className="block text-xs font-medium text-slate-300">
                Start a chat by member ID
              </label>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  setPartnerCode(partnerInput.trim().toUpperCase());
                }}
                className="flex gap-2"
              >
                <input
                  id="message-partner-code"
                  value={partnerInput}
                  onChange={(event) => setPartnerInput(event.target.value)}
                  placeholder="KYU-XXXXXXXXXXXX"
                  className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#0d1126] px-3 py-2 text-xs text-white placeholder-slate-500"
                />
                <button type="submit" className="rounded-lg bg-purple-600 px-3 py-2 text-xs font-semibold text-white">
                  Open
                </button>
              </form>
            </>
          )}

          <div className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-slate-800 p-2">
            {loading ? (
              <p className="p-2 text-xs text-slate-500">Loading conversations...</p>
            ) : conversations.length === 0 ? (
              <p className="p-2 text-xs text-slate-500">No conversations yet.</p>
            ) : (
              conversations.map((message) => (
                <button
                  type="button"
                  key={message.partner_user_code}
                  onClick={() => {
                    setPartnerCode(message.partner_user_code);
                    setPartnerInput(message.partner_user_code);
                  }}
                  className={`w-full rounded-lg px-3 py-2 text-left text-xs ${
                    partnerCode === message.partner_user_code
                      ? 'bg-purple-900/60 text-white'
                      : 'text-slate-300 hover:bg-[#151a31]'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    {!hideIdentity && (
                      <PartnerAvatar path={message.partner_avatar_url} name={message.partner_full_name} />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">
                        {hideIdentity
                          ? `Anonymous · ${message.partner_user_code}`
                          : message.partner_full_name || message.partner_user_code}
                      </span>
                      <span className="mt-0.5 block truncate text-slate-400">
                        {message.has_image ? 'Attachment' : message.body}
                      </span>
                    </span>
                    {message.unread > 0 && (
                      <span
                        aria-label={`${message.unread} unread`}
                        className="inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-pink-500 px-1.5 py-0.5 text-[10px] font-bold text-white"
                      >
                        {message.unread}
                      </span>
                    )}
                  </span>
                </button>
              ))
            )}
          </div>

          {blocks.length > 0 && (
            <div className="rounded-lg border border-slate-800 p-2 text-xs">
              <p className="mb-1 font-semibold text-slate-300">Blocked members</p>
              {blocks.map((block) => (
                <div key={block.partner_code} className="flex items-center justify-between gap-2 py-1 text-slate-400">
                  <span className="truncate">{block.partner_name || block.partner_code}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await supabase.rpc('unblock_member', { p_partner_code: block.partner_code, p_context: context });
                      await Promise.all([loadBlocks(), loadMessages()]);
                    }}
                    className="rounded border border-slate-700 px-2 py-0.5 text-[11px] text-slate-200 hover:border-purple-500/60"
                  >
                    Unblock
                  </button>
                </div>
              ))}
            </div>
          )}
        </aside>

        <div className="flex min-h-72 flex-col rounded-lg border border-slate-800">
          <div className="flex items-center gap-2 border-b border-slate-800 px-3 py-2 text-xs font-semibold text-purple-200">
            {!hideIdentity && partnerCode && (
              <PartnerAvatar path={partnerInfo?.partner_avatar_url} name={partnerInfo?.partner_full_name} />
            )}
            <span className="min-w-0 flex-1 truncate">
              {hideIdentity
                ? partnerCode
                  ? `Anonymous · ${partnerCode}`
                  : 'Anonymous conversation'
                : partnerLabel || 'Choose a member to chat'}
            </span>
            {partnerCode && (
              <button
                type="button"
                onClick={handleToggleBlock}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 px-2 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-950/40"
              >
                <Ban className="h-3 w-3" aria-hidden="true" />
                {isBlocked ? 'Unblock' : 'Block'}
              </button>
            )}
          </div>
          <div className="flex-1 space-y-2 overflow-y-auto p-3">
            {!partnerCode ? (
              <p className="py-8 text-center text-xs text-slate-500">
                Open a conversation from a member profile, or enter their member ID.
              </p>
            ) : activeThread.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">No messages in this conversation yet.</p>
            ) : (
              activeThread.map((message) => (
                <div
                  key={message.message_id}
                  className={`max-w-[85%] rounded-xl px-3 py-2 text-xs ${
                    message.is_mine
                      ? 'ml-auto border border-purple-500/40 bg-purple-900/50 text-white'
                      : 'mr-auto border border-slate-800 bg-[#0d1126] text-slate-200'
                  }`}
                >
                  <p className="mb-1 text-[10px] text-slate-400">
                    {message.is_mine
                      ? 'You'
                      : hideIdentity
                        ? 'Anonymous member'
                        : message.sender_full_name || message.sender_user_code}
                  </p>
                  {message.deleted_for_everyone ? (
                    <p className="italic text-slate-400">This message was deleted</p>
                  ) : message.media_path ? (
                    <DirectMessageMedia path={message.media_path} />
                  ) : message.has_image ? (
                    <PrivateChatImage messageId={message.message_id} />
                  ) : (
                    <p className="whitespace-pre-wrap break-words">{message.body}</p>
                  )}
                  <p className="mt-1 flex items-center justify-end gap-1 text-[10px] text-slate-500">
                    {new Date(message.created_at).toLocaleString()}
                    {message.is_mine &&
                      (message.read_at ? (
                        <span className="inline-flex items-center gap-0.5 text-sky-300">
                          <CheckCheck className="h-3 w-3" aria-hidden="true" /> Seen
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5">
                          <Check className="h-3 w-3" aria-hidden="true" /> Sent
                        </span>
                      ))}
                  </p>
                  <div className="mt-1 flex justify-end gap-3 text-[10px] text-slate-500">
                    <button type="button" onClick={() => handleDeleteMessage(message, false)} className="hover:text-rose-300">
                      Delete for me
                    </button>
                    {message.is_mine && !message.deleted_for_everyone && (
                      <button type="button" onClick={() => handleDeleteMessage(message, true)} className="hover:text-rose-300">
                        Delete for everyone
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
          <form onSubmit={handleSendMessage} className="flex items-end gap-2 border-t border-slate-800 p-3">
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={2000}
              rows={2}
              disabled={!partnerCode || isBlocked || sending || uploadingImage}
              placeholder={context === 'umalaya' ? 'Write a message (no contact details or handles)...' : 'Write a message...'}
              className="min-w-0 flex-1 resize-none rounded-lg border border-slate-700 bg-[#0d1126] px-3 py-2 text-xs text-white placeholder-slate-500 disabled:opacity-50"
            />
            {context === 'direct' && (
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-purple-500/50 px-3 py-2 text-xs font-semibold text-purple-200 hover:bg-purple-900/30 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50">
                <ImagePlus className="h-4 w-4" />
                <span className="sr-only">Send a photo or video</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
                  className="sr-only"
                  disabled={!partnerCode || isBlocked || sending || uploadingImage}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file) handleSendMedia(file);
                  }}
                />
              </label>
            )}
            <button
              type="submit"
              disabled={!partnerCode || isBlocked || !draft.trim() || sending || uploadingImage}
              className="inline-flex items-center gap-1 rounded-lg bg-purple-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {uploadingImage ? 'Uploading' : sending ? 'Sending' : 'Send'}
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
