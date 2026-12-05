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
  const [posterUrl, setPosterUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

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
          poster_url,
          created_at,
          creator:profiles!campus_events_creator_id_fkey(full_name, username, user_code)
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
    const { error } = await supabase.from('campus_events').insert({
      creator_id: user.id,
      category,
      title: title.trim(),
      description: description.trim(),
      venue: venue.trim(),
      event_date: new Date(eventDate).toISOString(),
      entry_fee_kes: parsedFee,
      poster_url: posterUrl.trim() || null,
    });
    setSubmitting(false);

    if (error) {
      setFeedback({ type: 'error', text: error.message });
      return;
    }

    setTitle('');
    setDescription('');
    setVenue('');
    setEventDate('');
    setEntryFeeKes('0');
    setPosterUrl('');
    setShowCreateForm(false);
    setFeedback({ type: 'success', text: 'Campus event published!' });
    loadEventsAndRsvps();
  }

  async function handleToggleRsvp(eventId) {
    if (!supabase || !user) return;
    const current = rsvpMap[eventId];

    if (current?.going) {
      const { error } = await supabase
        .from('campus_event_rsvps')
        .delete()
        .eq('event_id', eventId)
        .eq('user_id', user.id);
      if (!error) {
        setRsvps((prev) =>
          prev.filter((r) => !(r.event_id === eventId && r.user_id === user.id))
        );
      }
    } else {
      const { data, error } = await supabase
        .from('campus_event_rsvps')
        .insert({ event_id: eventId, user_id: user.id })
        .select('id, event_id, user_id')
        .single();
      if (!error && data) {
        setRsvps((prev) => [...prev, data]);
      }
    }
  }

  async function handleDeleteEvent(eventId) {
    if (!supabase) return;
    const { error } = await supabase.from('campus_events').delete().eq('id', eventId);
    if (!error) {
      setEvents((prev) => prev.filter((ev) => ev.id !== eventId));
      setRsvps((prev) => prev.filter((r) => r.event_id !== eventId));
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
            <label className="block text-slate-300 mb-1">Poster Image URL (Optional)</label>
            <input
              type="url"
              value={posterUrl}
              onChange={(e) => setPosterUrl(e.target.value)}
              placeholder="https://..."
              className="w-full rounded-lg bg-[#0d1126] border border-slate-800 px-3 py-2 text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
            />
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
                {ev.poster_url && (
                  <img
                    src={ev.poster_url}
                    alt={ev.title}
                    className="h-36 w-full object-cover border-b border-slate-800"
                  />
                )}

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
                      By {ev.creator?.full_name || 'KyU Student'}
                      {ev.creator?.user_code ? ` (${ev.creator.user_code})` : ''}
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

                      <button
                        type="button"
                        onClick={() => handleToggleRsvp(ev.id)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                          stats.going
                            ? 'bg-emerald-600 text-white'
                            : 'bg-gradient-to-r from-purple-600 to-pink-500 text-white hover:opacity-95'
                        }`}
                      >
                        <Users className="h-3.5 w-3.5" />
                        {stats.going ? 'Going' : 'RSVP'} ({stats.count})
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}