import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';

const PAYLOR_STK_URL = 'https://api.paylorke.com/api/v1/merchants/payments/stk-push';
const PAYLOR_TRANSACTION_URL = 'https://api.paylorke.com/api/v1/merchants/payments/transactions';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class PaymentError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function normalizeKenyanPhone(value) {
  const phone = String(value || '').trim().replace(/[\s()-]/g, '');
  const digits = phone.replace(/^\+/, '');
  if (/^0[17]\d{8}$/.test(digits)) return `254${digits.slice(1)}`;
  if (/^254[17]\d{8}$/.test(digits)) return digits;
  throw new PaymentError(400, 'Enter a valid Kenyan mobile number, such as 0712345678.');
}

export function calculateMarketplaceEscrowFee(sellingPrice) {
  const price = Number(sellingPrice);
  if (!Number.isFinite(price) || price <= 0) {
    throw new PaymentError(400, 'This item does not have a valid selling price.');
  }
  return Math.max(1, Math.round(price * 0.1));
}

function verifySignature(rawBody, signature, secret) {
  if (!Buffer.isBuffer(rawBody) || typeof signature !== 'string' || !/^[a-f0-9]{64}$/i.test(signature)) {
    return false;
  }
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest();
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}

// Paylor explains a failed payment in one of several fields; surface the first readable one.
export function extractFailureReason(transaction) {
  for (const key of ['failureReason', 'failure_reason', 'resultDesc', 'resultDescription', 'statusMessage', 'errorMessage', 'message', 'description']) {
    const value = transaction?.[key];
    if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 160);
  }
  return '';
}

function paymentDescription(purpose) {
  if (purpose === 'contact_exchange') return 'KYU CONNECT Umalaya contact exchange';
  if (purpose === 'event_entry') return 'KYU CONNECT campus event entry';
  if (purpose === 'marketplace_sale') return 'KYU CONNECT Marketplace item price';
  return 'KYU CONNECT Marketplace escrow fee';
}

export function createPaylorPaymentsService({
  supabaseAdmin,
  apiKey,
  webhookSecret,
  callbackUrl,
  channelId,
}) {
  async function getExistingPayment(purpose, entityId, userId) {
    const { data, error } = await supabaseAdmin
      .from('payment_transactions')
      .select('reference, amount_kes, status, gateway_transaction_id')
      .eq('purpose', purpose)
      .eq('entity_id', entityId)
      .eq('user_id', userId)
      .in('status', ['initiating', 'pending', 'completed'])
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async function startPayment(userId, body) {
    if (!supabaseAdmin) throw new PaymentError(503, 'Payments are unavailable because Supabase is not configured.');
    if (!apiKey || !webhookSecret || !callbackUrl) {
      throw new PaymentError(503, 'Paylor is not fully configured. Contact the site administrator.');
    }
    let callback;
    try {
      callback = new URL(callbackUrl);
    } catch {
      throw new PaymentError(503, 'Paylor callback URL is invalid. Contact the site administrator.');
    }
    if (callback.protocol !== 'https:') {
      throw new PaymentError(503, 'Paylor callback URL must use public HTTPS.');
    }

    const { purpose, entityId } = body || {};
    if (!['contact_exchange', 'marketplace_escrow', 'marketplace_sale', 'event_entry'].includes(purpose)) {
      throw new PaymentError(400, 'Choose a supported payment.');
    }
    if (!UUID_PATTERN.test(String(entityId || ''))) {
      throw new PaymentError(400, 'The payment request is invalid.');
    }
    const phone = normalizeKenyanPhone(body.phone);
    let amount;
    let contactRequestStatus = null;

    if (purpose === 'contact_exchange') {
      const { data: request, error } = await supabaseAdmin
        .from('introduction_requests')
        .select('id, requester_id, amount_kes, status')
        .eq('id', entityId)
        .maybeSingle();
      if (error) throw error;
      if (!request || request.requester_id !== userId) {
        throw new PaymentError(404, 'The contact-exchange request could not be found.');
      }
      amount = Number(request.amount_kes);
      if (amount !== 300) throw new PaymentError(409, 'The contact-exchange fee is not configured correctly.');
      if (!['pending_payment', 'under_review', 'approved'].includes(request.status)) {
        throw new PaymentError(409, 'This contact-exchange request is no longer payable.');
      }
      contactRequestStatus = request.status;
    } else if (purpose === 'marketplace_escrow' || purpose === 'marketplace_sale') {
      const { data: item, error } = await supabaseAdmin
        .from('marketplace_items')
        .select('id, seller_id, selling_price, seller_payment_received, seller_escrow_fee_paid, status')
        .eq('id', entityId)
        .maybeSingle();
      if (error) throw error;
      if (!item || item.seller_id !== userId) {
        throw new PaymentError(404, 'This Marketplace listing could not be found.');
      }
      if (purpose === 'marketplace_sale' && item.seller_payment_received) {
        throw new PaymentError(409, 'The Marketplace item price has already been paid.');
      }
      if (purpose === 'marketplace_escrow' && item.seller_escrow_fee_paid) {
        throw new PaymentError(409, 'The escrow fee has already been paid.');
      }
      if (['sold', 'cancelled'].includes(item.status)) {
        throw new PaymentError(409, 'This Marketplace listing is no longer payable.');
      }
      amount = purpose === 'marketplace_sale'
        ? Math.max(1, Math.round(Number(item.selling_price)))
        : calculateMarketplaceEscrowFee(item.selling_price);
    } else {
      const { data: event, error } = await supabaseAdmin
        .from('campus_events')
        .select('id, entry_fee_kes, event_date')
        .eq('id', entityId)
        .maybeSingle();
      if (error) throw error;
      if (!event) throw new PaymentError(404, 'This event could not be found.');
      amount = Number(event.entry_fee_kes);
      if (!Number.isSafeInteger(amount) || amount <= 0) {
        throw new PaymentError(409, 'This event does not require an entry payment.');
      }
      if (new Date(event.event_date).getTime() <= Date.now()) {
        throw new PaymentError(409, 'This event has already started or ended.');
      }
      const { data: existingRsvp, error: rsvpError } = await supabaseAdmin
        .from('campus_event_rsvps')
        .select('id')
        .eq('event_id', entityId)
        .eq('user_id', userId)
        .maybeSingle();
      if (rsvpError) throw rsvpError;
      if (existingRsvp) throw new PaymentError(409, "You are already RSVP'd for this event.");
    }

    const existing = await getExistingPayment(purpose, entityId, userId);
    if (existing) {
      if (purpose === 'event_entry' && existing.status === 'completed') {
        const { error } = await supabaseAdmin
          .from('campus_event_rsvps')
          .upsert(
            { event_id: entityId, user_id: userId },
            { onConflict: 'event_id,user_id', ignoreDuplicates: true }
          );
        if (error) throw error;
      }
      return existing;
    }
    if (purpose === 'contact_exchange' && contactRequestStatus !== 'pending_payment') {
      throw new PaymentError(409, 'This request already has a payment decision.');
    }

    const reference = `KYU-${crypto.randomUUID().replace(/-/g, '').toUpperCase()}`;
    const { data: payment, error: insertError } = await supabaseAdmin
      .from('payment_transactions')
      .insert({
        reference,
        user_id: userId,
        purpose,
        entity_id: entityId,
        amount_kes: amount,
        payer_phone: phone,
        status: 'initiating',
      })
      .select('reference, amount_kes, status, gateway_transaction_id')
      .single();

    if (insertError) {
      if (insertError.code === '23505') {
        const concurrentPayment = await getExistingPayment(purpose, entityId, userId);
        if (concurrentPayment) return concurrentPayment;
      }
      throw insertError;
    }

    // channelId picks which Paylor payment channel (your Till) receives the money.
    // Leave it unset to use the merchant's default active channel.
    const requestBody = JSON.stringify({
      phone,
      amount,
      reference,
      description: paymentDescription(purpose),
      callbackUrl,
      ...(channelId ? { channelId } : {}),
    });

    let response;
    try {
      response = await fetch(PAYLOR_STK_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': reference,
        },
        body: requestBody,
        signal: AbortSignal.timeout(20_000),
      });
    } catch (error) {
      await supabaseAdmin
        .from('payment_transactions')
        .update({ status: 'pending' })
        .eq('reference', reference)
        .eq('status', 'initiating');
      console.error('Paylor request outcome is unknown:', error?.name || 'network error');
      return { ...payment, status: 'pending' };
    }

    let result = null;
    try {
      result = await response.json();
    } catch (error) {
      console.error('Paylor returned an unreadable STK response:', error?.name || 'invalid response');
    }

    if (!response.ok) {
      const { error: updateError } = await supabaseAdmin
        .from('payment_transactions')
        .update({ status: 'failed' })
        .eq('reference', reference)
        .eq('status', 'initiating');
      if (updateError) throw updateError;
      const providerMessage = typeof result?.message === 'string' ? result.message : '';
      throw new PaymentError(502, providerMessage || 'Paylor could not send the payment prompt. Please try again.');
    }

    const { error: updateError } = await supabaseAdmin
      .from('payment_transactions')
      .update({
        status: 'pending',
        gateway_transaction_id: typeof result?.transactionId === 'string' ? result.transactionId : null,
      })
      .eq('reference', reference)
      .eq('status', 'initiating');
    if (updateError) throw updateError;

    return {
      ...payment,
      status: 'pending',
      gateway_transaction_id: typeof result?.transactionId === 'string' ? result.transactionId : null,
    };
  }

  async function getStatus(userId, reference) {
    if (!supabaseAdmin) throw new PaymentError(503, 'Payments are unavailable because Supabase is not configured.');
    if (typeof reference !== 'string' || !/^KYU-[A-F0-9]{32}$/.test(reference)) {
      throw new PaymentError(400, 'The payment reference is invalid.');
    }
    const { data, error } = await supabaseAdmin
      .from('payment_transactions')
      .select('reference, purpose, amount_kes, status, gateway_transaction_id')
      .eq('reference', reference)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new PaymentError(404, 'Payment not found.');
    if (data.status !== 'pending' || !data.gateway_transaction_id) {
      return {
        reference: data.reference,
        purpose: data.purpose,
        amount_kes: data.amount_kes,
        status: data.status,
      };
    }

    if (!apiKey) throw new PaymentError(503, 'Paylor status checks are not configured.');
    const response = await fetch(
      `${PAYLOR_TRANSACTION_URL}/${encodeURIComponent(data.gateway_transaction_id)}`,
      {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(15_000),
      }
    );
    if (!response.ok) {
      throw new PaymentError(502, 'Paylor could not confirm this payment status. Retry shortly.');
    }
    let transaction;
    try {
      transaction = await response.json();
    } catch {
      throw new PaymentError(502, 'Paylor returned an invalid payment status.');
    }
    if (
      transaction.reference !== data.reference ||
      Number(transaction.amount) !== data.amount_kes
    ) {
      throw new PaymentError(409, 'Paylor status does not match this payment request.');
    }

    if (transaction.status === 'COMPLETED') {
      const { data: confirmed, error: confirmError } = await supabaseAdmin.rpc('confirm_paylor_payment', {
        p_reference: data.reference,
        p_transaction_id: transaction.id,
        p_amount_kes: data.amount_kes,
        p_mpesa_receipt: typeof transaction.mpesaReceipt === 'string' ? transaction.mpesaReceipt : null,
      });
      if (confirmError) throw confirmError;
      if (confirmed !== true) throw new PaymentError(409, 'Paylor payment does not match an active payment request.');
      return { ...data, status: 'completed' };
    }

    if (transaction.status === 'FAILED') {
      const failureReason = extractFailureReason(transaction);
      console.error('Paylor payment failed:', data.reference, failureReason || '(no reason given)', Object.keys(transaction).join(','));
      const { error: updateError } = await supabaseAdmin
        .from('payment_transactions')
        .update({ status: 'failed' })
        .eq('reference', data.reference)
        .eq('status', 'pending');
      if (updateError) throw updateError;
      return { ...data, status: 'failed', failure_reason: failureReason };
    }

    return {
      reference: data.reference,
      purpose: data.purpose,
      amount_kes: data.amount_kes,
      status: data.status,
    };
  }

  async function handleCallback(rawBody, signature) {
    if (!supabaseAdmin || !webhookSecret) {
      throw new PaymentError(503, 'Paylor webhook verification is not configured.');
    }
    if (!verifySignature(rawBody, signature, webhookSecret)) {
      throw new PaymentError(401, 'Invalid Paylor webhook signature.');
    }

    let payload;
    try {
      payload = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new PaymentError(400, 'Invalid Paylor webhook payload.');
    }

    const transaction = payload?.transaction;
    const reference = transaction?.reference;
    if (typeof reference !== 'string' || !/^KYU-[A-F0-9]{32}$/.test(reference)) {
      throw new PaymentError(400, 'Paylor webhook is missing a valid payment reference.');
    }

    if (payload.event === 'payment.failed') {
      console.error('Paylor webhook payment.failed:', reference, extractFailureReason(transaction) || extractFailureReason(payload) || '(no reason given)');
      const { error } = await supabaseAdmin
        .from('payment_transactions')
        .update({ status: 'failed' })
        .eq('reference', reference)
        .in('status', ['initiating', 'pending']);
      if (error) throw error;
      return { received: true };
    }
    if (payload.event !== 'payment.success') {
      throw new PaymentError(400, 'Unsupported Paylor payment event.');
    }

    const amount = Number(transaction.amount);
    const transactionId = typeof transaction.id === 'string' ? transaction.id : '';
    if (!Number.isSafeInteger(amount) || amount <= 0 || !transactionId || transaction.status !== 'COMPLETED') {
      throw new PaymentError(400, 'Paylor payment confirmation is incomplete.');
    }

    const { data, error } = await supabaseAdmin.rpc('confirm_paylor_payment', {
      p_reference: reference,
      p_transaction_id: transactionId,
      p_amount_kes: amount,
      p_mpesa_receipt: typeof transaction.mpesaReceipt === 'string' ? transaction.mpesaReceipt : null,
    });
    if (error) throw error;
    if (data !== true) throw new PaymentError(409, 'Paylor payment does not match an active payment request.');
    return { received: true };
  }

  return { startPayment, getStatus, handleCallback };
}
