import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { CARD, INPUT, PRIMARY } from '../lib/ui';
import Loading from './Loading';

const FIELDS = [
  ['contact_kes', 'Umalaya contact exchange (KES)', 10000],
  ['item_listing_pct', 'Seller: list a market item (%)', 50],
  ['item_buyer_pct', 'Buyer: safe purchase of an item (% on top)', 50],
  ['ticket_listing_pct', 'Seller: post tickets (% of one ticket)', 50],
  ['ticket_buyer_pct', 'Buyer: safe ticket purchase (% on top)', 50],
  ['job_pct', 'Employer: post a job (% of pay)', 50],
];

export default function FeeSettings() {
  const [values, setValues] = useState(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    supabase.rpc('get_fees').then(({ data, error }) => {
      if (error) setNotice({ error: true, text: error.message });
      else setValues(data);
    });
  }, []);

  async function save(event) {
    event.preventDefault();
    if (!window.confirm('Change what members are charged from now on?')) return;
    setSaving(true);
    setNotice(null);
    const { data, error } = await supabase.rpc('admin_set_fees', {
      p_fees: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, Number(value)])),
    });
    setSaving(false);
    if (error) setNotice({ error: true, text: error.message });
    else {
      setValues(data);
      setNotice({ text: 'Fees saved.' });
    }
  }

  return (
    <section aria-label="Fees" className={`${CARD} space-y-3 p-4`}>
      <h2 className="text-sm font-semibold text-white">Fees and charges</h2>
      <p className="text-xs text-slate-400">
        New posts, orders and contact requests use these. Anything already posted or requested keeps its old listing fee.
      </p>
      {notice && <p role={notice.error ? 'alert' : 'status'} className={`text-xs ${notice.error ? 'text-rose-300' : 'text-emerald-300'}`}>{notice.text}</p>}
      {!values ? (
        !notice && <Loading label="Loading fees" />
      ) : (
        <form onSubmit={save} className="space-y-3">
          {FIELDS.map(([key, label, max]) => (
            <label key={key} className="block text-xs text-slate-300">
              {label}
              <input
                type="number"
                required
                min="1"
                max={max}
                step="1"
                value={values[key]}
                onChange={(event) => setValues({ ...values, [key]: event.target.value })}
                className={`${INPUT} mt-1`}
              />
            </label>
          ))}
          <button type="submit" disabled={saving} className={`${PRIMARY} w-full`}>{saving ? 'Saving...' : 'Save fees'}</button>
        </form>
      )}
    </section>
  );
}
