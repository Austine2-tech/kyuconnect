import Linkify from './Linkify';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Heart, ImagePlus, MessageCircle, Plus, ShieldCheck, ShoppingBag, Trash2, UserRound, X } from 'lucide-react';
import { uploadToImageKit, ikImage } from '../lib/imagekit';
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
import { CARD, DANGER, INPUT, PRIMARY, SECONDARY, SUCCESS, fee, money } from '../lib/ui';

const FILTERS = [['all', 'For sale'], ['in_escrow', 'In escrow'], ['sold', 'Sold'], ['mine', 'My items']];

export default function CampusMarketplaceHub({ onMessageMember }) {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const fees = useFees();

  const [items, setItems] = useState([]);
  const [interests, setInterests] = useState([]);
  const [sellers, setSellers] = useState({});
  const [reserved, setReserved] = useState(new Set());
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
    const [successMsg, setSuccessMsg] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [soldPromptId, setSoldPromptId] = useState('');
  const [busyId, setBusyId] = useState('');

  const [showForm, setShowForm] = useState(false);
  const [itemName, setItemName] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [caption, setCaption] = useState('');
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const numericPrice = useMemo(() => {
    const p = parseFloat(sellingPrice);
    return Number.isFinite(p) && p > 0 ? p : 0;
  }, [sellingPrice]);

  const previewListingFee = fee(numericPrice, fees.item_listing_pct / 100);

  const loadMarketplace = useCallback(async () => {
    setLoadError('');
    try {
      await supabase.rpc('purge_sold_items');
      const [itemsResult, interestResult, reservationResult, orderResult] = await Promise.all([
        supabase
          .from('marketplace_items')
          .select('id, seller_id, item_name, caption, image_url, selling_price, seller_escrow_fee_paid, is_approved, status, sold_at, listing_fee_pct, created_at')
          .order('created_at', { ascending: false }),
        supabase.from('marketplace_interests').select('id, item_id, buyer_id'),
        supabase.rpc('get_reservations'),
        supabase.from('orders').select('*').eq('kind', 'item').order('created_at', { ascending: false }).limit(20),
      ]);
      const failed = itemsResult.error || interestResult.error || reservationResult.error || orderResult.error;
      if (failed) throw failed;

      const list = itemsResult.data || [];
      const ids = [...new Set(list.map((item) => item.seller_id))];
      if (ids.length) {
        const { data } = await supabase.from('profiles').select('id, full_name, user_code').in('id', ids);
        setSellers(Object.fromEntries((data || []).map((person) => [person.id, person])));
      }
      setItems(list);
      setInterests(interestResult.data || []);
      setReserved(new Set((reservationResult.data || []).map((row) => row.item_id).filter(Boolean)));
      setOrders((orderResult.data || []).filter(isShownOrder));
    } catch (err) {
      setLoadError(err.message || 'Failed to load marketplace items.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    Promise.resolve().then(loadMarketplace);
  }, [loadMarketplace]);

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
      setErrorMsg('Choose a JPEG, PNG, or WebP item photo.');
      return;
    }
    if (file && file.size > 5 * 1024 * 1024) {
      setImageFile(null);
      setImagePreview('');
      setErrorMsg('Item photos must be 5 MB or smaller.');
      return;
    }
    setImageFile(file);
    setImagePreview(file ? URL.createObjectURL(file) : '');
    setErrorMsg('');
  }

  const interestsByItem = useMemo(() => {
    const map = {};
    for (const row of interests) {
      if (!map[row.item_id]) map[row.item_id] = [];
      map[row.item_id].push(row);
    }
    return map;
  }, [interests]);

  async function handleCreateItem(e) {
    e.preventDefault();
    if (!user) {
      setErrorMsg('Please sign in to post an item.');
      return;
    }
    if (!itemName.trim() || numericPrice <= 0) {
      setErrorMsg('Provide item name and a valid selling price.');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    let uploadedImagePath = '';
    try {
      const validation = await validateUserText(
        supabase,
        'marketplace',
        `${itemName.trim()}\n${caption.trim()}`
      );
      if (!validation.allowed) {
        setErrorMsg(CONTACT_SHARING_NOTICE);
        return;
      }

      let imageUrl = null;
      if (imageFile) {
        const ikUploaded = await uploadToImageKit(imageFile, 'marketplace');
        if (ikUploaded) {
          imageUrl = ikUploaded;
        } else {
        const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[imageFile.type];
        const uniqueId = globalThis.crypto?.randomUUID?.();
        if (!uniqueId) throw new Error('This browser cannot securely prepare an item photo upload.');
        uploadedImagePath = `${user.id}/${uniqueId}.${extension}`;
        const { error: uploadError } = await supabase.storage
          .from('marketplace-images')
          .upload(uploadedImagePath, imageFile, {
            contentType: imageFile.type,
            cacheControl: '3600',
            upsert: false,
          });
        if (uploadError) {
          if (/row-level security/i.test(uploadError.message || '')) {
            throw new Error('Marketplace photo storage is not configured. Run supabase/member_features_repair.sql in Supabase.');
          }
          throw uploadError;
        }
        imageUrl = supabase.storage.from('marketplace-images').getPublicUrl(uploadedImagePath).data.publicUrl;
        }
      }

      const { error } = await supabase.from('marketplace_items').insert({
        seller_id: user.id,
        item_name: itemName.trim(),
        selling_price: numericPrice,
        image_url: imageUrl,
        caption: caption.trim(),
        status: 'available',
      });
      if (error) throw error;

      uploadedImagePath = '';
      setItemName('');
      setSellingPrice('');
      setCaption('');
      setImageFile(null);
      setImagePreview('');
      setShowForm(false);
      setStatusFilter('mine');
      await loadMarketplace();
    } catch (err) {
      if (uploadedImagePath) {
        try {
          const { error: cleanupError } = await supabase.storage
            .from('marketplace-images')
            .remove([uploadedImagePath]);
          if (cleanupError) console.error('Unable to remove the unlisted marketplace photo:', cleanupError);
        } catch (cleanupError) {
          console.error('Unable to remove the unlisted marketplace photo:', cleanupError);
        }
      }
      setErrorMsg(err.message || 'Could not post item.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleInterest(item) {
    const existing = (interestsByItem[item.id] || []).find((row) => row.buyer_id === user.id);
    // Show the change at once and undo it if the server refuses.
    const before = interests;
    setInterests(existing
      ? interests.filter((row) => row.id !== existing.id)
      : [...interests, { id: `pending-${item.id}`, item_id: item.id, buyer_id: user.id }]);
    const { error } = existing
      ? await supabase.from('marketplace_interests').delete().eq('id', existing.id)
      : await supabase.from('marketplace_interests').insert({ item_id: item.id, buyer_id: user.id });
    if (error) {
      setInterests(before);
      setErrorMsg(error.message || 'Failed to update interest.');
      return;
    }
    await loadMarketplace();
  }

  function handleContactSeller(item) {
    const code = sellers[item.seller_id]?.user_code;
    if (!code) {
      setErrorMsg('This seller cannot be contacted right now.');
      return;
    }
    onMessageMember?.(code, `Hi, I'm interested in your "${item.item_name}" listed at ${money(item.selling_price)} on KYU CONNECT Marketplace. Is it still available?`);
  }

  async function handleBuyThroughAdmin(item) {
    setBusyId(item.id);
    setErrorMsg(''); setSuccessMsg(''); let error; try { ({ error } = await supabase.rpc('create_order', { p_kind: 'item', p_target: item.id })); } catch (e) { error = e; } if (!error) setSuccessMsg('Reserved through admin. Check your orders below for next steps.');
    setBusyId('');
    if (error) setErrorMsg(error.message);
    await loadMarketplace();
    if (!error) window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleMarkSold(item, remove) {
    setBusyId(item.id);
    const { error } = await supabase.rpc('mark_item_sold', { p_item_id: item.id, p_remove: remove });
    setBusyId('');
    setSoldPromptId('');
    if (error) setErrorMsg(error.message);
    await loadMarketplace();
  }

  async function handleDeleteItem(item) {
    if (!window.confirm(`Remove "${item.item_name}" from the Marketplace?`)) return;
    const { error } = await supabase.from('marketplace_items').delete().eq('id', item.id);
    if (error) setErrorMsg(error.message || 'Failed to delete item.');
    await loadMarketplace();
  }

  const visibleItems = useMemo(() => {
    if (statusFilter === 'mine') return items.filter((i) => i.seller_id === user?.id);
    if (statusFilter === 'all') return items.filter((i) => i.status === 'available');
    return items.filter((i) => i.status === statusFilter);
  }, [items, statusFilter, user]);

  return (
    <div className="space-y-4 text-slate-100">
      <div className={`${CARD} flex flex-wrap items-center justify-between gap-3 p-4`}>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ShoppingBag className="h-5 w-5 text-emerald-400" />
            <h2 className="text-lg font-bold tracking-tight">KYU Marketplace</h2>
          </div>
          <p className="mt-1 text-xs text-slate-400">Message the seller, or pay safely through the admin. Posting costs {fees.item_listing_pct}% of the price.</p>
        </div>
        <button type="button" onClick={() => setShowForm((v) => !v)} className={PRIMARY}>
          {showForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          {showForm ? 'Close' : 'Sell an item'}
        </button>
      </div>

      <Toast message={errorMsg} type="error" onClose={() => setErrorMsg('')} /><Toast message={successMsg} type="success" onClose={() => setSuccessMsg('')} />
      <LoadError message={loadError} onRetry={loadMarketplace} />
      <OrderList orders={orders} userId={user?.id} onChange={loadMarketplace} onError={setErrorMsg} />

      {showForm && (
        <form
          onSubmit={handleCreateItem}
          className="space-y-3 rounded-2xl border border-slate-800 bg-[#0c1024] p-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Item Name</label>
              <input
                type="text"
                required
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                placeholder="e.g. Scientific Calculator FX-991ES"
                className={INPUT}
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Selling price (KES)
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                placeholder="e.g. 1000"
                className={INPUT}
              />
            </div>
          </div>

          <label className="block cursor-pointer rounded-lg border border-dashed border-slate-700 bg-[#070a18] p-3 text-xs text-slate-300 hover:border-fuchsia-500/50">
            <span className="inline-flex items-center gap-2">
              <ImagePlus className="h-4 w-4 text-fuchsia-300" />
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
            <img src={imagePreview} alt="Marketplace item preview" className="max-h-56 rounded-lg object-contain" />
          )}

          <div>
            <label className="block text-xs text-slate-300 mb-1">Caption & Condition</label>
            <textarea
              rows={2}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Condition, pickup point, reason for selling..."
              className={INPUT}
            />
          </div>

          <p className="rounded-xl border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-xs text-amber-200">
            Price <strong>{money(numericPrice)}</strong> · Listing fee you pay after posting ({fees.item_listing_pct}%) <strong>{money(previewListingFee)}</strong>
          </p>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-fuchsia-600 hover:bg-fuchsia-500 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
            >
              {submitting ? 'Posting...' : 'Post Item'}
            </button>
          </div>
        </form>
      )}

      <div className="flex flex-wrap gap-2">
        {FILTERS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={statusFilter === id}
            onClick={() => setStatusFilter(id)}
            className={`min-h-9 rounded-full px-3.5 text-xs font-semibold ${statusFilter === id ? 'bg-emerald-600 text-white' : 'border border-slate-700 text-slate-300'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <Loading label="Loading listings" />
      ) : visibleItems.length === 0 ? (
        <p className={`${CARD} p-6 text-center text-xs text-slate-400`}>Nothing here yet.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {visibleItems.map((item) => {
            const itemInterests = interestsByItem[item.id] || [];
            const interested = itemInterests.some((row) => row.buyer_id === user?.id);
            const isOwner = item.seller_id === user?.id;
            const isReserved = reserved.has(item.id);
            const live = item.is_approved && item.seller_escrow_fee_paid && item.status === 'available';
            const seller = sellers[item.seller_id];

            return (
              <article key={item.id} className={`${CARD} flex flex-col overflow-hidden`}>
                {item.image_url && (
                  <img src={ikImage(item.image_url, 700)} alt={item.item_name} className="aspect-[4/3] w-full bg-[#070a18] object-contain" loading="lazy" />
                )}
                <div className="flex flex-1 flex-col gap-3 p-4">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="min-w-0 break-words text-base font-bold text-white">{item.item_name}</h3>
                      <p className="shrink-0 text-base font-bold text-emerald-300">{money(item.selling_price)}</p>
                    </div>
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-300">
                      <UserRound className="h-3.5 w-3.5 text-slate-500" />
                      {seller?.full_name || seller?.user_code || 'Seller'}
                    </p>
                    {item.caption && <p className="mt-2 break-words text-xs leading-relaxed text-slate-300"><Linkify text={item.caption} /></p>}
                  </div>

                  <div className="mt-auto space-y-2">
                    {item.status === 'sold' && <p className="text-xs font-semibold text-slate-400">Sold · removed 3 days after sale</p>}
                    {(item.status === 'in_escrow' || (isReserved && item.status === 'available')) && (
                      <p className="text-xs font-semibold text-sky-200">Reserved: a buyer is paying through the admin.</p>
                    )}

                    {!isOwner && live && (
                      <div className="grid gap-2 sm:grid-cols-2">
                        <button type="button" onClick={() => handleContactSeller(item)} className={SECONDARY}>
                          <MessageCircle className="h-4 w-4" /> Message seller
                        </button>
                        <button type="button" disabled={isReserved || busyId === item.id} onClick={() => handleBuyThroughAdmin(item)} className={SUCCESS}>
                          <ShieldCheck className="h-4 w-4" /> {busyId === item.id ? 'Reserving...' : 'Buy safely'} · {money(fee(item.selling_price, 1) + fee(fee(item.selling_price, 1), fees.item_buyer_pct / 100))}
                        </button>
                      </div>
                    )}

                    {isOwner && !item.seller_escrow_fee_paid && item.status === 'available' && (
                      <>
                        <p className="text-[11px] text-amber-200">Pay the listing fee and your item goes live automatically.</p>
                        <PayBox purpose="marketplace_escrow" entityId={item.id} amount={fee(item.selling_price, (item.listing_fee_pct || 10) / 100)} onPaid={loadMarketplace} />
                      </>
                    )}

                    {isOwner && live && !isReserved && (soldPromptId === item.id ? (
                      <div className="space-y-2 rounded-xl border border-slate-700 p-3">
                        <p className="text-xs text-slate-200">Remove it now, or show it under Sold for 3 days?</p>
                        <div className="flex flex-wrap gap-2">
                          <button type="button" disabled={busyId === item.id} onClick={() => handleMarkSold(item, false)} className={SUCCESS}>Keep under Sold</button>
                          <button type="button" disabled={busyId === item.id} onClick={() => handleMarkSold(item, true)} className={DANGER}>Remove now</button>
                          <button type="button" onClick={() => setSoldPromptId('')} className={SECONDARY}>Cancel</button>
                        </div>
                      </div>
                    ) : (
                      <button type="button" onClick={() => setSoldPromptId(item.id)} className={`${SECONDARY} w-full`}>Mark sold / out of stock</button>
                    ))}

                    <div className="flex items-center justify-between gap-2 border-t border-slate-800 pt-2">
                      <button
                        type="button"
                        aria-pressed={interested}
                        onClick={() => handleToggleInterest(item)}
                        className={`inline-flex min-h-9 items-center gap-1.5 text-xs ${interested ? 'text-rose-300' : 'text-slate-400 hover:text-slate-200'}`}
                      >
                        <Heart className={`h-4 w-4 ${interested ? 'fill-current' : ''}`} /> {itemInterests.length} interested
                      </button>
                      {(isOwner || isAdmin) && (
                        <button type="button" onClick={() => handleDeleteItem(item)} aria-label="Delete listing" className="rounded-lg p-2 text-slate-400 hover:text-rose-300">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
