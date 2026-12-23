import Linkify from './Linkify';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Ban, Camera, Check, CheckCheck, Eye, Loader2, MessageCircle, Paperclip, Plus, Send, ShieldAlert, UserRound, X } from 'lucide-react';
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

// Shrinks a photo to a JPEG of at most 1280 px so it uploads fast and stays small.
async function compressToJpegBase64(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  if (!blob) throw new Error('This photo could not be prepared.');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

// Full-screen viewer for a view-once Umalaya photo. The server deletes the photo as soon as it is opened.
function ViewOncePhoto({ messageId, onClose }) {
  const [source, setSource] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    (async () => {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Sign in again to view this photo.');
      const response = await fetch(`${OTP_API_URL}/api/umalaya/photos/${encodeURIComponent(messageId)}/view`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || 'This photo is no longer available.');
      }
      objectUrl = URL.createObjectURL(await response.blob());
      if (active) setSource(objectUrl);
      else URL.revokeObjectURL(objectUrl);
    })().catch((viewError) => active && setError(viewError.message));
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [messageId]);

  return (
    <div className="fixed inset-0 z-[110] flex flex-col bg-black/95" onContextMenu={(event) => event.preventDefault()}>
      <div className="flex items-center justify-between px-4 py-3 text-xs text-slate-300">
        <span>View once - it is deleted after you close this</span>
        <button type="button" onClick={onClose} aria-label="Close photo" className="rounded-full p-2 hover:bg-white/10">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center p-3">
        {error ? (
          <p role="alert" className="text-sm text-rose-300">{error}</p>
        ) : source ? (
          <img src={source} alt="View-once photo" draggable="false" className="max-h-full max-w-full select-none rounded-lg object-contain" />
        ) : (
          <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
        )}
      </div>
    </div>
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
  const [outgoing, setOutgoing] = useState(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [error, setError] = useState('');
  const [blocks, setBlocks] = useState([]);
  const [openMenuId, setOpenMenuId] = useState('');
  const [showNewChat, setShowNewChat] = useState(false);
  const [pendingPhotos, setPendingPhotos] = useState([]);
  const [viewingPhotoId, setViewingPhotoId] = useState('');
  const threadEndRef = useRef(null);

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
        await supabase.storage.from(DM_MEDIA_BUCKET).remove([data]);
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
    // Show the message and empty the box at once; put the text back if it is not sent.
    setOutgoing({ partner: recipientCode, body });
    setDraft('');
    let sent = false;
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
      sent = true;
      await loadMessages();
    } catch (sendError) {
      setError(sendError.message || 'Could not send this message.');
    } finally {
      setOutgoing(null);
      if (!sent) setDraft((current) => current || body);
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

  async function handleSendUmalayaPhoto(file) {
    if (!supabase || context !== 'umalaya' || !partnerCode) return;
    const localId = crypto.randomUUID();
    const entry = { id: localId, partner: partnerCode, status: 'checking', preview: URL.createObjectURL(file), reason: '' };
    setPendingPhotos((current) => [...current, entry]);
    const finish = (patch) =>
      setPendingPhotos((current) => current.map((item) => (item.id === localId ? { ...item, ...patch } : item)));
    try {
      const imageBase64 = await compressToJpegBase64(file);
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Sign in again before sending a photo.');
      const response = await fetch(`${OTP_API_URL}/api/umalaya/photo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ recipientUmalayaId: entry.partner, imageBase64 }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'The photo could not be sent.');
      URL.revokeObjectURL(entry.preview);
      setPendingPhotos((current) => current.filter((item) => item.id !== localId));
      await loadMessages();
    } catch (photoError) {
      finish({ status: 'failed', reason: photoError.message || 'The photo could not be sent.' });
    }
  }

  function dismissPendingPhoto(localId) {
    setPendingPhotos((current) => {
      const item = current.find((entry) => entry.id === localId);
      if (item) URL.revokeObjectURL(item.preview);
      return current.filter((entry) => entry.id !== localId);
    });
  }

  const threadLength = activeThread.length + pendingPhotos.length;
  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ block: 'end' });
  }, [threadLength, partnerCode]);

  const displayName = (message) =>
    hideIdentity ? `Anonymous · ${message.partner_user_code}` : message.partner_full_name || message.partner_user_code;
  const formatClock = (value) => new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const formatListTime = (value) => {
    const date = new Date(value);
    const today = new Date();
    if (date.toDateString() === today.toDateString()) return formatClock(value);
    const yesterday = new Date(today.getTime() - 86400000);
    if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
    return date.toLocaleDateString([], { day: '2-digit', month: 'short' });
  };
  const dayLabel = (value) => {
    const date = new Date(value);
    const today = new Date();
    if (date.toDateString() === today.toDateString()) return 'Today';
    if (date.toDateString() === new Date(today.getTime() - 86400000).toDateString()) return 'Yesterday';
    return date.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
  };

  const chatOpen = Boolean(partnerCode);
  const composerDisabled = !partnerCode || isBlocked || sending || uploadingImage;

  return (
    <section className="mx-auto w-full min-w-0 max-w-4xl overflow-hidden rounded-2xl border border-slate-800 bg-[#111b21]">
      {error && (
        <p role="alert" className="flex items-center gap-2 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </p>
      )}
      <div
        className={`grid w-full min-w-0 grid-cols-1 md:grid-cols-[minmax(14rem,0.9fr)_minmax(0,1.6fr)] ${
          context === 'umalaya'
            ? 'h-[min(34rem,calc(100dvh-22rem))] min-h-[22rem]'
            : 'h-[calc(100dvh-14rem)] min-h-[28rem]'
        }`}
      >
        {/* Conversation list */}
        <aside className={`${chatOpen ? 'hidden md:flex' : 'flex'} min-h-0 min-w-0 flex-col border-r border-slate-800 bg-[#111b21]`}>
          <div className="flex items-center gap-2 bg-[#202c33] px-4 py-3">
            <MessageCircle className="h-5 w-5 text-emerald-400" />
            <h1 className="flex-1 text-base font-semibold text-white">
              {hideIdentity ? 'Anonymous chats' : 'Chats'}
            </h1>
            {!hideIdentity && (
              <button
                type="button"
                onClick={() => setShowNewChat((value) => !value)}
                aria-label="Start a new chat"
                className="rounded-full bg-emerald-500 p-1.5 text-[#111b21] hover:bg-emerald-400"
              >
                <Plus className="h-4 w-4" />
              </button>
            )}
          </div>

          {showNewChat && !hideIdentity && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const code = partnerInput.trim().toUpperCase();
                if (code) {
                  setPartnerCode(code);
                  setShowNewChat(false);
                }
              }}
              className="flex gap-2 border-b border-slate-800 p-3"
            >
              <input
                id="message-partner-code"
                value={partnerInput}
                onChange={(event) => setPartnerInput(event.target.value)}
                placeholder="Member ID, e.g. KYU-AB12CD"
                aria-label="Member ID"
                className="min-w-0 flex-1 rounded-full bg-[#202c33] px-4 py-2 text-xs text-white placeholder-slate-500 outline-none"
              />
              <button type="submit" className="rounded-full bg-emerald-500 px-4 py-2 text-xs font-semibold text-[#111b21]">
                Chat
              </button>
            </form>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto">
            {loading ? (
              <p className="p-4 text-xs text-slate-500">Loading chats...</p>
            ) : conversations.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">
                No chats yet. Tap + and enter a member ID, or open a profile and choose Message.
              </p>
            ) : (
              conversations.map((message) => (
                <button
                  type="button"
                  key={message.partner_user_code}
                  onClick={() => {
                    setPartnerCode(message.partner_user_code);
                    setPartnerInput(message.partner_user_code);
                  }}
                  className={`flex w-full items-center gap-3 border-b border-slate-800/60 px-4 py-3 text-left ${
                    partnerCode === message.partner_user_code ? 'bg-[#2a3942]' : 'hover:bg-[#202c33]'
                  }`}
                >
                  {!hideIdentity ? (
                    <PartnerAvatar path={message.partner_avatar_url} name={message.partner_full_name} size="h-11 w-11" />
                  ) : (
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-700">
                      <UserRound className="h-5 w-5 text-slate-300" />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-sm font-medium text-white">{displayName(message)}</span>
                      <span className={`shrink-0 text-[10px] ${message.unread > 0 ? 'text-emerald-400' : 'text-slate-500'}`}>
                        {formatListTime(message.created_at)}
                      </span>
                    </span>
                    <span className="mt-0.5 flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1 truncate text-xs text-slate-400">
                        {message.is_mine && (
                          <CheckCheck className={`h-3.5 w-3.5 shrink-0 ${message.read_at ? 'text-sky-400' : 'text-slate-500'}`} />
                        )}
                        <span className="truncate">
                          {message.deleted_for_everyone
                            ? 'This message was deleted'
                            : message.media_path || message.has_image
                              ? 'Photo / video'
                              : message.body}
                        </span>
                      </span>
                      {message.unread > 0 && (
                        <span
                          aria-label={`${message.unread} unread`}
                          className="inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500 px-1.5 py-0.5 text-[10px] font-bold text-[#111b21]"
                        >
                          {message.unread}
                        </span>
                      )}
                    </span>
                  </span>
                </button>
              ))
            )}

            {blocks.length > 0 && (
              <div className="p-3 text-xs">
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
                      className="rounded-full border border-slate-600 px-3 py-0.5 text-[11px] text-slate-200 hover:border-emerald-500"
                    >
                      Unblock
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* Chat pane */}
        <div className={`${chatOpen ? 'flex' : 'hidden md:flex'} min-h-0 min-w-0 flex-col bg-[#0b141a]`}>
          {!chatOpen ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
              <MessageCircle className="h-12 w-12 text-slate-700" />
              <p className="text-sm font-medium text-slate-300">
                {hideIdentity ? 'Anonymous conversation' : 'KYU CONNECT Chats'}
              </p>
              <p className="max-w-xs text-xs text-slate-500">
                {hideIdentity
                  ? 'Pick a chat to continue. Names and photos stay hidden.'
                  : 'Pick a chat, or tap + to message a member. Admins cannot read private messages.'}
              </p>
            </div>
          ) : (
            <>
              <div className="flex shrink-0 items-center gap-2 bg-[#202c33] px-2 py-2.5 text-white">
                <button
                  type="button"
                  onClick={() => setPartnerCode('')}
                  aria-label="Back to chats"
                  className="rounded-full p-2 hover:bg-white/10 md:hidden"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                {!hideIdentity ? (
                  <PartnerAvatar path={partnerInfo?.partner_avatar_url} name={partnerInfo?.partner_full_name} size="h-9 w-9" />
                ) : (
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-700">
                    <UserRound className="h-4 w-4 text-slate-300" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">
                    {hideIdentity ? `Anonymous · ${partnerCode}` : partnerLabel}
                  </p>
                  {!hideIdentity && <p className="truncate text-[10px] text-slate-400">{partnerCode}</p>}
                </div>
                <button
                  type="button"
                  onClick={handleToggleBlock}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-rose-500/40 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-950/40"
                >
                  <Ban className="h-3 w-3" aria-hidden="true" />
                  {isBlocked ? 'Unblock' : 'Block'}
                </button>
              </div>

              <div className="flex shrink-0 items-start gap-2 bg-[#182229] px-3 py-1.5 text-[10px] leading-tight text-amber-200/90">
                <ShieldAlert className="mt-0.5 h-3 w-3 shrink-0" />
                <p>
                  {context === 'umalaya'
                    ? `${CONTACT_SHARING_NOTICE} You can send a photo of yourself (selfie or full body). It is checked automatically for phone numbers, emails and social handles, and can be opened only once.`
                    : 'Phone numbers, social handles, photos and videos are allowed here. Only share with people you trust.'}
                </p>
              </div>

              <div
                className="min-h-0 min-w-0 flex-1 space-y-1 overflow-x-hidden overflow-y-auto px-3 py-3"
                style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,0.025) 1px, transparent 1px)', backgroundSize: '18px 18px' }}
              >
                {activeThread.length === 0 ? (
                  <p className="mx-auto mt-8 w-fit rounded-lg bg-[#182229] px-3 py-1.5 text-center text-xs text-slate-400">
                    No messages yet. Say hello!
                  </p>
                ) : (
                  activeThread.map((message, index) => {
                    const previous = activeThread[index - 1];
                    const newDay = !previous || new Date(previous.created_at).toDateString() !== new Date(message.created_at).toDateString();
                    const mine = message.is_mine;
                    const menuOpen = openMenuId === message.message_id;
                    return (
                      <div key={message.message_id}>
                        {newDay && (
                          <p className="mx-auto my-2 w-fit rounded-lg bg-[#182229] px-3 py-1 text-[11px] text-slate-400">
                            {dayLabel(message.created_at)}
                          </p>
                        )}
                        <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                          <div
                            onClick={() => setOpenMenuId(menuOpen ? '' : message.message_id)}
                            className={`max-w-[82%] cursor-pointer rounded-lg px-2.5 py-1.5 text-[13px] shadow ${
                              mine
                                ? 'rounded-tr-none bg-[#005c4b] text-white'
                                : 'rounded-tl-none bg-[#202c33] text-slate-100'
                            }`}
                          >
                            {message.deleted_for_everyone ? (
                              <p className="italic text-slate-400">This message was deleted</p>
                            ) : message.media_path ? (
                              <DirectMessageMedia path={message.media_path} />
                            ) : context === 'umalaya' && message.has_image ? (
                              mine ? (
                                <p className="flex items-center gap-1.5 text-slate-200"><Camera className="h-4 w-4" /> Photo sent (view once, not opened yet)</p>
                              ) : (
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setViewingPhotoId(message.message_id);
                                  }}
                                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white"
                                >
                                  <Eye className="h-4 w-4" /> View photo (once)
                                </button>
                              )
                            ) : context === 'umalaya' && message.body === '[Photo opened]' ? (
                              <p className="flex items-center gap-1.5 italic text-slate-300"><Camera className="h-4 w-4" /> Photo opened</p>
                            ) : (
                              <p className="whitespace-pre-wrap break-words"><Linkify text={message.body} /></p>
                            )}
                            <p className="mt-0.5 flex items-center justify-end gap-1 text-[10px] text-white/50">
                              {formatClock(message.created_at)}
                              {mine &&
                                (message.read_at ? (
                                  <CheckCheck className="h-3.5 w-3.5 text-sky-400" aria-label="Seen" />
                                ) : (
                                  <Check className="h-3.5 w-3.5" aria-label="Sent" />
                                ))}
                            </p>
                            {menuOpen && (
                              <div className="mt-1 flex justify-end gap-3 border-t border-white/10 pt-1 text-[11px]">
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setOpenMenuId('');
                                    handleDeleteMessage(message, false);
                                  }}
                                  className="text-rose-300 hover:text-rose-200"
                                >
                                  Delete for me
                                </button>
                                {mine && !message.deleted_for_everyone && !(context === 'umalaya' && message.has_image) && (
                                  <button
                                    type="button"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      setOpenMenuId('');
                                      handleDeleteMessage(message, true);
                                    }}
                                    className="text-rose-300 hover:text-rose-200"
                                  >
                                    Delete for everyone
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                {outgoing && outgoing.partner === partnerCode.trim().toUpperCase() && (
                  <div className="flex justify-end">
                    <div className="max-w-[82%] rounded-lg rounded-tr-none bg-[#005c4b] px-2.5 py-1.5 text-[13px] text-white opacity-70 shadow">
                      <p className="whitespace-pre-wrap break-words"><Linkify text={outgoing.body} /></p>
                      <p className="mt-0.5 text-right text-[10px] text-white/60">Sending...</p>
                    </div>
                  </div>
                )}
                {pendingPhotos
                  .filter((photo) => photo.partner === partnerCode)
                  .map((photo) => (
                    <div key={photo.id} className="flex justify-end">
                      <div className="flex max-w-[82%] items-center gap-2 rounded-lg rounded-tr-none bg-[#005c4b] px-2.5 py-2 text-[12px] text-white shadow">
                        {photo.status === 'checking' ? (
                          <>
                            <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                            <span>Checking your photo...</span>
                          </>
                        ) : (
                          <>
                            <AlertCircle className="h-5 w-5 shrink-0 text-rose-300" aria-label="Not sent" />
                            <span className="min-w-0 break-words">
                              <strong className="text-rose-200">Not sent.</strong> {photo.reason}
                            </span>
                            <button type="button" onClick={() => dismissPendingPhoto(photo.id)} aria-label="Remove" className="shrink-0 rounded-full p-1 hover:bg-white/10">
                              <X className="h-4 w-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                <div ref={threadEndRef} />
              </div>

              <form onSubmit={handleSendMessage} className="flex shrink-0 items-end gap-2 bg-[#202c33] px-2 py-2">
                {context === 'umalaya' && (
                  <label className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-300 hover:bg-white/10 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50">
                    <Camera className="h-5 w-5" />
                    <span className="sr-only">Send a view-once photo</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="sr-only"
                      disabled={composerDisabled}
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = '';
                        if (file) handleSendUmalayaPhoto(file);
                      }}
                    />
                  </label>
                )}
                {context === 'direct' && (
                  <label className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-300 hover:bg-white/10 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50">
                    <Paperclip className="h-5 w-5" />
                    <span className="sr-only">Send a photo or video</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
                      className="sr-only"
                      disabled={composerDisabled}
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = '';
                        if (file) handleSendMedia(file);
                      }}
                    />
                  </label>
                )}
                <textarea
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey && window.matchMedia('(min-width: 768px)').matches) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }}
                  maxLength={2000}
                  rows={1}
                  disabled={composerDisabled}
                  placeholder={
                    isBlocked
                      ? 'You blocked this member'
                      : uploadingImage
                        ? 'Uploading...'
                        : context === 'umalaya'
                          ? 'Message (no contact details or handles)'
                          : 'Type a message'
                  }
                  className="max-h-28 min-h-10 min-w-0 flex-1 resize-none rounded-3xl bg-[#2a3942] px-4 py-2.5 text-sm text-white placeholder-slate-400 outline-none disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={composerDisabled || !draft.trim()}
                  aria-label="Send"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-[#111b21] disabled:opacity-40"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </>
          )}
        </div>
      </div>
      {viewingPhotoId && (
        <ViewOncePhoto
          messageId={viewingPhotoId}
          onClose={() => {
            setViewingPhotoId('');
            loadMessages();
          }}
        />
      )}
    </section>
  );
}
