import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, ImagePlus, MapPin, PackageCheck, Plus, Search, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { CONTACT_SHARING_NOTICE, detectContactSharing } from '../lib/contactSafety';

const COLLECTION_LABELS = {
  not_requested: 'No Admin collection requested',
  requested: 'Waiting for Admin',
  admin_confirmed: 'Admin confirmed collection',
  collected: 'Collection completed',
};

function Feedback({ feedback }) {
  if (!feedback) return null;
  return (
    <p
      role={feedback.type === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
        feedback.type === 'success'
          ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
          : 'border-rose-500/40 bg-rose-950/30 text-rose-200'
      }`}
    >
      {feedback.type === 'success'
        ? <CheckCircle2 className="h-4 w-4 shrink-0" />
        : <AlertCircle className="h-4 w-4 shrink-0" />}
      {feedback.text}
    </p>
  );
}

export default function LostAndFoundHub() {
  const { user } = useAuth();
  const [sector, setSector] = useState('lost');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [location, setLocation] = useState('');
  const [details, setDetails] = useState('');
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [busyItem, setBusyItem] = useState('');
  const [feedback, setFeedback] = useState(null);

  useEffect(() => () => {
    if (imagePreview) URL.revokeObjectURL(imagePreview);
  }, [imagePreview]);

  function chooseImage(event) {
    const file = event.target.files?.[0] || null;
    event.target.value = '';
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    if (file && !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setImageFile(null);
      setImagePreview('');
      setFeedback({ type: 'error', text: 'Choose a JPEG, PNG, or WebP item photo.' });
      return;
    }
    if (file && file.size > 5 * 1024 * 1024) {
      setImageFile(null);
      setImagePreview('');
      setFeedback({ type: 'error', text: 'Item photos must be 5 MB or smaller.' });
      return;
    }
    setImageFile(file);
    setImagePreview(file ? URL.createObjectURL(file) : '');
    setFeedback(null);
  }

  const loadItems = useCallback(async () => {
    if (!supabase) {
      setFeedback({ type: 'error', text: 'Lost & Found is unavailable because Supabase is not configured.' });
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data, error } = await supabase
      .from('lost_found_items')
      .select('id, sector, title, location, details, image_url, collection_status, created_at')
      .eq('sector', sector)
      .order('created_at', { ascending: false });
    if (error) {
      setFeedback({ type: 'error', text: error.message || 'Could not load Lost & Found posts.' });
      setItems([]);
    } else {
      setItems(data || []);
    }
    setLoading(false);
  }, [sector]);

  useEffect(() => {
    Promise.resolve().then(loadItems);
  }, [loadItems]);

  async function handleSubmit(event) {
    event.preventDefault();
    if (!supabase || !user) {
      setFeedback({ type: 'error', text: 'Sign in to post a Lost & Found notice.' });
      return;
    }

    const cleanTitle = title.trim();
    const cleanLocation = location.trim();
    const cleanDetails = details.trim();
    if (detectContactSharing(`${cleanTitle}\n${cleanLocation}\n${cleanDetails}`)) {
      setFeedback({ type: 'error', text: CONTACT_SHARING_NOTICE });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    let uploadedImagePath = '';
    try {
      let imageUrl = null;
      if (imageFile) {
        const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[imageFile.type];
        const uniqueId = globalThis.crypto?.randomUUID?.();
        if (!uniqueId) throw new Error('This browser cannot securely prepare an item photo upload.');
        uploadedImagePath = `${user.id}/${uniqueId}.${extension}`;
        const { error: uploadError } = await supabase.storage
          .from('lost-found-images')
          .upload(uploadedImagePath, imageFile, {
            contentType: imageFile.type,
            cacheControl: '3600',
            upsert: false,
          });
        if (uploadError) {
          if (/row-level security/i.test(uploadError.message || '')) {
            throw new Error('Lost & Found photo storage is not configured. Run supabase/member_features_repair.sql in Supabase.');
          }
          throw uploadError;
        }
        imageUrl = supabase.storage.from('lost-found-images').getPublicUrl(uploadedImagePath).data.publicUrl;
      }

      const { error } = await supabase.from('lost_found_items').insert({
        created_by: user.id,
        sector,
        title: cleanTitle,
        location: cleanLocation,
        details: cleanDetails,
        image_url: imageUrl,
      });
      if (error) throw error;

      uploadedImagePath = '';
      setTitle('');
      setLocation('');
      setDetails('');
      setImageFile(null);
      setImagePreview('');
      setShowForm(false);
      setFeedback({ type: 'success', text: `${sector === 'lost' ? 'Lost' : 'Found'} notice posted.` });
      await loadItems();
    } catch (error) {
      if (uploadedImagePath) {
        try {
          const { error: cleanupError } = await supabase.storage
            .from('lost-found-images')
            .remove([uploadedImagePath]);
          if (cleanupError) console.error('Unable to remove the unlisted Lost & Found photo:', cleanupError);
        } catch (cleanupError) {
          console.error('Unable to remove the unlisted Lost & Found photo:', cleanupError);
        }
      }
      setFeedback({ type: 'error', text: error.message || 'Could not post this notice.' });
    } finally {
      setSubmitting(false);
    }
  }

  async function requestCollection(itemId) {
    if (!supabase || !user || busyItem) return;
    setBusyItem(itemId);
    setFeedback(null);
    try {
      const { error } = await supabase.rpc('request_lost_found_collection', {
        p_item_id: itemId,
      });
      if (error) throw error;
      setFeedback({ type: 'success', text: 'Your request is now in the Admin collection queue.' });
      await loadItems();
    } catch (error) {
      setFeedback({ type: 'error', text: error.message || 'Could not request Admin collection.' });
    } finally {
      setBusyItem('');
    }
  }

  return (
    <section className="mx-auto max-w-4xl space-y-4 text-sm">
      <header className="rounded-2xl border border-slate-800 bg-[#070a18] p-5">
        <div className="flex items-center gap-2 text-white">
          <Search className="h-5 w-5 text-amber-300" />
          <h1 className="text-lg font-bold">Lost &amp; Found</h1>
        </div>
        <p className="mt-2 text-xs text-slate-400">
          Post a lost or found item with its location. Admin coordinates and confirms collections;
          do not include personal contact details.
        </p>
      </header>

      <Feedback feedback={feedback} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-800 bg-[#070a18] p-1">
          {['lost', 'found'].map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={sector === value}
              onClick={() => {
                setSector(value);
                setFeedback(null);
              }}
              className={`rounded-lg px-4 py-2 text-xs font-semibold capitalize ${
                sector === value ? 'bg-amber-500/20 text-amber-200' : 'text-slate-400 hover:text-white'
              }`}
            >
              {value}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setShowForm((open) => !open)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-500"
        >
          <Plus className="h-4 w-4" />
          Post {sector === 'lost' ? 'Lost' : 'Found'} Item
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleSubmit} className="space-y-3 rounded-2xl border border-slate-800 bg-[#070a18] p-4">
          <h2 className="text-sm font-semibold text-white">Create a {sector} notice</h2>
          <label className="block text-xs text-slate-300">
            Item title
            <input
              required
              minLength={2}
              maxLength={120}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={sector === 'lost' ? 'e.g. Black water bottle' : 'e.g. Student ID card'}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0d1126] px-3 py-2 text-xs text-white"
            />
          </label>
          <label className="block text-xs text-slate-300">
            Location
            <input
              required
              minLength={2}
              maxLength={160}
              value={location}
              onChange={(event) => setLocation(event.target.value)}
              placeholder="Where was it lost or found?"
              className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0d1126] px-3 py-2 text-xs text-white"
            />
          </label>
          <label className="block text-xs text-slate-300">
            Details <span className="text-slate-500">(optional)</span>
            <textarea
              rows={3}
              maxLength={1200}
              value={details}
              onChange={(event) => setDetails(event.target.value)}
              placeholder="Add identifying details that help match the item. Do not share contact information."
              className="mt-1 w-full resize-y rounded-lg border border-slate-700 bg-[#0d1126] px-3 py-2 text-xs text-white"
            />
          </label>
          <label className="block cursor-pointer rounded-lg border border-dashed border-slate-700 bg-[#0d1126] p-3 text-xs text-slate-300 hover:border-amber-500/50">
            <span className="inline-flex items-center gap-2">
              <ImagePlus className="h-4 w-4 text-amber-300" />
              {imageFile ? imageFile.name : 'Add an item photo (JPEG, PNG, or WebP, max 5 MB)'}
            </span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              disabled={submitting}
              onChange={chooseImage}
            />
          </label>
          {imagePreview && (
            <img src={imagePreview} alt="Lost and found item preview" className="max-h-56 rounded-lg object-contain" />
          )}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              {submitting ? 'Posting...' : 'Publish Notice'}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-300"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="py-8 text-center text-xs text-slate-400">Loading {sector} items...</p>
      ) : items.length === 0 ? (
        <p className="rounded-xl border border-slate-800 bg-[#070a18] p-6 text-center text-xs text-slate-400">
          No {sector} items posted yet.
        </p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {items.map((item) => (
            <article key={item.id} className="space-y-3 rounded-xl border border-slate-800 bg-[#070a18] p-4">
              {item.image_url && (
                <img
                  src={item.image_url}
                  alt={item.title}
                  className="max-h-64 w-full rounded-lg bg-[#0d1126] object-contain"
                  loading="lazy"
                />
              )}
              <div className="flex items-start justify-between gap-3">
                <h2 className="font-semibold text-white">{item.title}</h2>
                <span className="rounded-full border border-amber-500/30 bg-amber-950/40 px-2.5 py-1 text-[10px] capitalize text-amber-200">
                  {item.sector}
                </span>
              </div>
              <p className="flex items-center gap-1.5 text-xs text-slate-300">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                {item.location}
              </p>
              {item.details && (
                <p className="whitespace-pre-wrap break-words text-xs text-slate-400">{item.details}</p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3">
                <span className="text-[11px] text-slate-400">
                  Admin collection: {COLLECTION_LABELS[item.collection_status] || item.collection_status}
                </span>
                {item.collection_status === 'not_requested' && (
                  <button
                    type="button"
                    disabled={Boolean(busyItem)}
                    onClick={() => requestCollection(item.id)}
                    className="rounded-lg border border-amber-500/40 px-3 py-1.5 text-[11px] font-semibold text-amber-200 disabled:opacity-50"
                  >
                    {busyItem === item.id ? 'Requesting...' : 'Request Admin Collection'}
                  </button>
                )}
              </div>
              <p className="text-[10px] text-slate-500">
                Posted {new Date(item.created_at).toLocaleString()}
              </p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export function LostAndFoundAdminQueue() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyItem, setBusyItem] = useState('');
  const [feedback, setFeedback] = useState(null);

  const loadQueue = useCallback(async () => {
    if (!supabase || !isAdmin) {
      setLoading(false);
      return;
    }
    const { data, error } = await supabase.rpc('admin_list_lost_found_collection_requests');
    if (error) {
      setFeedback({ type: 'error', text: error.message || 'Could not load collection requests.' });
      setItems([]);
    } else {
      setItems(data || []);
    }
    setLoading(false);
  }, [isAdmin]);

  useEffect(() => {
    Promise.resolve().then(loadQueue);
  }, [loadQueue]);

  async function updateCollection(item, nextStatus) {
    if (!supabase || !isAdmin || busyItem) return;
    setBusyItem(item.item_id);
    setFeedback(null);
    try {
      const { error } = await supabase.rpc('admin_update_lost_found_collection', {
        p_item_id: item.item_id,
        p_status: nextStatus,
      });
      if (error) throw error;
      setFeedback({ type: 'success', text: 'Collection status updated.' });
      await loadQueue();
    } catch (error) {
      setFeedback({ type: 'error', text: error.message || 'Could not update collection status.' });
    } finally {
      setBusyItem('');
    }
  }

  if (!isAdmin) return null;
  return (
    <section className="space-y-3 rounded-2xl border border-slate-800 bg-[#070a18] p-5">
      <div className="flex items-center gap-2">
        <PackageCheck className="h-4 w-4 text-amber-300" />
        <h2 className="text-sm font-semibold text-white">Lost &amp; Found Collection Queue</h2>
      </div>
      <Feedback feedback={feedback} />
      {loading ? (
        <p className="text-xs text-slate-400">Loading collection requests...</p>
      ) : items.length === 0 ? (
        <p className="text-xs text-slate-400">No Admin collection requests are waiting.</p>
      ) : (
        <div className="space-y-2">
          {items.map((item) => (
            <article key={item.item_id} className="space-y-2 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-white">{item.title} · {item.sector}</p>
                <span className="text-[10px] text-amber-200">
                  {COLLECTION_LABELS[item.collection_status]}
                </span>
              </div>
              <p className="text-xs text-slate-300"><MapPin className="mr-1 inline h-3.5 w-3.5" />{item.location}</p>
              <p className="text-[11px] text-slate-400">
                Collection requested by {item.requester_user_code || 'KYU member'}
              </p>
              {item.details && <p className="whitespace-pre-wrap text-xs text-slate-400">{item.details}</p>}
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={Boolean(busyItem)}
                  onClick={() => updateCollection(
                    item,
                    item.collection_status === 'requested' ? 'admin_confirmed' : 'collected'
                  )}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {busyItem === item.item_id
                    ? 'Updating...'
                    : item.collection_status === 'requested'
                      ? 'Confirm with member'
                      : 'Mark collected'}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
