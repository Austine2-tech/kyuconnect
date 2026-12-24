import { useEffect, useState, useCallback } from 'react';
import {
  Flame,
  MessageCircle,
  UserPlus,
  MapPin,
  User,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Flag,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import DirectMessagesHub from './DirectMessagesHub';
import ContactExchange from './ContactExchange';
import { CONTACT_SHARING_NOTICE, validateUserText } from '../lib/contactSafety';

export default function UmalayaHub({ onReportUser }) {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const canList = Boolean(profile?.is_profile_complete && profile?.whatsapp_phone);

  const [subTab, setSubTab] = useState('listings'); // 'listings' | 'chat' | 'apply'
  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [chatPartnerCode, setChatPartnerCode] = useState('');

  // Apply to Umalaya form state
  const [gender, setGender] = useState('');
  const [location, setLocation] = useState('');
  const [intentType, setIntentType] = useState('Hook-up / Night Out');
  const [bio, setBio] = useState('');
  const [savingListing, setSavingListing] = useState(false);

  const [feedback, setFeedback] = useState(null);

  const loadUmalaya = useCallback(async () => {
    if (!supabase || !user) return;
    setLoading(true);

    // Listings come from a function that never returns the owner's id, so they cannot be
    // matched to a profile or a real name.
    const { data: listData, error: listError } = await supabase.rpc('get_umalaya_listings');
    if (listError) {
      setFeedback({ type: 'error', text: listError.message || 'Could not load Umalaya.' });
    }
    setListings(listData || []);

    // Pre-fill user's own listing if they already applied
    const myListing = (listData || []).find((l) => l.is_mine);
    if (myListing) {
      setGender(myListing.gender || '');
      setLocation(myListing.location || '');
      setIntentType(myListing.intent_type || 'Hook-up / Night Out');
      setBio(myListing.bio || '');
    }

    setLoading(false);
  }, [user]);

  useEffect(() => {
    Promise.resolve().then(loadUmalaya);
  }, [loadUmalaya]);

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
    if (bio.trim().length < 5) {
      setFeedback({ type: 'error', text: 'Your bio is too short. Please write at least 5 characters.' });
      return;
    }
    if (bio.trim().length > 300) {
      setFeedback({ type: 'error', text: 'Your bio is too long. Please keep it to 300 characters or fewer.' });
      return;
    }
    if (location.trim().length < 2) {
      setFeedback({ type: 'error', text: 'Please enter a location with at least 2 characters.' });
      return;
    }

    setSavingListing(true);
    try {
      const validation = await validateUserText(
        supabase,
        'umalaya_listing',
        `${bio.trim()}\n${location.trim()}`
      );
      if (!validation.allowed) {
        setFeedback({ type: 'error', text: CONTACT_SHARING_NOTICE });
        return;
      }

      const { error } = await supabase.rpc('save_umalaya_listing', {
        p_gender: gender.trim(),
        p_location: location.trim(),
        p_intent_type: intentType,
        p_bio: bio.trim(),
      });
      if (error) throw error;

      setFeedback({
        type: 'success',
        text: 'Your anonymous Umalaya listing is live.',
      });
      setSubTab('listings');
      await loadUmalaya();
    } catch (error) {
      setFeedback({ type: 'error', text: error.message || 'Could not save your listing.' });
    } finally {
      setSavingListing(false);
    }
  }

  async function handleDeleteListing(listingId) {
    if (!supabase) return;
    const { error } = await supabase.from('umalaya_listings').delete().eq('id', listingId);
    if (!error) await loadUmalaya();
  }

  function openChatWithPartner(partnerCode) {
    setChatPartnerCode(partnerCode);
    setFeedback(null);
    setSubTab('chat');
  }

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
            Listings and chats do not display member names or IDs. Contact details and social handles
            are prohibited; use only in-app messaging.
          </div>

          {loading ? (
            <p className="py-8 text-center text-xs text-purple-300">Loading Umalaya listings...</p>
          ) : listings.length === 0 ? (
            <div className="rounded-xl bg-[#070a18] border border-slate-800 p-6 text-center space-y-2">
              <Flame className="h-6 w-6 text-pink-400 mx-auto" />
              <p className="text-sm font-medium text-white">No Umalaya listings yet</p>
              <p className="text-xs text-slate-400">
                Click <strong>Apply to List</strong> above to create a text-only anonymous listing.
              </p>
            </div>
          ) : (
            listings.map((item) => {
              const isMine = Boolean(item.is_mine);
              const canDelete = isMine || isAdmin;

              return (
                <article
                  key={item.id}
                  className="rounded-xl bg-[#070a18] border border-slate-800 p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <h3 className="text-sm font-semibold text-white">Anonymous {item.anon_id ? `· ${item.anon_id}` : "member"}</h3>
                        {item.is_verified && (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        )}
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
                        onClick={() => onReportUser?.({ umalaya_id: item.anon_id })}
                        className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-rose-400 cursor-pointer"
                      >
                        <Flag className="h-3 w-3" /> Report
                      </button>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openChatWithPartner(item.anon_id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0d1126] border border-purple-500/40 hover:border-pink-400 px-3 py-1.5 text-xs font-semibold text-purple-200 transition cursor-pointer"
                        >
                          <MessageCircle className="h-3.5 w-3.5 text-pink-400" /> Message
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

      {/* 2. ANONYMOUS PARTNER CHAT */}
      {subTab === 'chat' && (
        chatPartnerCode ? (
          <>
            <DirectMessagesHub
              initialPartnerCode={chatPartnerCode}
              context="umalaya"
              hideIdentity
            />
            <ContactExchange partnerCode={chatPartnerCode} />
          </>
        ) : (
          <>
            <p className="rounded-xl border border-slate-800 bg-[#070a18] p-5 text-center text-xs text-slate-400">
              Choose Message on an anonymous listing to start a private chat.
            </p>
            <ContactExchange />
          </>
        )
      )}

      {/* 3. APPLY TO BE LISTED IN UMALAYA */}
      {subTab === 'apply' && !canList && (
        <div className="space-y-3 rounded-xl border border-amber-500/30 bg-[#070a18] p-4 text-xs">
          <p className="text-slate-200">Complete your profile, including your phone number, before listing in Umalaya.</p>
          <a href="/profile" className="inline-flex min-h-10 items-center rounded-xl bg-gradient-to-r from-purple-600 to-pink-500 px-4 font-semibold text-white">Complete profile</a>
        </div>
      )}
      {subTab === 'apply' && canList && (
        <form
          onSubmit={handleSaveListing}
          className="rounded-xl bg-[#070a18] border border-purple-500/30 p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white">
              Apply to Be Listed in Umalaya (Hook-up / Night Out)
            </span>
          </div>

          <p className="rounded-lg border border-slate-700 bg-[#0d1126] px-3 py-2 text-xs text-slate-400">
            Umalaya listings are text-only and do not display member names or IDs. Your phone number
            stays private unless you agree to a contact exchange; the admin then sends it to that partner.
          </p>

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
            <p
              className={`mt-1 text-right text-[11px] ${
                bio.trim().length > 0 && bio.trim().length < 5 ? 'text-amber-300' : 'text-slate-500'
              }`}
            >
              {bio.trim().length}/300 (minimum 5)
            </p>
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