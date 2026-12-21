import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ShoppingBag,
  Plus,
  Tag,
  Heart,
  ShieldCheck,
  Trash2,
  CheckCircle2,
  ImagePlus,
  X,
} from 'lucide-react';
import { uploadToImageKit, ikImage } from '../lib/imagekit';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { CONTACT_SHARING_NOTICE, validateUserText } from '../lib/contactSafety';
import { getPaylorPaymentStatus, startPaylorPayment } from '../lib/payments';

const ESCROW_RATE = 0.1;

function formatMoney(val) {
  const num = Number(val || 0);
  return num.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export default function CampusMarketplaceHub({ isAdmin: isAdminProp = false, onMessageMember }) {
  const { user, profile } = useAuth();
  const isAdmin =
    isAdminProp ||
    profile?.role === 'admin' ||
    profile?.is_admin === true ||
    user?.app_metadata?.role === 'admin';

  const [items, setItems] = useState([]);
  const [interests, setInterests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [showForm, setShowForm] = useState(false);
  const [itemName, setItemName] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [caption, setCaption] = useState('');
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [paymentPhone, setPaymentPhone] = useState('');
  const [payingItemId, setPayingItemId] = useState('');
  const [payingPriceItemId, setPayingPriceItemId] = useState('');
  const [watchingReference, setWatchingReference] = useState('');
  const [paymentMessage, setPaymentMessage] = useState('');

  const numericPrice = useMemo(() => {
    const p = parseFloat(sellingPrice);
    return Number.isFinite(p) && p > 0 ? p : 0;
  }, [sellingPrice]);

  const previewEscrowFee = useMemo(
    () => Math.max(1, Math.round(numericPrice * ESCROW_RATE)),
    [numericPrice]
  );

  const loadMarketplace = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [{ data: itemsData, error: itemsErr }, { data: intData, error: intErr }] =
        await Promise.all([
          supabase
            .from('marketplace_items')
            .select('id, seller_id, item_name, caption, image_url, selling_price, escrow_fee, seller_escrow_fee_paid, is_approved, seller_payment_received, status, created_at')
            .order('created_at', { ascending: false }),
          supabase
            .from('marketplace_interests')
            .select('id, item_id, buyer_id, created_at')
            .order('created_at', { ascending: false }),
        ]);

      if (itemsErr) throw itemsErr;
      if (intErr) throw intErr;

      setItems(itemsData || []);
      setInterests(intData || []);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to load marketplace items.');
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
          setPaymentMessage('Paylor confirmed the escrow fee. The listing is updated automatically.');
          await loadMarketplace();
          return;
        }
        if (payment.status === 'failed') {
          setWatchingReference('');
          setPaymentMessage('');
          setErrorMsg(`The payment was not completed${payment.failure_reason ? ` (${payment.failure_reason})` : ''}. You can try the prompt again.`);
          await loadMarketplace();
          return;
        }
      } catch {
        if (!active) return;
      }

      attempts += 1;
      if (attempts >= 18) {
        setWatchingReference('');
        setPaymentMessage('Payment confirmation is delayed. Do not pay again; use the listing below to check or retry.');
        return;
      }
      timer = setTimeout(checkStatus, 5000);
    }

    checkStatus();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [watchingReference, loadMarketplace]);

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
    if (!user) {
      setErrorMsg('Please sign in to mark interest.');
      return;
    }
    setErrorMsg('');
    const existing = (interestsByItem[item.id] || []).find(
      (r) => r.buyer_id === user.id
    );

    try {
      if (existing) {
        const { error } = await supabase
          .from('marketplace_interests')
          .delete()
          .eq('id', existing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('marketplace_interests').insert({
          item_id: item.id,
          buyer_id: user.id,
        });
        if (error) throw error;

        if (item.status === 'available') {
          await supabase
            .from('marketplace_items')
            .update({ status: 'in_escrow', updated_at: new Date().toISOString() })
            .eq('id', item.id);
        }
      }
      await loadMarketplace();
    } catch (err) {
      setErrorMsg(err.message || 'Failed to update interest.');
    }
  }

  async function handleAdminUpdate(item, patch) {
    setErrorMsg('');
    try {
      const { error } = await supabase
        .from('marketplace_items')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', item.id);
      if (error) throw error;
      await loadMarketplace();
    } catch (err) {
      setErrorMsg(err.message || 'Failed to update exchange status.');
    }
  }

  async function handlePayEscrowFee(item) {
    if (!paymentPhone.trim()) {
      setErrorMsg('Enter the M-Pesa number that should receive the escrow-fee prompt.');
      return;
    }
    setPayingItemId(item.id);
    setErrorMsg('');
    setPaymentMessage('');
    try {
      const payment = await startPaylorPayment({
        purpose: 'marketplace_escrow',
        entityId: item.id,
        phone: paymentPhone,
      });
      if (payment.status === 'completed') {
        setPaymentMessage('Paylor confirmed the escrow fee. The listing is updated automatically.');
        await loadMarketplace();
      } else {
        setWatchingReference(payment.reference);
        setPaymentMessage('Paylor sent the prompt. Approve it on your phone; the fee is marked paid after confirmation.');
      }
    } catch (error) {
      setErrorMsg(error.message || 'Could not start the escrow-fee prompt.');
    } finally {
      setPayingItemId('');
    }
  }

  async function handlePayItemPrice(item) {
    if (!paymentPhone.trim()) {
      setErrorMsg('Enter the M-Pesa number that should receive the selling-price prompt.');
      return;
    }
    setPayingPriceItemId(item.id);
    setErrorMsg('');
    setPaymentMessage('');
    try {
      const payment = await startPaylorPayment({
        purpose: 'marketplace_sale',
        entityId: item.id,
        phone: paymentPhone,
      });
      if (payment.status === 'completed') {
        setPaymentMessage('Paylor confirmed the selling price. The item price is marked paid.');
        await loadMarketplace();
      } else {
        setWatchingReference(payment.reference);
        setPaymentMessage('Paylor sent the selling-price prompt. The price is marked paid after confirmation.');
      }
    } catch (error) {
      setErrorMsg(error.message || 'Could not start the selling-price prompt.');
    } finally {
      setPayingPriceItemId('');
    }
  }

  async function handleContactSeller(item) {
    setErrorMsg('');
    try {
      const { data, error } = await supabase.rpc('get_marketplace_seller_code', { p_item_id: item.id });
      if (error) throw error;
      if (!data) throw new Error('This seller cannot be contacted right now.');
      onMessageMember?.(
        data,
        `Hi, I'm interested in your "${item.item_name}" listed at KES ${formatMoney(item.selling_price)} on KYU CONNECT Marketplace. Is it still available?`,
      );
    } catch (error) {
      setErrorMsg(error.message || 'Could not open the seller chat.');
    }
  }

  async function handleToggleApproval(item) {
    setErrorMsg('');
    const { error } = await supabase.rpc('admin_set_marketplace_approval', {
      p_item_id: item.id,
      p_approved: !item.is_approved,
    });
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setItems((current) => current.map((entry) => (entry.id === item.id ? { ...entry, is_approved: !item.is_approved } : entry)));
  }

  async function handleDeleteItem(itemId) {
    setErrorMsg('');
    try {
      const { error } = await supabase
        .from('marketplace_items')
        .delete()
        .eq('id', itemId);
      if (error) throw error;
      await loadMarketplace();
    } catch (err) {
      setErrorMsg(err.message || 'Failed to delete item.');
    }
  }

  const visibleItems = useMemo(() => {
    if (statusFilter === 'all') return items;
    return items.filter((i) => i.status === statusFilter);
  }, [items, statusFilter]);

  return (
    <div className="space-y-5 text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-[#0c1024] p-4">
        <div>
          <div className="flex items-center gap-2">
            <ShoppingBag className="h-5 w-5 text-fuchsia-400" />
            <h2 className="text-lg font-bold tracking-tight">KYU Marketplace</h2>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Second-hand student items • Buyers mark interest • Admin handles exchange •{' '}
            <span className="text-amber-300 font-medium">
              10% escrow fee paid by seller
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-fuchsia-600 hover:bg-fuchsia-500 px-3.5 py-2 text-xs font-semibold text-white transition"
        >
          {showForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          {showForm ? 'Close Form' : 'Sell Second-Hand Item'}
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-2.5 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}
      {paymentMessage && (
        <div role="status" className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 px-4 py-2.5 text-xs text-emerald-200">
          {paymentMessage}
        </div>
      )}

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
                className="w-full rounded-xl border border-slate-700 bg-[#070a18] px-3 py-2 text-sm text-white focus:border-fuchsia-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Selling Price (Paid to Admin by Seller)
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                placeholder="e.g. 1000"
                className="w-full rounded-xl border border-slate-700 bg-[#070a18] px-3 py-2 text-sm text-white focus:border-fuchsia-500 focus:outline-none"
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
              className="w-full rounded-xl border border-slate-700 bg-[#070a18] px-3 py-2 text-sm text-white focus:border-fuchsia-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-xs">
            <span className="text-amber-200">
              Selling Price: <strong>{formatMoney(numericPrice)}</strong>
            </span>
            <span className="text-amber-300">
              10% Escrow Fee (Seller Pays): <strong>{formatMoney(previewEscrowFee)}</strong>
            </span>
          </div>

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
        {['all', 'available', 'in_escrow', 'sold'].map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`rounded-xl px-3 py-1.5 text-xs font-medium capitalize transition ${
              statusFilter === st
                ? 'bg-fuchsia-600 text-white'
                : 'border border-slate-800 bg-[#0c1024] text-slate-300 hover:border-slate-700'
            }`}
          >
            {st.replace('_', ' ')}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="text-xs text-slate-400 py-6 text-center">
          Loading marketplace listings...
        </div>
      ) : visibleItems.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-[#0c1024] p-6 text-center text-xs text-slate-400">
          No marketplace items in this view yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleItems.map((item) => {
            const itemInterests = interestsByItem[item.id] || [];
            const iAmInterested = user
              ? itemInterests.some((r) => r.buyer_id === user.id)
              : false;
            const escrowFee =
              item.escrow_fee ?? Math.max(1, Math.round(Number(item.selling_price || 0) * ESCROW_RATE));
            const isOwner = user && item.seller_id === user.id;

            return (
              <div
                key={item.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-[#0c1024] overflow-hidden"
              >
                <div>
                  {item.image_url && (
                    <img
                      src={ikImage(item.image_url, 700)}
                      alt={item.item_name}
                      className="max-h-64 w-full bg-[#070a18] object-contain"
                      loading="lazy"
                    />
                  )}
                  <div className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-bold text-base text-white">
                        {item.item_name}
                      </h3>
                      <span className="shrink-0 rounded-lg bg-slate-800 px-2 py-0.5 text-[11px] uppercase tracking-wide text-slate-300">
                        {item.status.replace('_', ' ')}
                      </span>
                    </div>

                    {item.caption && (
                      <p className="text-xs text-slate-300 leading-relaxed">
                        {item.caption}
                      </p>
                    )}

                    {/* Price tag clearly visible under the item */}
                    <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80">
                      <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 text-sm font-bold text-emerald-300">
                        <Tag className="h-3.5 w-3.5" />
                        {formatMoney(item.selling_price)}
                      </span>

                      <span className="text-[11px] text-amber-300/90">
                        Seller 10% Escrow Fee: {formatMoney(escrowFee)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="px-4 pb-4 pt-2 space-y-2.5 border-t border-slate-800/60">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleInterest(item)}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                        iAmInterested
                          ? 'bg-rose-600 text-white'
                          : 'bg-slate-800 hover:bg-slate-700 text-slate-100'
                      }`}
                    >
                      <Heart className="h-3.5 w-3.5" />
                      {iAmInterested ? 'Interested (Marked)' : 'Mark Interested'}
                    </button>

                    <span className="text-xs text-slate-400">
                      {itemInterests.length} interested
                    </span>

                    {(isOwner || isAdmin) && (
                      <button
                        type="button"
                        onClick={() => handleDeleteItem(item.id)}
                        title="Delete listing"
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-950/60 hover:text-rose-300"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  {!isOwner && item.is_approved && item.seller_escrow_fee_paid && onMessageMember && (
                    <button
                      type="button"
                      onClick={() => handleContactSeller(item)}
                      className="w-full rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                    >
                      Contact seller
                    </button>
                  )}

                  {isOwner && item.seller_escrow_fee_paid && !item.is_approved && (
                    <p className="rounded-xl border border-sky-500/30 bg-sky-950/20 p-2.5 text-[11px] text-sky-200">
                      Escrow fee paid. Waiting for admin approval before buyers can see and contact you.
                    </p>
                  )}

                  {isOwner && !item.seller_escrow_fee_paid && !['sold', 'cancelled'].includes(item.status) && (
                    <div className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-950/20 p-2.5">
                      <p className="text-[11px] text-amber-200">
                        Pay the 10% seller escrow fee ({formatMoney(escrowFee)}) to submit this item to the admin exchange desk.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <input
                          type="tel"
                          autoComplete="tel"
                          value={paymentPhone}
                          onChange={(event) => setPaymentPhone(event.target.value)}
                          placeholder="M-Pesa number, e.g. 0712345678"
                          aria-label="M-Pesa number for escrow payment prompt"
                          className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#070a18] px-3 py-2 text-xs text-white placeholder-slate-500"
                        />
                        <button
                          type="button"
                          disabled={Boolean(payingItemId) || Boolean(watchingReference)}
                          onClick={() => handlePayEscrowFee(item)}
                          className="rounded-lg bg-amber-600 px-3 py-2 text-[11px] font-semibold text-white disabled:opacity-50"
                        >
                          {payingItemId === item.id ? 'Sending prompt...' : `Pay KES ${formatMoney(escrowFee)}`}
                        </button>
                      </div>
                    </div>
                  )}

                  {isAdmin && (
                    <div className="rounded-xl border border-indigo-500/30 bg-indigo-950/20 p-2.5 space-y-2 text-xs">
                      <div className="flex items-center justify-between font-semibold text-indigo-200">
                        <span className="inline-flex items-center gap-1">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Admin Exchange Desk
                        </span>
                        <span>Fee Due: {formatMoney(escrowFee)}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggleApproval(item)}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold text-white ${item.is_approved ? 'bg-rose-700' : 'bg-emerald-600'}`}
                      >
                        {item.is_approved ? 'Unapprove listing' : 'Approve listing'}
                      </button>
                      {isAdmin && !item.seller_payment_received && (
                        <div className="flex flex-wrap gap-2 border-t border-indigo-500/20 pt-2">
                          <input
                            type="tel"
                            autoComplete="tel"
                            value={paymentPhone}
                            onChange={(event) => setPaymentPhone(event.target.value)}
                            placeholder="Seller M-Pesa number"
                            aria-label="M-Pesa number for selling-price prompt"
                            className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#070a18] px-3 py-2 text-xs text-white placeholder-slate-500"
                          />
                          <button
                            type="button"
                            disabled={Boolean(payingPriceItemId) || Boolean(watchingReference)}
                            onClick={() => handlePayItemPrice(item)}
                            className="rounded-lg bg-emerald-700 px-3 py-2 text-[11px] font-semibold text-white disabled:opacity-50"
                          >
                            {payingPriceItemId === item.id ? 'Sending prompt...' : `Collect Price · KES ${formatMoney(item.selling_price)}`}
                          </button>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium opacity-70 ${
                            item.seller_payment_received
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          {item.seller_payment_received
                            ? 'Selling price paid via Paylor'
                            : 'Selling price payment pending'}
                        </button>

                        <span className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                          item.seller_escrow_fee_paid
                            ? 'bg-amber-600 text-white'
                            : 'bg-slate-800 text-slate-300'
                        }`}>
                          <CheckCircle2 className="h-3 w-3" />
                          {item.seller_escrow_fee_paid ? '10% escrow paid via Paylor' : '10% escrow payment pending'}
                        </span>

                        {item.status !== 'sold' && (
                          <button
                            type="button"
                            disabled={!item.seller_escrow_fee_paid || !item.seller_payment_received}
                            onClick={() =>
                              handleAdminUpdate(item, { status: 'sold' })
                            }
                            className="rounded-lg bg-fuchsia-600 hover:bg-fuchsia-500 disabled:cursor-not-allowed disabled:opacity-50 px-2.5 py-1 text-[11px] font-medium text-white"
                          >
                            Mark Exchange Completed (Sold)
                          </button>
                        )}
                      </div>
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
