import Linkify from './Linkify';
import { useEffect, useState, useCallback, useMemo } from 'react';
import {
  CalendarDays,
  MapPin,
  Plus,
  Users,
  Trash2,
  Ticket,
  MessageCircle,
  ShieldCheck,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import Toast from './Toast';
import PayBox from './PayBox';
import { useFees } from '../lib/fees';
import OrderList from './OrderList';
import { isShownOrder } from '../lib/orders';
import Loading from './Loading';
import LoadError from './LoadError';
import { useAuth } from '../context/AuthContext';
import { CONTACT_SHARING_NOTICE, validateUserText } from '../lib/contactSafety';
import { fee, money } from '../lib/ui';

const CATEGORIES = ['Event', 'Birthday', 'Hike', 'Pool Party', 'Football Match', 'Ticket Sale'];

const CATEGORY_BADGES = {
  Event: 'bg-purple-950/80 text-purple-200 border-purple-500/40',
  Birthday: 'bg-pink-950/80 text-pink-200 border-pink-500/40',
  Hike: 'bg-emerald-950/80 text-emerald-200 border-emerald-500/40',
  'Pool Party': 'bg-cyan-950/80 text-cyan-200 border-cyan-500/40',
  'Football Match': 'bg-amber-950/80 text-amber-200 border-amber-500/40',
  'Ticket Sale': 'bg-sky-950/80 text-sky-200 border-sky-500/40',
};

export default function CampusEventsHub({ onMessageMember, onOpenProfile }) {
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
  const [ticketsTotal, setTicketsTotal] = useState('50');
  const [orders, setOrders] = useState([]);
  const [taken, setTaken] = useState({});
  const [loadError, setLoadError] = useState('');
  const [buyingId, setBuyingId] = useState('');

  const isAdmin = profile?.role === 'admin';
  const fees = useFees();

  const loadEventsAndRsvps = useCallback(async () => {
    const [eventsRes, rsvpsRes, reservationRes, orderRes] = await Promise.all([
      supabase
        .from('campus_events')
        .select(
          `id, creator_id, category, title, description, venue, event_date, entry_fee_kes,
          tickets_total, tickets_listed, listing_fee_paid, listing_fee_pct, created_at,
          creator:profiles!campus_events_creator_id_fkey(user_code, full_name)`
        )
        .order('event_date', { ascending: true }),
      supabase.from('campus_event_rsvps').select('id, event_id, user_id'),
      supabase.rpc('get_reservations'),
      supabase.from('orders').select('*').eq('kind', 'ticket').order('created_at', { ascending: false }).limit(20),
    ]);

    const failed = eventsRes.error || rsvpsRes.error || reservationRes.error || orderRes.error;
    setLoadError(failed ? failed.message || 'Could not load campus events.' : '');
    if (!failed) {
      setEvents(eventsRes.data || []);
      setRsvps(rsvpsRes.data || []);
      setTaken(Object.fromEntries(
        (reservationRes.data || []).filter((row) => row.event_id).map((row) => [row.event_id, Number(row.taken)])
      ));
      setOrders((orderRes.data || []).filter(isShownOrder));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    Promise.resolve().then(loadEventsAndRsvps);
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
    const isTicketSale = category === 'Ticket Sale';
    if (isTicketSale && parsedFee <= 0) {
      setFeedback({ type: 'error', text: 'Enter the price of one ticket.' });
      return;
    }

    if (title.trim().length < 3 || venue.trim().length < 2 || description.trim().length < 5) {
      setFeedback({ type: 'error', text: 'Use at least 3 characters for the title, 2 for the venue and 5 for the details.' });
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
        ...(isTicketSale ? { tickets_total: Math.max(1, parseInt(ticketsTotal, 10) || 1) } : {}),
      });
      if (error) throw error;

      setTitle('');
      setDescription('');
      setVenue('');
      setEventDate('');
      setEntryFeeKes('0');
      setShowCreateForm(false);
      setSelectedCategory('All');
      if (isTicketSale) window.scrollTo({ top: 0, behavior: 'smooth' });
      setFeedback({
        type: 'success',
        text: isTicketSale ? 'Saved. Now pay the listing fee to publish your tickets.' : 'Campus event published!',
      });
      await loadEventsAndRsvps();
    } catch (error) {
      setFeedback({ type: 'error', text: error.message || 'Could not publish this event.' });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleRsvp(event) {
    if (!user) return;
    const before = rsvps;
    const going = rsvpMap[event.id]?.going;
    // Show the change at once and undo it if the server refuses.
    setRsvps(going
      ? before.filter((r) => !(r.event_id === event.id && r.user_id === user.id))
      : [...before, { id: `pending-${event.id}`, event_id: event.id, user_id: user.id }]);
    const { error } = going
      ? await supabase.from('campus_event_rsvps').delete().eq('event_id', event.id).eq('user_id', user.id)
      : await supabase.from('campus_event_rsvps').insert({ event_id: event.id, user_id: user.id });
    if (error) {
      setRsvps(before);
      setFeedback({ type: 'error', text: error.message || 'Could not update your RSVP.' });
    }
  }

  function messagePublisher(event) {
    if (!event.creator?.user_code) {
      setFeedback({ type: 'error', text: 'This publisher cannot be contacted right now.' });
      return;
    }
    onMessageMember?.(
      event.creator.user_code,
      event.category === 'Ticket Sale'
        ? `Hi, I'd like a ticket for "${event.title}" at ${money(event.entry_fee_kes)} listed on KYU CONNECT. Is one still available?`
        : `Hi, I'm asking about "${event.title}" posted on KYU CONNECT.`
    );
  }

  async function markSold(event) {
    if (!window.confirm(`Record one ticket for "${event.title}" as sold outside the app?`)) return;
    const { error } = await supabase.rpc('mark_ticket_sold', { p_event_id: event.id });
    if (error) setFeedback({ type: 'error', text: error.message });
    await loadEventsAndRsvps();
  }

  // Ticket posts of mine that are saved but not yet published.
  const unpublished = events.filter((ev) => ev.category === 'Ticket Sale' && !ev.listing_fee_paid
    && user && ev.creator_id === user.id && new Date(ev.event_date) > new Date());

  async function buyThroughAdmin(event) {
    setBuyingId(event.id);
    setFeedback(null); let error; try { ({ error } = await supabase.rpc('create_order', { p_kind: 'ticket', p_target: event.id })); } catch (e) { error = e; } if (!error) setFeedback({ type: 'success', text: 'Ticket reserved through admin. Check your orders below for next steps.' });
    setBuyingId('');
    if (error) setFeedback({ type: 'error', text: error.message });
    await loadEventsAndRsvps();
    if (!error) window.scrollTo({ top: 0, behavior: 'smooth' });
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

      <Toast message={feedback?.text} type={feedback?.type} onClose={() => setFeedback(null)} />

      <LoadError message={loadError} onRetry={loadEventsAndRsvps} />
      <OrderList
        orders={orders}
        userId={user?.id}
        onChange={loadEventsAndRsvps}
        onError={(text) => setFeedback({ type: 'error', text })}
      />

      {unpublished.map((ev) => (
        <div key={ev.id} className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-950/20 p-3 text-xs">
          <p className="font-semibold text-amber-100">Pay to publish: {ev.title}</p>
          <p className="text-slate-300">Nobody else can see these tickets until the {ev.listing_fee_pct || 5}% listing fee is paid.</p>
          <PayBox purpose="ticket_listing" entityId={ev.id} amount={fee(ev.entry_fee_kes, (ev.listing_fee_pct || 5) / 100)} onPaid={loadEventsAndRsvps} />
          <button type="button" onClick={() => handleDeleteEvent(ev.id)} className="text-rose-300 underline">Delete this draft</button>
        </div>
      ))}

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
              minLength={3}
              maxLength={120}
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
                minLength={2}
                maxLength={120}
                value={venue}
                onChange={(e) => setVenue(e.target.value)}
                placeholder="e.g., KyU Main Pitch / Kutus"
                className="w-full rounded-lg bg-[#0d1126] border border-slate-800 px-3 py-2 text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">{category === 'Ticket Sale' ? 'Price per ticket (KES)' : 'Entry fee (KES, 0 = free)'}</label>
              <input
                type="number"
                min="0"
                step="1"
                value={entryFeeKes}
                onChange={(e) => setEntryFeeKes(e.target.value)}
                className="w-full rounded-lg bg-[#0d1126] border border-slate-800 px-3 py-2 text-white focus:border-purple-500 focus:outline-none"
              />
            </div>
          </div>

          {category === 'Ticket Sale' ? (
            <div className="space-y-2 rounded-lg border border-sky-500/30 bg-sky-950/20 p-3">
              <label className="block text-slate-300">
                Number of tickets
                <input
                  type="number"
                  min="1"
                  max="10000"
                  required
                  value={ticketsTotal}
                  onChange={(e) => setTicketsTotal(e.target.value)}
                  className="mt-1 w-full rounded-lg bg-[#0d1126] border border-slate-800 px-3 py-2 text-white focus:border-purple-500 focus:outline-none"
                />
              </label>
              <p className="text-sky-200">
                Before the post goes live you pay a listing fee of {fees.ticket_listing_pct}% of one ticket: {money(fee(entryFeeKes, fees.ticket_listing_pct / 100))}.
              </p>
            </div>
          ) : (
            <p className="text-slate-400">Entry fees are paid at the venue. No money is collected in the app.</p>
          )}

          <div>
            <label className="block text-slate-300 mb-1">Details</label>
            <textarea
              rows={3}
              required
              minLength={5}
              maxLength={600}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Share meetup time, dress code, what to bring, or kickoff details..."
              className="w-full rounded-lg bg-[#0d1126] border border-slate-800 px-3 py-2 text-white placeholder-slate-500 focus:border-purple-500 focus:outline-none"
            />
            <p className="mt-1 text-right text-[11px] text-slate-500">{description.length}/600 (minimum 5)</p>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-gradient-to-r from-purple-600 to-pink-500 py-2 font-semibold text-white hover:opacity-95 disabled:opacity-50 transition cursor-pointer"
          >
            {submitting ? 'Publishing...' : category === 'Ticket Sale' ? 'Save and pay listing fee' : 'Publish Campus Event'}
          </button>
        </form>
      )}

      {loading ? (
        <Loading label="Loading campus events" />
      ) : filteredEvents.length === 0 ? (
        <div className="rounded-xl bg-[#070a18] border border-slate-800 p-6 text-center space-y-1.5">
          <CalendarDays className="h-6 w-6 text-pink-400 mx-auto" />
          <p className="text-sm font-medium text-white">No upcoming items in this category</p>
          <p className="text-xs text-slate-400">
            Tap &ldquo;Host / Post&rdquo; above to schedule an event, birthday, hike, pool party, or football match.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredEvents.map((ev) => {
            const stats = rsvpMap[ev.id] || { count: 0, going: false };
            const canDelete = isAdmin || (user && ev.creator_id === user.id);
            const badgeStyle =
              CATEGORY_BADGES[ev.category] ||
              'bg-purple-950/80 text-purple-200 border-purple-500/40';

            const isTicket = ev.category === 'Ticket Sale';
            const isOwner = user && ev.creator_id === user.id;
            const left = Math.max(0, (ev.tickets_total || 0) - (taken[ev.id] || 0));
            const past = new Date(ev.event_date) <= new Date();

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
                      {ev.entry_fee_kes > 0 ? `${money(ev.entry_fee_kes)}${isTicket ? ' / ticket' : ' entry'}` : 'Free'}
                    </span>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed"><Linkify text={ev.description} /></p>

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
                    <span className="flex min-w-0 flex-wrap items-center gap-2 text-[11px] text-slate-400">
                      <span>
                        By{' '}
                        <button type="button" onClick={() => onOpenProfile?.(ev.creator?.user_code)} disabled={!ev.creator?.user_code} className="font-semibold text-purple-200 underline">
                          {ev.creator?.full_name || ev.creator?.user_code || 'KyU member'}
                        </button>
                      </span>
                      {!isOwner && (
                        <button type="button" onClick={() => messagePublisher(ev)} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-700 px-2.5 text-slate-200">
                          <MessageCircle className="h-3.5 w-3.5" /> Message
                        </button>
                      )}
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
                  {isTicket ? (
                    <div className="space-y-2">
                      <p className="text-[11px] text-sky-200">{left > 0 ? `${left} of ${ev.tickets_listed ?? ev.tickets_total} tickets left` : 'Sold out'}</p>
                      {isOwner && ev.listing_fee_paid && left > 0 && (
                        <button type="button" onClick={() => markSold(ev)} className="min-h-9 rounded-lg border border-slate-700 px-3 text-xs font-semibold text-slate-200">
                          I sold 1 ticket directly
                        </button>
                      )}
                      {!isOwner && ev.listing_fee_paid && !past && left > 0 && (
                        <button
                          type="button"
                          disabled={buyingId === ev.id}
                          onClick={() => buyThroughAdmin(ev)}
                          className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white disabled:opacity-50"
                        >
                          <ShieldCheck className="h-4 w-4" />
                          {buyingId === ev.id ? 'Reserving...' : 'Buy safely'} · {money(ev.entry_fee_kes + fee(ev.entry_fee_kes, fees.ticket_buyer_pct / 100))}
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-amber-200">
                        {ev.entry_fee_kes > 0 ? 'Carry the entry fee with you. Do not pay in the app.' : ''}
                      </span>
                      <button
                        type="button"
                        aria-pressed={stats.going}
                        onClick={() => handleToggleRsvp(ev)}
                        className={`ml-auto inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition cursor-pointer ${
                          stats.going
                            ? 'bg-emerald-600 text-white'
                            : 'bg-gradient-to-r from-purple-600 to-pink-500 text-white hover:opacity-95'
                        }`}
                      >
                        <Users className="h-3.5 w-3.5" />
                        {stats.going ? 'Cancel RSVP' : 'RSVP'} ({stats.count})
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
