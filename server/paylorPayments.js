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

const PURPOSE_DESCRIPTIONS = {
  contact_exchange: 'KYU CONNECT Umalaya contact exchange',
  marketplace_escrow: 'KYU CONNECT Marketplace listing fee',
  ticket_listing: 'KYU CONNECT ticket listing fee',
  job_posting: 'KYU CONNECT job posting fee',
  order: 'KYU CONNECT escrow order',
};
// A prompt that has had no result for this long no longer blocks a new attempt.
// If money for it still arrives later, the database records it and flags it if needed.
const STALE_PAYMENT_MS = 10 * 60_000;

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
      .select('reference, amount_kes, status, gateway_transaction_id, created_at')
      .eq('purpose', purpose)
      .eq('entity_id', entityId)
      .eq('user_id', userId)
      .in('status', ['initiating', 'pending'])
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  // Returns the payment still in flight, or null once an old one has been settled or expired.
  async function resolveExisting(purpose, entityId, userId) {
    const existing = await getExistingPayment(purpose, entityId, userId);
    if (!existing) return null;
    const age = Date.now() - new Date(existing.created_at).getTime();
    if (!(age > STALE_PAYMENT_MS)) return existing;

    if (existing.gateway_transaction_id) {
      let latest;
      try {
        latest = await getStatus(userId, existing.reference);
      } catch (error) {
        console.error('Could not check a stale payment:', error?.message || 'error');
        return existing;
      }
      if (latest.status === 'completed') return { ...existing, status: 'completed' };
      if (latest.status === 'failed') return null;
    }
    const { error } = await supabaseAdmin
      .from('payment_transactions')
      .update({ status: 'failed' })
      .eq('reference', existing.reference)
      .in('status', ['initiating', 'pending']);
    if (error) throw error;
    return null;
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
    if (!Object.hasOwn(PURPOSE_DESCRIPTIONS, purpose)) {
      throw new PaymentError(400, 'Choose a supported payment.');
    }
    if (!UUID_PATTERN.test(String(entityId || ''))) {
      throw new PaymentError(400, 'The payment request is invalid.');
    }
    const phone = normalizeKenyanPhone(body.phone);

    const existing = await resolveExisting(purpose, entityId, userId);
    if (existing) {
      const payment = { ...existing };
      delete payment.created_at;
      return payment;
    }

    // The database is the only place that decides who owes what.
    const { data: amount, error: quoteError } = await supabaseAdmin.rpc('payment_quote', {
      p_user: userId,
      p_purpose: purpose,
      p_entity: entityId,
    });
    if (quoteError) {
      if (quoteError.code === '22023') throw new PaymentError(409, quoteError.message);
      throw quoteError;
    }
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new PaymentError(409, 'This payment is no longer due.');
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
      description: PURPOSE_DESCRIPTIONS[purpose],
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
    // A signed success with no prompt of ours behind it is money paid straight to the till.
    // Record it, so a member who pastes the same M-Pesa code is approved automatically.
    if (payload?.event === 'payment.success' && !/^KYU-[A-F0-9]{32}$/.test(String(reference || ''))) {
      const code = String(transaction?.mpesaReceipt || transaction?.providerRef || '').trim().toUpperCase();
      const paid = Math.floor(Number(transaction?.amount));
      if (transaction?.status === 'COMPLETED' && /^[A-Z0-9]{10}$/.test(code) && paid > 0) {
        const { error } = await supabaseAdmin.rpc('service_record_receipt', { p_code: code, p_amount_kes: paid });
        if (error) throw error;
        return { received: true };
      }
    }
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
