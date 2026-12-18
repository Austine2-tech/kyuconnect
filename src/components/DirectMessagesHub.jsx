import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ImagePlus, MessageCircle, Send, ShieldAlert } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { CONTACT_SHARING_NOTICE } from '../lib/contactSafety';

const configuredApiUrl = String(import.meta.env.VITE_OTP_API_URL || '').trim();
const OTP_API_URL = import.meta.env.DEV
  ? (configuredApiUrl || 'http://localhost:4000').replace(/\/+$/, '')
  : '';
const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // size of the original photo the member may pick
// Vercel rejects request bodies over ~4.5 MB and base64 adds a third, so photos are
// shrunk in the browser to at most this many bytes before upload.
const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
const MAX_UPLOAD_DIMENSION = 2400;

async function prepareImageForUpload(file) {
  if (file.size <= MAX_UPLOAD_BYTES && file.type === 'image/jpeg') return file;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error('This photo could not be read. Try a different JPG or PNG.');
  const scale = Math.min(1, MAX_UPLOAD_DIMENSION / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  for (const quality of [0.88, 0.8, 0.7, 0.6, 0.5]) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob && blob.size <= MAX_UPLOAD_BYTES) {
      return new File([blob], 'photo.jpg', { type: 'image/jpeg' });
    }
  }
  throw new Error('This photo is too detailed to send. Try a smaller one.');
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
  context = 'direct',
  hideIdentity = false,
}) {
  const [messages, setMessages] = useState([]);
  const [partnerCode, setPartnerCode] = useState(initialPartnerCode);
  const [partnerInput, setPartnerInput] = useState(initialPartnerCode);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [error, setError] = useState('');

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
      if (!latestByPartner.has(message.partner_user_code)) {
        latestByPartner.set(message.partner_user_code, message);
      }
    }
    return Array.from(latestByPartner.values());
  }, [messages]);

  const activeThread = useMemo(
    () => messages.filter((message) => message.partner_user_code === partnerCode).slice().reverse(),
    [messages, partnerCode]
  );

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
        setError(CONTACT_SHARING_NOTICE);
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

  async function handleSendImage(file) {
    if (!supabase || uploadingImage || sending) return;
    if (file.size > MAX_IMAGE_BYTES) {
      setError('Photos must be 15 MB or smaller.');
      return;
    }
    if (!['image/jpeg', 'image/png'].includes(file.type)) {
      setError('Choose a JPG or PNG photo.');
      return;
    }

    setUploadingImage(true);
    setError('');
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const token = sessionData.session?.access_token;
      if (!token) throw new Error('Sign in again before sending a photo.');

      const uploadFile = await prepareImageForUpload(file);
      const imageBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('The selected photo could not be read.'));
        reader.onload = () => {
          if (typeof reader.result !== 'string') {
            reject(new Error('The selected photo could not be read.'));
            return;
          }
          resolve(reader.result.slice(reader.result.indexOf(',') + 1));
        };
        reader.readAsDataURL(uploadFile);
      });

      const response = await fetch(`${OTP_API_URL}/api/umalaya/upload-image`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          recipientUserCode: partnerCode.trim().toUpperCase(),
          contentType: uploadFile.type,
          imageBase64,
        }),
      });
      const rawBody = await response.text();
      let result = null;
      try {
        result = JSON.parse(rawBody);
      } catch {
        // The server answered with a web page instead of JSON (API not deployed/reachable, or too large).
      }
      if (!result) {
        throw new Error(
          response.status === 413
            ? 'This photo is too large to send. Try a smaller one.'
            : `The photo service is unavailable right now (status ${response.status}). Please try again shortly.`
        );
      }
      if (!response.ok) throw new Error(result.error || 'The photo could not be sent.');

      await loadMessages();
    } catch (uploadError) {
      setError(uploadError.message || 'The photo could not be sent.');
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
            : 'Members are identified by anonymous ID. Admins cannot read direct messages.'}
        </p>
      </header>

      <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-xs text-amber-100">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
        <p>
          {CONTACT_SHARING_NOTICE} Text is checked before sending. In Umalaya, photos are screened
          for readable contact details and QR codes; screening failures are denied. OCR can miss
          small or deliberately obscured text.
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
                Start a chat by anonymous ID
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
                  <span className="block font-semibold">
                    {hideIdentity ? 'Anonymous conversation' : message.partner_user_code}
                  </span>
                  <span className="mt-1 block truncate text-slate-400">
                    {message.has_image ? 'Photo attachment' : message.body}
                  </span>
                </button>
              ))
            )}
          </div>
        </aside>

        <div className="flex min-h-72 flex-col rounded-lg border border-slate-800">
          <div className="border-b border-slate-800 px-3 py-2 text-xs font-semibold text-purple-200">
            {hideIdentity
              ? 'Anonymous conversation'
              : partnerCode || 'Choose a member ID to chat'}
          </div>
          <div className="flex-1 space-y-2 overflow-y-auto p-3">
            {!partnerCode ? (
              <p className="py-8 text-center text-xs text-slate-500">
                Open a conversation from a member profile or enter their anonymous ID.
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
                        ? 'Member'
                        : message.sender_user_code}
                  </p>
                  {message.has_image ? (
                    <PrivateChatImage messageId={message.message_id} />
                  ) : (
                    <p className="whitespace-pre-wrap break-words">{message.body}</p>
                  )}
                  <p className="mt-1 text-right text-[10px] text-slate-500">
                    {new Date(message.created_at).toLocaleString()}
                  </p>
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
              disabled={!partnerCode || sending || uploadingImage}
              placeholder="Write an in-app message (no contact details or handles)..."
              className="min-w-0 flex-1 resize-none rounded-lg border border-slate-700 bg-[#0d1126] px-3 py-2 text-xs text-white placeholder-slate-500 disabled:opacity-50"
            />
            {context === 'umalaya' && (
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-purple-500/50 px-3 py-2 text-xs font-semibold text-purple-200 hover:bg-purple-900/30 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50">
                <ImagePlus className="h-4 w-4" />
                <span className="sr-only">Send a screened photo</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png"
                  className="sr-only"
                  disabled={!partnerCode || sending || uploadingImage}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file) handleSendImage(file);
                  }}
                />
              </label>
            )}
            <button
              type="submit"
              disabled={!partnerCode || !draft.trim() || sending || uploadingImage}
              className="inline-flex items-center gap-1 rounded-lg bg-purple-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {uploadingImage ? 'Screening photo' : sending ? 'Sending' : 'Send'}
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
