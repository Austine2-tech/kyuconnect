import { useEffect, useState, useCallback, useMemo } from 'react';
import {
  CalendarDays,
  MapPin,
  Plus,
  Users,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Ticket,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { CONTACT_SHARING_NOTICE, validateUserText } from '../lib/contactSafety';
import { getPaylorPaymentStatus, startPaylorPayment } from '../lib/payments';

const CATEGORIES = ['Event', 'Birthday', 'Hike', 'Pool Party', 'Football Match'];

const CATEGORY_BADGES = {
  Event: 'bg-purple-950/80 text-purple-200 border-purple-500/40',
  Birthday: 'bg-pink-950/80 text-pink-200 border-pink-500/40',
  Hike: 'bg-emerald-950/80 text-emerald-200 border-emerald-500/40',
  'Pool Party': 'bg-cyan-950/80 text-cyan-200 border-cyan-500/40',
  'Football Match': 'bg-amber-950/80 text-amber-200 border-amber-500/40',
};

export default function CampusEventsHub() {
  const { user, profile } = useAuth();
  const [events, setEvents] = useState([]);
  const [rsvps, setRsvps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [showCreateForm, setShowCreateForm] = useState(false);

  const [category, setCategory] = useState('Event');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [venue, setVenue] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [entryFeeKes, setEntryFeeKes] = useState('0');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [paymentPhone, setPaymentPhone] = useState('');
  const [payingEventId, setPayingEventId] = useState('');
  const [watchingReference, setWatchingReference] = useState('');

  const isAdmin = profile?.role === 'admin';

  const loadEventsAndRsvps = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);

    const [eventsRes, rsvpsRes] = await Promise.all([
      supabase
        .from('campus_events')
        .select(
          `
          id,
          creator_id,
          category,
          title,
          description,
          venue,
          event_date,
          entry_fee_kes,
          created_at,
          creator:profiles!campus_events_creator_id_fkey(user_code)
        `
        )
        .order('event_date', { ascending: true }),
      supabase.from('campus_event_rsvps').select('id, event_id, user_id'),
    ]);

    if (!eventsRes.error && eventsRes.data) {
      setEvents(eventsRes.data);
    }
    if (!rsvpsRes.error && rsvpsRes.data) {
      setRsvps(rsvpsRes.data);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadEventsAndRsvps();
  }, [loadEventsAndRsvps]);

  useEffect(() => {
    if (!watchingReference) return undefined;
    let active = true;
    let timer;
    let attempts = 0;

    async function checkStatus() {
      try {
        const payment = await getPaylorPaymentStatus(watchingReference);
        if (!active) return;
        if (payment.status === 'completed') {
          setWatchingReference('');
          setFeedback({ type: 'success', text: 'Entry payment confirmed. Your RSVP is now recorded.' });
          await loadEventsAndRsvps();
          return;
        }
        if (payment.status === 'failed') {
          setWatchingReference('');
          setFeedback({ type: 'error', text: `The entry payment was not completed${payment.failure_reason ? ` (${payment.failure_reason})` : ''}. You can try the prompt again.` });
          return;
        }
      } catch {
        if (!active) return;
      }

      attempts += 1;
      if (attempts >= 18) {
        setWatchingReference('');
        setFeedback({
          type: 'error',
          text: 'Payment confirmation is delayed. Do not pay again; use the event below to check or retry.',
        });
        return;
      }
      timer = setTimeout(checkStatus, 5000);
    }

    checkStatus();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [watchingReference, loadEventsAndRsvps]);

  const rsvpMap = useMemo(() => {
    const map = {};
    for (const row of rsvps) {
      if (!map[row.event_id]) {
        map[row.event_id] = { count: 0, going: false };
      }
      map[row.event_id].count += 1;
      if (user && row.user_id === user.id) {
        map[row.event_id].going = true;
      }
    }
    return map;
  }, [rsvps, user]);

  const filteredEvents = useMemo(() => {
    if (selectedCategory === 'All') return events;
    return events.filter((ev) => ev.category === selectedCategory);
  }, [events, selectedCategory]);

  async function handleCreateEvent(e) {
    e.preventDefault();
    if (!supabase || !user) return;
    setFeedback(null);

    const parsedFee = Math.max(0, parseInt(entryFeeKes || '0', 10) || 0);
    if (!eventDate) {
      setFeedback({ type: 'error', text: 'Please select a date and time for the event.' });
      return;
    }

    setSubmitting(true);
    try {
      const validation = await validateUserText(
        supabase,
        'event',
        `${title.trim()}\n${description.trim()}\n${venue.trim()}`
      );
      if (!validation.allowed) {
        setFeedback({ type: 'error', text: CONTACT_SHARING_NOTICE });
        return;
      }

      const { error } = await supabase.from('campus_events').insert({
        creator_id: user.id,
        category,
        title: title.trim(),
        description: description.trim(),
        venue: venue.trim(),
        event_date: new Date(eventDate).toISOString(),
        entry_fee_kes: parsedFee,
      });
      if (error) throw error;

      setTitle('');
      setDescription('');
      setVenue('');
      setEventDate('');
      setEntryFeeKes('0');
      setShowCreateForm(false);
      setFeedback({ type: 'success', text: 'Campus event published!' });
      await loadEventsAndRsvps();
    } catch (error) {
      setFeedback({ type: 'error', text: error.message || 'Could not publish this event.' });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleRsvp(event) {
    if (!supabase || !user) return;
    const current = rsvpMap[event.id];

    if (current?.going) {
      const { error } = await supabase
        .from('campus_event_rsvps')
        .delete()
        .eq('event_id', event.id)
        .eq('user_id', user.id);
      if (!error) {
        setRsvps((prev) =>
          prev.filter((r) => !(r.event_id === event.id && r.user_id === user.id))
        );
        if (event.entry_fee_kes > 0) {
          setFeedback({ type: 'success', text: 'RSVP cancelled. M-Pesa entry payments are not refunded by cancelling an RSVP.' });
        }
      }
    } else {
      if (event.entry_fee_kes > 0) {
        if (!paymentPhone.trim()) {
          setFeedback({ type: 'error', text: 'Enter the M-Pesa number that should receive the event-entry prompt.' });
          return;
        }
        setPayingEventId(event.id);
        setFeedback(null);
        try {
          const payment = await startPaylorPayment({
            purpose: 'event_entry',
            entityId: event.id,
            phone: paymentPhone,
          });
          if (payment.status === 'completed') {
            setFeedback({ type: 'success', text: 'Entry payment confirmed. Your RSVP is now recorded.' });
            await loadEventsAndRsvps();
          } else {
            setWatchingReference(payment.reference);
            setFeedback({ type: 'success', text: 'Payment request is pending. Approve the prompt if it appears; your RSVP is recorded after confirmation.' });
          }
        } catch (error) {
          setFeedback({ type: 'error', text: error.message || 'Could not start the event-entry prompt.' });
        } finally {
          setPayingEventId('');
        }
        return;
      }

      const { data, error } = await supabase
        .from('campus_event_rsvps')
        .insert({ event_id: event.id, user_id: user.id })
        .select('id, event_id, user_id')
        .single();
      if (!error && data) {
        setRsvps((prev) => [...prev, data]);
      } else if (error) {
        setFeedback({ type: 'error', text: error.message || 'Could not RSVP for this event.' });
      }
    }
  }

  async function handleDeleteEvent(eventId) {
    if (!supabase) return;
    const { error } = await supabase.from('campus_events').delete().eq('id', eventId);
    if (!error) {
      setEvents((prev) => prev.filter((ev) => ev.id !== eventId));
      setRsvps((prev) => prev.filter((r) => r.event_id !== eventId));
    } else {
      setFeedback({ type: 'error', text: error.message || 'Could not delete this event.' });
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-white">Campus Events &amp; Hangouts</h2>
          <p className="text-[11px] text-slate-400">
            Events, birthdays, hikes, pool parties &amp; campus football fixtures.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setShowCreateForm((v) => !v);
            setFeedback(null);
          }}
          className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-purple-600 to-pink-500 px-3 py-1.5 text-xs font-semibold text-white shadow hover:opacity-95 transition cursor-pointer shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          {showCreateForm ? 'Close' : 'Host / Post'}
        </button>
      </div>

      {/* Category Filter Pills */}
      <div className="flex flex-wrap gap-1.5">
        {['All', ...CATEGORIES].map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setSelectedCategory(cat)}
            className={`rounded-full px-3 py-1 text-[11px] font-medium border transition cursor-pointer ${
              selectedCategory === cat
                ? 'bg-purple-600/30 border-pink-400 text-white'
                : 'bg-[#070a18] border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            {cat}
          </button>
        ))}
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

      {showCreateForm && (
        <form
          onSubmit={handleCreateEvent}
          className="rounded-xl bg-[#070a18] border border-purple-500/30 p-4 space-y-3 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-slate-300 mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-lg bg-[#0d1126] border border-slate-800 px-3 py-2 text-white focus:border-purple-500 focus:outline-none"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Date &amp; Time</label>
              <input
                type="datetime-local"
                required
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="w-full rounded-lg bg-[#0d1126] border border-slate-800 px-3 py-2 text-white focus:border-purple-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-300 mb-1">Title</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Kutus Trail Hike, Main Ground Derby, Poolside Chill..."
              className="w-full rounded-lg bg-[#0d1126] border border-slate-800 px-3 py-2 text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-slate-300 mb-1">Venue / Spot</label>
              <input
                type="text"
                required
                value={venue}
                onChange={(e) => setVenue(e.target.value)}
                placeholder="e.g., KyU Main Pitch / Kutus"
                className="w-full rounded-lg bg-[#0d1126] border border-slate-800 px-3 py-2 text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">Entry Fee (KES, 0 = Free)</label>
              <input
                type="number"
                min="0"
                step="10"
                value={entryFeeKes}
                onChange={(e) => setEntryFeeKes(e.target.value)}
                className="w-full rounded-lg bg-[#0d1126] border border-slate-800 px-3 py-2 text-white focus:border-purple-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-300 mb-1">Details</label>
            <textarea
              rows={3}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Share meetup time, dress code, what to bring, or kickoff details..."
              className="w-full rounded-lg bg-[#0d1126] border border-slate-800 px-3 py-2 text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-gradient-to-r from-purple-600 to-pink-500 py-2 font-semibold text-white hover:opacity-95 disabled:opacity-50 transition cursor-pointer"
          >
            {submitting ? 'Publishing...' : 'Publish Campus Event'}
          </button>
        </form>
      )}

      {loading ? (
        <p className="py-8 text-center text-xs text-purple-300">Loading campus events...</p>
      ) : filteredEvents.length === 0 ? (
        <div className="rounded-xl bg-[#070a18] border border-slate-800 p-6 text-center space-y-1.5">
          <CalendarDays className="h-6 w-6 text-pink-400 mx-auto" />
          <p className="text-sm font-medium text-white">No upcoming items in this category</p>
          <p className="text-xs text-slate-400">
            Tap &ldquo;Host / Post&rdquo; above to schedule an event, birthday, hike, pool party, or football match.
          </p>
        </div>
      ) : (
        <div className="space-y-3 max-h-[28rem] overflow-y-auto pr-1">
          {filteredEvents.map((ev) => {
            const stats = rsvpMap[ev.id] || { count: 0, going: false };
            const canDelete = isAdmin || (user && ev.creator_id === user.id);
            const badgeStyle =
              CATEGORY_BADGES[ev.category] ||
              'bg-purple-950/80 text-purple-200 border-purple-500/40';

            return (
              <div
                key={ev.id}
                className="rounded-xl bg-[#070a18] border border-slate-800 overflow-hidden space-y-2.5"
              >
                <div className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <span
                        className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${badgeStyle}`}
                      >
                        {ev.category}
                      </span>
                      <h3 className="text-sm font-semibold text-white">{ev.title}</h3>
                    </div>

                    <span className="inline-flex items-center gap-1 rounded-lg bg-[#0d1126] border border-slate-800 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 shrink-0">
                      <Ticket className="h-3 w-3" />
                      {ev.entry_fee_kes > 0 ? `KES ${ev.entry_fee_kes}` : 'Free'}
                    </span>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed">{ev.description}</p>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <CalendarDays className="h-3.5 w-3.5 text-pink-400" />
                      {new Date(ev.event_date).toLocaleString()}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-purple-400" />
                      {ev.venue}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                    <span className="text-[11px] text-slate-400">
                      By {ev.creator?.user_code || 'KyU member'}
                    </span>

                    <div className="flex items-center gap-2">
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDeleteEvent(ev.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-950/30 px-2.5 py-1 text-[11px] text-rose-300 hover:bg-rose-950/60 transition cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" /> Delete
                        </button>
                      )}
                    </div>
                  </div>
                  {ev.entry_fee_kes > 0 && !stats.going && (
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="tel"
                        autoComplete="tel"
                        value={paymentPhone}
                        onChange={(event) => setPaymentPhone(event.target.value)}
                        placeholder="M-Pesa number, e.g. 0712345678"
                        aria-label="M-Pesa number for event-entry prompt"
                        className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#0d1126] px-3 py-2 text-xs text-white placeholder-slate-500"
                      />
                      <button
                        type="button"
                        disabled={Boolean(payingEventId) || Boolean(watchingReference)}
                        onClick={() => handleToggleRsvp(ev)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-purple-600 to-pink-500 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        <Ticket className="h-3.5 w-3.5" />
                        {payingEventId === ev.id ? 'Sending prompt...' : `Pay KES ${ev.entry_fee_kes} & RSVP`}
                      </button>
                    </div>
                  )}
                  {ev.entry_fee_kes === 0 || stats.going ? (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleToggleRsvp(ev)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                          stats.going
                            ? 'bg-emerald-600 text-white'
                            : 'bg-gradient-to-r from-purple-600 to-pink-500 text-white hover:opacity-95'
                        }`}
                      >
                        <Users className="h-3.5 w-3.5" />
                        {stats.going ? 'Cancel RSVP' : 'RSVP'} ({stats.count})
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}