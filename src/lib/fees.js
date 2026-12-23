import { useEffect, useState } from 'react';
import { supabase } from './supabase';

// Used until the database answers. The database is what decides the amount actually charged.
export const DEFAULT_FEES = {
  contact_kes: 100,
  item_listing_pct: 10,
  item_buyer_pct: 10,
  ticket_listing_pct: 5,
  ticket_buyer_pct: 5,
  job_pct: 10,
};

export function useFees() {
  const [fees, setFees] = useState(DEFAULT_FEES);
  useEffect(() => {
    let active = true;
    supabase?.rpc('get_fees').then(({ data, error }) => {
      if (active && !error && data && !Array.isArray(data)) setFees({ ...DEFAULT_FEES, ...data });
    });
    return () => {
      active = false;
    };
  }, []);
  return fees;
}
