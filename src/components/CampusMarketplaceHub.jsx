import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ShoppingBag,
  Plus,
  Tag,
  Heart,
  ShieldCheck,
  Trash2,
  CheckCircle2,
  X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { CONTACT_SHARING_NOTICE, validateUserText } from '../lib/contactSafety';

const ESCROW_RATE = 0.2;

function formatMoney(val) {
  const num = Number(val || 0);
  return num.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export default function CampusMarketplaceHub({ isAdmin: isAdminProp = false }) {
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
  const [submitting, setSubmitting] = useState(false);

  const numericPrice = useMemo(() => {
    const p = parseFloat(sellingPrice);
    return Number.isFinite(p) && p > 0 ? p : 0;
  }, [sellingPrice]);

  const previewEscrowFee = useMemo(
    () => +(numericPrice * ESCROW_RATE).toFixed(2),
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
            .select('*')
            .order('created_at', { ascending: false }),
          supabase
            .from('marketplace_interests')
            .select('*')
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
    loadMarketplace();
  }, [loadMarketplace]);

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

      const { error } = await supabase.from('marketplace_items').insert({
        seller_id: user.id,
        item_name: itemName.trim(),
        selling_price: numericPrice,
        image_url: null,
        caption: caption.trim(),
        status: 'available',
      });
      if (error) throw error;

      setItemName('');
      setSellingPrice('');
      setCaption('');
      setShowForm(false);
      await loadMarketplace();
    } catch (err) {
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
              20% escrow fee paid by seller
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

          <p className="rounded-lg border border-slate-700 bg-[#070a18] px-3 py-2 text-xs text-slate-400">
            Listings are text-only while user-uploaded media moderation is unavailable.
          </p>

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
              20% Escrow Fee (Seller Pays): <strong>{formatMoney(previewEscrowFee)}</strong>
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
              item.escrow_fee ?? +(Number(item.selling_price || 0) * ESCROW_RATE).toFixed(2);
            const isOwner = user && item.seller_id === user.id;

            return (
              <div
                key={item.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-[#0c1024] overflow-hidden"
              >
                <div>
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
                        Seller 20% Escrow Fee: {formatMoney(escrowFee)}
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

                  {isAdmin && (
                    <div className="rounded-xl border border-indigo-500/30 bg-indigo-950/20 p-2.5 space-y-2 text-xs">
                      <div className="flex items-center justify-between font-semibold text-indigo-200">
                        <span className="inline-flex items-center gap-1">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Admin Exchange Desk
                        </span>
                        <span>Fee Due: {formatMoney(escrowFee)}</span>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            handleAdminUpdate(item, {
                              seller_payment_received: !item.seller_payment_received,
                            })
                          }
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                            item.seller_payment_received
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          {item.seller_payment_received
                            ? 'Selling Price Paid to Admin'
                            : 'Confirm Selling Price Paid'}
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            handleAdminUpdate(item, {
                              seller_escrow_fee_paid: !item.seller_escrow_fee_paid,
                            })
                          }
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                            item.seller_escrow_fee_paid
                              ? 'bg-amber-600 text-white'
                              : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          {item.seller_escrow_fee_paid
                            ? '20% Escrow Paid by Seller'
                            : 'Confirm 20% Escrow Paid'}
                        </button>

                        {item.status !== 'sold' && (
                          <button
                            type="button"
                            onClick={() =>
                              handleAdminUpdate(item, { status: 'sold' })
                            }
                            className="rounded-lg bg-fuchsia-600 hover:bg-fuchsia-500 px-2.5 py-1 text-[11px] font-medium text-white"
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
