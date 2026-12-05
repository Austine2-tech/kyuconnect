import { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Flame,
  MessageCircle,
  UserPlus,
  Send,
  ShieldAlert,
  MapPin,
  User,
  ImagePlus,
  CheckCircle2,
  AlertCircle,
  HeartHandshake,
  Trash2,
  Flag,
  X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';

export function detectContactInfo(text = '') {
  const normalized = text.replace(/\s+/g, ' ').trim();

  if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(normalized)) {
    return 'Email addresses are blocked in Umalaya. Agree in chat first, then unlock contacts via KES 300 Intro.';
  }
  if (/(https?:\/\/|www\.|\.(com|ke|co\.ke|me|io|org|net)\b)/i.test(normalized)) {
    return 'Links and website domains are blocked in Umalaya.';
  }
  const digitsOnly = normalized.replace(/\D/g, '');
  if (digitsOnly.length >= 7 || /(?:\d[\s.-]*){7,}/.test(normalized)) {
    return 'Phone numbers and digit sequences are blocked in Umalaya. Unlock contacts via KES 300 Intro once you both agree.';
  }
  if (
    /(?:@[\w.]{2,}|whatsapp|w\.app|wa\.me|telegram|t\.me|snapchat|snap|instagram|insta|ig|tiktok|twitter|x\.com|dm me|hit me up|call me|text me|number yangu|namba)/i.test(
      normalized
    )
  ) {
    return 'Social handles and direct contact details are blocked in Umalaya.';
  }
  return null;
}

export default function UmalayaHub({ onProceedToIntro, onReportUser }) {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'admin';

  const [subTab, setSubTab] = useState('listings'); // 'listings' | 'chat' | 'apply'
  const [listings, setListings] = useState([]);
  const [messages, setMessages] = useState([]);
  const [profilesMap, setProfilesMap] = useState({});
  const [loading, setLoading] = useState(true);

  // Chat state
  const [chatPartnerId, setChatPartnerId] = useState('');
  const [chatDraft, setChatDraft] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  // Apply to Umalaya form state
  const [gender, setGender] = useState('');
  const [location, setLocation] = useState('');
  const [intentType, setIntentType] = useState('Hook-up / Night Out');
  const [bio, setBio] = useState('');
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState('');
  const [existingPhotoUrl, setExistingPhotoUrl] = useState('');
  const [savingListing, setSavingListing] = useState(false);

  const [feedback, setFeedback] = useState(null);

  const loadUmalaya = useCallback(async () => {
    if (!supabase || !user) return;
    setLoading(true);

    const [{ data: listData }, { data: msgData }, { data: profData }] = await Promise.all([
      supabase
        .from('umalaya_listings')
        .select('*')
        .eq('is_active', true)
        .order('updated_at', { ascending: false }),
      supabase
        .from('umalaya_messages')
        .select('*')
        .eq('channel', 'private')
        .order('created_at', { ascending: true })
        .limit(150),
      supabase
        .from('profiles')
        .select('id, user_code, username, full_name, course, is_kyu_verified'),
    ]);

    const pMap = {};
    (profData || []).forEach((p) => {
      pMap[p.id] = p;
    });
    setProfilesMap(pMap);
    setListings(listData || []);
    setMessages(msgData || []);

    // Pre-fill user's own listing if they already applied
    const myListing = (listData || []).find((l) => l.user_id === user.id);
    if (myListing) {
      setGender(myListing.gender || '');
      setLocation(myListing.location || '');
      setIntentType(myListing.intent_type || 'Hook-up / Night Out');
      setBio(myListing.bio || '');
      setExistingPhotoUrl(myListing.photo_url || '');
    }

    setLoading(false);
  }, [user]);

  useEffect(() => {
    loadUmalaya();
  }, [loadUmalaya]);

  function handleSelectPhoto(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setFeedback({ type: 'error', text: 'Photo must be smaller than 5 MB.' });
      return;
    }
    setPhotoFile(file);
    setPhotoPreview(URL.createObjectURL(file));
  }

  function clearPhotoSelection() {
    setPhotoFile(null);
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhotoPreview('');
  }

  async function handleSaveListing(e) {
    e.preventDefault();
    if (!supabase || !user) return;
    setFeedback(null);

    if (!gender.trim() || !location.trim() || !bio.trim()) {
      setFeedback({
        type: 'error',
        text: 'Please provide your gender, location, and hook-up / night out bio.',
      });
      return;
    }

    const contactIssue = detectContactInfo(bio);
    if (contactIssue) {
      setFeedback({ type: 'error', text: contactIssue });
      return;
    }

    setSavingListing(true);
    let finalPhotoUrl = existingPhotoUrl || null;

    if (photoFile) {
      const ext = photoFile.name.split('.').pop() || 'jpg';
      const filePath = `${user.id}/umalaya_${Date.now()}.${ext}`;
      const { error: uploadErr } = await supabase.storage
        .from('campus-media')
        .upload(filePath, photoFile, { upsert: true });

      if (uploadErr) {
        setSavingListing(false);
        setFeedback({ type: 'error', text: `Photo upload failed: ${uploadErr.message}` });
        return;
      }

      const { data: pubData } = supabase.storage.from('campus-media').getPublicUrl(filePath);
      finalPhotoUrl = pubData?.publicUrl || finalPhotoUrl;
    }

    const { error } = await supabase.from('umalaya_listings').upsert(
      {
        user_id: user.id,
        photo_url: finalPhotoUrl,
        gender: gender.trim(),
        location: location.trim(),
        intent_type: intentType,
        bio: bio.trim(),
        is_active: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    );

    setSavingListing(false);

    if (error) {
      setFeedback({ type: 'error', text: error.message });
      return;
    }

    clearPhotoSelection();
    setFeedback({
      type: 'success',
      text: 'Your Umalaya listing is live with your photo, gender, and location!',
    });
    setSubTab('listings');
    await loadUmalaya();
  }

  async function handleDeleteListing(listingId) {
    if (!supabase) return;
    const { error } = await supabase.from('umalaya_listings').delete().eq('id', listingId);
    if (!error) await loadUmalaya();
  }

  function openChatWithPartner(partnerId) {
    setChatPartnerId(partnerId);
    setFeedback(null);
    setSubTab('chat');
  }

  async function handleSendMessage(e) {
    e.preventDefault();
    if (!supabase || !user || !chatPartnerId) return;
    setFeedback(null);

    const trimmed = chatDraft.trim();
    if (!trimmed) return;

    const violation = detectContactInfo(trimmed);
    if (violation) {
      setFeedback({ type: 'error', text: violation });
      return;
    }

    setSendingMsg(true);
    const { error } = await supabase.from('umalaya_messages').insert({
      sender_id: user.id,
      recipient_id: chatPartnerId,
      channel: 'private',
      body: trimmed,
    });
    setSendingMsg(false);

    if (error) {
      setFeedback({ type: 'error', text: error.message });
      return;
    }

    setChatDraft('');
    await loadUmalaya();
  }

  // Distinct conversation partners from existing messages + listings
  const chatPartners = useMemo(() => {
    const ids = new Set();
    messages.forEach((m) => {
      if (m.sender_id === user?.id && m.recipient_id) ids.add(m.recipient_id);
      if (m.recipient_id === user?.id && m.sender_id) ids.add(m.sender_id);
    });
    listings.forEach((l) => {
      if (l.user_id !== user?.id) ids.add(l.user_id);
    });
    return Array.from(ids)
      .map((id) => profilesMap[id])
      .filter(Boolean);
  }, [messages, listings, profilesMap, user?.id]);

  const activeThread = useMemo(() => {
    if (!chatPartnerId || !user?.id) return [];
    return messages.filter(
      (m) =>
        (m.sender_id === user.id && m.recipient_id === chatPartnerId) ||
        (m.sender_id === chatPartnerId && m.recipient_id === user.id)
    );
  }, [messages, chatPartnerId, user?.id]);

  return (
    <div className="space-y-4 text-sm max-h-[34rem] overflow-y-auto pr-1">
      {/* Sub-navigation */}
      <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[#070a18] p-1 border border-slate-800">
        <button
          type="button"
          onClick={() => {
            setSubTab('listings');
            setFeedback(null);
          }}
          className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
            subTab === 'listings'
              ? 'bg-gradient-to-r from-purple-600 to-pink-500 text-white shadow'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <Flame className="h-3.5 w-3.5" /> Listings ({listings.length})
        </button>
        <button
          type="button"
          onClick={() => {
            setSubTab('chat');
            setFeedback(null);
          }}
          className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
            subTab === 'chat'
              ? 'bg-gradient-to-r from-purple-600 to-pink-500 text-white shadow'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <MessageCircle className="h-3.5 w-3.5" /> Partner Chat
        </button>
        <button
          type="button"
          onClick={() => {
            setSubTab('apply');
            setFeedback(null);
          }}
          className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
            subTab === 'apply'
              ? 'bg-gradient-to-r from-purple-600 to-pink-500 text-white shadow'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <UserPlus className="h-3.5 w-3.5" /> Apply to List
        </button>
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
              : 'bg-rose-950/40 border-rose-500/40 text-rose-300'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 1. UMALAYA LISTINGS FEED */}
      {subTab === 'listings' && (
        <div className="space-y-3">
          <div className="rounded-xl bg-[#070a18] border border-purple-500/30 px-3.5 py-2.5 text-xs text-purple-200">
            Browse 18+ KyU hook-up &amp; night-out listings below. Message a partner to agree first,
            then unlock contacts for <strong>KES 300</strong> via Admin.
          </div>

          {loading ? (
            <p className="py-8 text-center text-xs text-purple-300">Loading Umalaya listings...</p>
          ) : listings.length === 0 ? (
            <div className="rounded-xl bg-[#070a18] border border-slate-800 p-6 text-center space-y-2">
              <Flame className="h-6 w-6 text-pink-400 mx-auto" />
              <p className="text-sm font-medium text-white">No Umalaya listings yet</p>
              <p className="text-xs text-slate-400">
                Click <strong>Apply to List</strong> above to upload your photo, gender, and
                location for hook-ups or night outs.
              </p>
            </div>
          ) : (
            listings.map((item) => {
              const member = profilesMap[item.user_id];
              const isMine = item.user_id === user?.id;
              const canDelete = isMine || isAdmin;

              return (
                <article
                  key={item.id}
                  className="rounded-xl bg-[#070a18] border border-slate-800 p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      {item.photo_url ? (
                        <img
                          src={item.photo_url}
                          alt={member?.full_name || 'Member'}
                          className="h-12 w-12 rounded-xl object-cover border border-pink-500/40 shrink-0"
                        />
                      ) : (
                        <div className="h-12 w-12 rounded-xl bg-[#0d1126] border border-slate-800 flex items-center justify-center text-pink-400 font-bold text-sm shrink-0">
                          {(member?.full_name || 'K')[0]}
                        </div>
                      )}
                      <div>
                        <div className="flex items-center gap-1.5">
                          <h3 className="text-sm font-semibold text-white">
                            {member?.full_name || 'KyU Student'}
                          </h3>
                          {member?.is_kyu_verified && (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                          )}
                        </div>
                        <p className="text-[11px] font-mono text-slate-400">
                          @{member?.username || 'member'}
                          {member?.user_code ? ` • ID: ${member.user_code}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="rounded-full bg-pink-950/70 border border-pink-500/30 px-2.5 py-0.5 text-[10px] font-medium text-pink-300">
                        {item.intent_type}
                      </span>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDeleteListing(item.id)}
                          className="p-1 text-slate-400 hover:text-rose-400 cursor-pointer"
                          title="Remove listing"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {item.photo_url && (
                    <div className="rounded-xl overflow-hidden border border-slate-800">
                      <img
                        src={item.photo_url}
                        alt="Umalaya profile"
                        className="w-full max-h-64 object-cover"
                      />
                    </div>
                  )}

                  {/* Post Bio */}
                  <p className="text-xs text-slate-200 leading-relaxed">{item.bio}</p>

                  {/* Location & Gender directly under the post */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="inline-flex items-center gap-1 rounded-lg bg-[#0d1126] border border-purple-500/30 px-2.5 py-1 text-[11px] text-purple-200">
                      <User className="h-3 w-3 text-pink-400" />
                      Gender: <strong className="text-white">{item.gender}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-lg bg-[#0d1126] border border-purple-500/30 px-2.5 py-1 text-[11px] text-purple-200">
                      <MapPin className="h-3 w-3 text-pink-400" />
                      Location: <strong className="text-white">{item.location}</strong>
                    </span>
                  </div>

                  {/* Actions */}
                  {!isMine && (
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                      <button
                        type="button"
                        onClick={() => member && onReportUser?.(member)}
                        className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-rose-400 cursor-pointer"
                      >
                        <Flag className="h-3 w-3" /> Report
                      </button>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openChatWithPartner(item.user_id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0d1126] border border-purple-500/40 hover:border-pink-400 px-3 py-1.5 text-xs font-semibold text-purple-200 transition cursor-pointer"
                        >
                          <MessageCircle className="h-3.5 w-3.5 text-pink-400" /> Message
                        </button>
                        <button
                          type="button"
                          onClick={() => onProceedToIntro?.(item.user_id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-purple-600 to-pink-500 px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95 transition cursor-pointer"
                        >
                          <HeartHandshake className="h-3.5 w-3.5" /> KES 300 Unlock
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      )}

      {/* 2. PARTNER CHAT (STRICT ANTI-CONTACT FILTER) */}
      {subTab === 'chat' && (
        <div className="space-y-3">
          <div className="rounded-xl bg-[#070a18] border border-amber-500/30 px-3 py-2 flex items-start gap-2 text-[11px] text-amber-200">
            <ShieldAlert className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
            <span>
              Discuss your hook-up or night out here. Phone numbers, emails, and handles are
              blocked. Once you <strong>both agree</strong>, click{' '}
              <strong>Both Agreed → Pay KES 300</strong> so Admin can confirm and share contacts.
            </span>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={chatPartnerId}
              onChange={(e) => setChatPartnerId(e.target.value)}
              className="flex-1 rounded-xl bg-[#070a18] border border-slate-800 px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
            >
              <option value="">-- Select partner to chat with --</option>
              {chatPartners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name} (@{p.username || 'member'}) — {p.user_code || ''}
                </option>
              ))}
            </select>

            {chatPartnerId && (
              <button
                type="button"
                onClick={() => onProceedToIntro?.(chatPartnerId)}
                className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-purple-600 to-pink-500 px-3 py-2 text-xs font-semibold text-white shrink-0 cursor-pointer"
              >
                <HeartHandshake className="h-3.5 w-3.5" /> Both Agreed → KES 300
              </button>
            )}
          </div>

          <div className="rounded-xl bg-[#070a18] border border-slate-800 p-3 space-y-2 max-h-56 overflow-y-auto">
            {!chatPartnerId ? (
              <p className="py-6 text-center text-xs text-slate-400">
                Choose a listed member above or click <strong>Message</strong> on any Umalaya card.
              </p>
            ) : activeThread.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
                No messages yet. Say hi and check if you&apos;re both interested!
              </p>
            ) : (
              activeThread.map((m) => {
                const isMine = m.sender_id === user?.id;
                return (
                  <div
                    key={m.id}
                    className={`rounded-xl px-3 py-2 text-xs max-w-[85%] ${
                      isMine
                        ? 'ml-auto bg-purple-900/60 border border-purple-500/40 text-white'
                        : 'mr-auto bg-[#0d1126] border border-slate-800 text-slate-200'
                    }`}
                  >
                    <p>{m.body}</p>
                    <p className="text-[10px] text-slate-400 mt-0.5 text-right">
                      {new Date(m.created_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>
                );
              })
            )}
          </div>

          <form onSubmit={handleSendMessage} className="flex items-center gap-2">
            <input
              type="text"
              maxLength={500}
              disabled={!chatPartnerId}
              value={chatDraft}
              onChange={(e) => setChatDraft(e.target.value)}
              placeholder="Write a message (no numbers, emails, or social handles)..."
              className="flex-1 rounded-xl bg-[#070a18] border border-slate-800 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={sendingMsg || !chatPartnerId}
              className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-purple-600 to-pink-500 px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" /> Send
            </button>
          </form>
        </div>
      )}

      {/* 3. APPLY TO BE LISTED IN UMALAYA */}
      {subTab === 'apply' && (
        <form
          onSubmit={handleSaveListing}
          className="rounded-xl bg-[#070a18] border border-purple-500/30 p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white">
              Apply to Be Listed in Umalaya (Hook-up / Night Out)
            </span>
          </div>

          {/* Photo upload */}
          <div className="space-y-2">
            <label className="block text-xs text-slate-300">Profile / Listing Photo</label>
            {(photoPreview || existingPhotoUrl) && (
              <div className="relative rounded-xl overflow-hidden border border-slate-800 max-h-44">
                <img
                  src={photoPreview || existingPhotoUrl}
                  alt="Umalaya preview"
                  className="w-full max-h-44 object-cover"
                />
                {photoPreview && (
                  <button
                    type="button"
                    onClick={clearPhotoSelection}
                    className="absolute top-2 right-2 rounded-full bg-[#060813]/85 p-1 text-white cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0d1126] px-3 py-1.5 text-xs text-purple-200 hover:border-purple-500/50 transition cursor-pointer">
              <ImagePlus className="h-3.5 w-3.5 text-pink-400" />
              <span>{photoFile || existingPhotoUrl ? 'Change Photo' : 'Upload Photo'}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleSelectPhoto}
                className="hidden"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Your Gender (Shown Under Post)</label>
              <select
                required
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                className="w-full rounded-xl bg-[#0d1126] border border-slate-800 px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
              >
                <option value="">-- Select Gender --</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Non-binary">Non-binary</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Your Location (Shown Under Post)
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g., Kutus Town, Main Gate, Kilele"
                className="w-full rounded-xl bg-[#0d1126] border border-slate-800 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Looking For</label>
            <select
              value={intentType}
              onChange={(e) => setIntentType(e.target.value)}
              className="w-full rounded-xl bg-[#0d1126] border border-slate-800 px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
            >
              <option value="Hook-up / Night Out">Hook-up / Night Out</option>
              <option value="Hook-up">Hook-up</option>
              <option value="Night Out">Night Out</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">
              Hook-up / Night Out Bio (No contacts allowed)
            </label>
            <textarea
              rows={3}
              required
              maxLength={300}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Describe your vibe, availability, and what kind of partner you're looking for..."
              className="w-full rounded-xl bg-[#0d1126] border border-slate-800 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none resize-none"
            />
          </div>

          <button
            type="submit"
            disabled={savingListing}
            className="w-full rounded-xl bg-gradient-to-r from-purple-600 to-pink-500 py-2.5 text-xs font-semibold text-white shadow-lg shadow-purple-700/30 hover:opacity-95 disabled:opacity-50 transition cursor-pointer"
          >
            {savingListing ? 'Publishing Listing...' : 'Publish My Umalaya Listing'}
          </button>
        </form>
      )}
    </div>
  );
}